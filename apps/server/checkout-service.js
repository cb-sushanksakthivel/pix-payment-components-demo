/**
 * Checkout orchestration.
 *
 * Variants (paid / trial / one_time) own amount resolution and how checkout completes:
 * a subscription for paid / trial, an invoice for one_time.
 * Completion is idempotent from browser onSuccess or payment_intent_updated.
 */

import { randomUUID } from "crypto";
import { chargebeeForm, chargebeeGet } from "./chargebee.js";
import { getRuntimeConfig } from "./runtime-config.js";
import { getVariant } from "./variants/index.js";
import {
  getSession,
  getSessionByPaymentIntentId,
  saveSession,
  updateSession,
} from "./store.js";

/** The Chargebee resource that completes this session: invoice for one-time, subscription otherwise. */
function isFulfilled(session) {
  if (!session) return false;
  return getVariant(session.mode).completion === "invoice"
    ? Boolean(session.invoiceId)
    : Boolean(session.subscriptionId);
}

function defaultCustomer(customer = {}) {
  const stamp = Date.now();
  return {
    firstName: customer.firstName || "Demo",
    lastName: customer.lastName || "Customer",
    email: customer.email || `demo+${stamp}@example.com`,
    city: customer.city || "São Paulo",
    state: customer.state || "SP",
    zip: customer.zip || "01310-100",
    country: customer.country || "BR",
  };
}

/**
 * Start checkout: persist session + create payment_intent.
 * Optional body.plan overrides apply only for this session (not saved to runtime config).
 */
