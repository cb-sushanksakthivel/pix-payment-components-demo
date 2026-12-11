/**
 * Payment Components Pix demo — backend
 *
 *   GET  /health
 *   GET  /config                 public runtime config + variants
 *   PUT  /config                 save plan/env for this run
 *   DELETE /config               clear runtime overrides
 *   POST /checkout/sessions
 *   GET  /checkout/sessions/:id
 *   POST /checkout/sessions/:id/complete
 *   POST /webhooks/chargebee
 */

import express from "express";
import cors from "cors";
import { env } from "./env.js";
import { markEventProcessed } from "./store.js";
import {
  getPublicConfig,
  updateRuntimeConfig,
  clearRuntimeConfig,
  resolveApiKey,
} from "./runtime-config.js";
import {
  createCheckoutSession,
  completeCheckoutSession,
  completeCheckoutByPaymentIntentId,
  getCheckoutSession,
} from "./checkout-service.js";
import { listItemPrices } from "./catalog-service.js";

const app = express();
const PORT = 8082;

app.use(cors({ origin: true }));
app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

function requireConfigured(_req, res, next) {
  if (!resolveApiKey()) {
    return res.status(500).json({
      error:
        "Save a full-access API key on Setup (or set apiKey in apps/server/env.js).",
    });
  }
  const config = getPublicConfig();
  if (!config.site || String(config.site).includes("your-")) {
    return res.status(500).json({
      error: "Set site in Setup or apps/server/env.js before running.",
    });
  }
  next();
}

function webhookAuth(req, res, next) {
  if (!env.webhookUser || !env.webhookPassword) return next();
  const header = req.headers.authorization || "";
  if (!header.startsWith("Basic ")) {
    res.set("WWW-Authenticate", "Basic");
    return res.status(401).json({ error: "Unauthorized" });
  }
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const [user, pass] = decoded.split(":");
  if (user !== env.webhookUser || pass !== env.webhookPassword) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, ...getPublicConfig() });
});

app.get("/config", (_req, res) => {
  res.json(getPublicConfig());
});

app.put("/config", (req, res) => {
  try {
    res.json(updateRuntimeConfig(req.body || {}));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.delete("/config", (_req, res) => {
  res.json(clearRuntimeConfig());
});

/**
 * Active item prices for the checkout dropdown (PC 2.0).
 * Query: ?type=plan|charge (default plan), ?currency=BRL (optional filter)
 */
app.get("/catalog/item-prices", requireConfigured, async (req, res) => {
  try {
    const items = await listItemPrices({
      currencyCode: req.query.currency || "",
      itemType: req.query.type || "plan",
    });
    res.json({
      count: items.length,
      items,
    });
  } catch (error) {
    console.error("[catalog/item-prices] failed", error.body || error.message);
    res.status(error.status || 500).json({
      error: error.message,
      details: error.body,
    });
  }
});

/**
 * Start checkout.
 * Body: { mode, customer?, plan? }
 * plan may override itemPriceId / amount / currency / trial fields for this session only.
 */
app.post("/checkout/sessions", requireConfigured, async (req, res) => {
  try {
    const { session, paymentIntent } = await createCheckoutSession({
      mode: req.body?.mode,
      customer: req.body?.customer || {},
      plan: req.body?.plan || {},
    });
    res.status(201).json({
      session: publicSession(session),
      paymentIntent,
    });
  } catch (error) {
    console.error("[checkout/sessions] failed", error.body || error.message);
    res.status(error.status || 500).json({
      error: error.message,
      details: error.body,
    });
  }
});

app.get("/checkout/sessions/:id", (req, res) => {
  const session = getCheckoutSession(req.params.id);
  if (!session) return res.status(404).json({ error: "Session not found" });
  res.json({ session: publicSession(session) });
});

app.post("/checkout/sessions/:id/complete", requireConfigured, async (req, res) => {
  try {
    const result = await completeCheckoutSession(req.params.id, {
      source: "browser",
    });
    res.json({
      reused: result.reused,
      session: publicSession(result.session),
      customer: result.customer,
      subscription: result.subscription,
      invoice: result.invoice,
    });
  } catch (error) {
    console.error("[checkout/complete] failed", error.body || error.message);
    res.status(error.status || 500).json({
      error: error.message,
      details: error.body,
      session: publicSession(getCheckoutSession(req.params.id)),
    });
  }
});

app.post("/webhooks/chargebee", webhookAuth, async (req, res) => {
  const event = req.body;
  const eventId = event?.id;
  const eventType = event?.event_type;

  console.log("[webhook]", eventType, eventId);

  try {
    if (markEventProcessed(eventId)) {
      console.log("[webhook] duplicate ignored", eventId);
      return res.status(200).json({ received: true, duplicate: true });
    }

    switch (eventType) {
      case "payment_intent_updated": {
        const pi = event?.content?.payment_intent;
        console.log("[webhook] payment_intent", pi?.id, pi?.status);
        if (pi?.status === "authorized") {
          await completeCheckoutByPaymentIntentId(pi.id, { source: "webhook" });
        }
        break;
      }
      case "payment_failed": {
        const txn = event?.content?.transaction;
        const invoice = event?.content?.invoice;
        console.log("[webhook] payment_failed", {
          transaction_id: txn?.id,
          invoice_id: invoice?.id,
          error_code: txn?.error_code,
          error_text: txn?.error_text,
        });
        break;
      }
      case "subscription_created":
      case "subscription_activated":
      case "subscription_started": {
        const sub = event?.content?.subscription;
        console.log("[webhook]", eventType, sub?.id, sub?.status, "trial_end=", sub?.trial_end);
        break;
      }
      case "invoice_updated":
      case "invoice_generated": {
        const inv = event?.content?.invoice;
        console.log("[webhook]", eventType, inv?.id, inv?.status, "dunning=", inv?.dunning_status);
        break;
      }
      case "subscription_cancelled": {
        const sub = event?.content?.subscription;
        console.log(
          "[webhook] subscription_cancelled",
          sub?.id,
          "— Pix enrollment is NOT auto-revoked; delete payment source if required",
        );
        break;
      }
      default:
        console.log("[webhook] unhandled event type (ok)", eventType);
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error("[webhook] handler error", error.body || error.message);
    res.status(500).json({ error: "webhook handler failed" });
  }
});

function publicSession(session) {
  if (!session) return null;
  return {
    id: session.id,
    status: session.status,
    mode: session.mode,
    amounts: session.amounts,
    currencyCode: session.currencyCode,
    itemPriceId: session.itemPriceId,
    frequencyUnit: session.frequencyUnit,
    frequencyPeriod: session.frequencyPeriod,
    paymentIntentId: session.paymentIntentId,
    paymentIntentStatus: session.paymentIntentStatus,
    customerId: session.customerId,
    subscriptionId: session.subscriptionId,
    subscriptionStatus: session.subscriptionStatus,
    invoiceId: session.invoiceId,
    invoiceStatus: session.invoiceStatus,
    completedBy: session.completedBy,
    trialPeriod: session.trialPeriod,
    trialPeriodUnit: session.trialPeriodUnit,
    error: session.error,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

app.listen(PORT, () => {
  const config = getPublicConfig();
  console.log(`API server running at http://localhost:${PORT}/`);
  console.log(`  env=${config.environment} site=${config.site} price=${config.itemPriceId}`);
  console.log(`Health:  GET  http://localhost:${PORT}/health`);
  console.log(`Config:  GET/PUT/DELETE http://localhost:${PORT}/config`);
  console.log(`Webhook: POST http://localhost:${PORT}/webhooks/chargebee`);
});