export async function createCheckoutSession({
  mode = "paid",
  customer = {},
  plan = {},
} = {}) {
  const runtime = getRuntimeConfig();
  const variant = getVariant(mode);

  const itemPriceId = plan.itemPriceId || runtime.itemPriceId;
  const amount = plan.amount != null ? Number(plan.amount) : Number(runtime.amount);
  const currencyCode = plan.currencyCode || runtime.currencyCode;
  const frequencyUnit = plan.frequencyUnit || runtime.frequencyUnit || "month";
  const frequencyPeriod =
    plan.frequencyPeriod != null
      ? Number(plan.frequencyPeriod)
      : Number(runtime.frequencyPeriod ?? 1);
  const trialPeriod =
    plan.trialPeriod != null ? Number(plan.trialPeriod) : null;
  const trialPeriodUnit = plan.trialPeriodUnit || null;

  if (!itemPriceId || String(itemPriceId).includes("your-")) {
    const err = new Error("Set itemPriceId in Setup (or apps/server/env.js) before checkout.");
    err.status = 400;
    throw err;
  }

  const amounts = variant.resolveAmounts({ amount, currencyCode });
  const id = `chs_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

  const piResult = await chargebeeForm("/payment_intents", {
    amount: String(amounts.paymentIntentAmount),
    currency_code: currencyCode,
  });

  const paymentIntent = piResult.payment_intent;
  const session = {
    id,
    status: "pending_authorization",
    mode: variant.id,
    customer: defaultCustomer(customer),
    itemPriceId,
    currencyCode,
    trialPeriod,
    trialPeriodUnit,
    frequencyUnit,
    frequencyPeriod,
    amounts,
    paymentIntentId: paymentIntent.id,
    paymentIntentStatus: paymentIntent.status,
    customerId: null,
    subscriptionId: null,
    invoiceId: null,
    completedBy: null,
    error: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  saveSession(session);
  console.log(
    "[session:create]",
    session.id,
    session.mode,
    "pi=",
    paymentIntent.id,
    "amount=",
    amounts.paymentIntentAmount,
    "price=",
    itemPriceId,
  );

  return { session, paymentIntent };
}

export async function completeCheckoutSession(
  sessionId,
  { source = "browser" } = {},
) {
  let session = getSession(sessionId);
  if (!session) {
    const err = new Error(`Unknown checkout session: ${sessionId}`);
    err.status = 404;
    throw err;
  }

  if (session.status === "completed" && isFulfilled(session)) {
    console.log("[session:complete] already completed", session.id, "by", session.completedBy);
    return { session, reused: true };
  }

  if (session.status === "completing") {
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 200));
      session = getSession(sessionId);
      if (session.status === "completed") return { session, reused: true };
      if (session.status === "failed") break;
    }
  }

  session = updateSession(sessionId, { status: "completing", error: null });
  const variant = getVariant(session.mode);

  try {
    const piLookup = await chargebeeGet(
      `/payment_intents/${encodeURIComponent(session.paymentIntentId)}`,
    );
    const pi = piLookup.payment_intent;
    const piStatus = pi?.status;
    console.log("[session:complete] pi status", session.paymentIntentId, piStatus, "via", source);

    if (piStatus === "consumed" && isFulfilled(session)) {
      return {
        session: updateSession(sessionId, {
          status: "completed",
          paymentIntentStatus: piStatus,
        }),
        reused: true,
      };
    }

    if (piStatus !== "authorized" && piStatus !== "consumed") {
      const err = new Error(
        `Payment intent is ${piStatus}; expected authorized before completing checkout`,
      );
      err.status = 409;
      throw err;
    }

    if (piStatus === "consumed" && !isFulfilled(session)) {
      const err = new Error(
        "Payment intent already consumed but the session store has no subscription / invoice for it",
      );
      err.status = 409;
      throw err;
    }

    const customerResult = await chargebeeForm("/customers", {
      first_name: session.customer.firstName,
      last_name: session.customer.lastName,
      email: session.customer.email,
      "billing_address[country]": session.customer.country || "BR",
      "billing_address[city]": session.customer.city,
      "billing_address[state]": session.customer.state,
      "billing_address[zip]": session.customer.zip,
    });
    const customerId = customerResult.customer.id;

    let result;
    try {
      result =
        variant.completion === "invoice"
          ? await chargebeeForm(
              "/invoices/create_for_charge_items_and_charges",
              variant.buildInvoiceParams(session, customerId),
            )
          : await chargebeeForm(
              `/customers/${encodeURIComponent(customerId)}/subscription_for_items`,
              variant.buildSubscriptionParams(session),
            );
    } catch (error) {
      const msg = String(error.body?.message || error.message || "");
      if (/consumed|payment.intent/i.test(msg)) {
        const latest = getSession(sessionId);
        if (isFulfilled(latest)) return { session: latest, reused: true };
      }
      throw error;
    }

    const completed = updateSession(sessionId, {
      status: "completed",
      completedBy: source,
      customerId,
      subscriptionId: result.subscription?.id || null,
      subscriptionStatus: result.subscription?.status || null,
      invoiceId: result.invoice?.id || null,
      invoiceStatus: result.invoice?.status || null,
      paymentIntentStatus: "consumed",
      error: null,
    });

    console.log(
      "[session:complete] ok",
      completed.id,
      completed.mode,
      "sub=",
      completed.subscriptionId,
      completed.subscriptionStatus,
      "inv=",
      completed.invoiceId,
      completed.invoiceStatus,
      "via",
      source,
    );

    return {
      session: completed,
      customer: customerResult.customer,
      subscription: result.subscription,
      invoice: result.invoice,
      reused: false,
    };
  } catch (error) {
    updateSession(sessionId, { status: "failed", error: error.message });
    throw error;
  }
}

export async function completeCheckoutByPaymentIntentId(
  paymentIntentId,
  { source = "webhook" } = {},
) {
  const session = getSessionByPaymentIntentId(paymentIntentId);
  if (!session) {
    console.warn(
      "[session:complete] no checkout session for payment_intent",
      paymentIntentId,
    );
    return null;
  }
  return completeCheckoutSession(session.id, { source });
}

export function getCheckoutSession(sessionId) {
  return getSession(sessionId);
}
