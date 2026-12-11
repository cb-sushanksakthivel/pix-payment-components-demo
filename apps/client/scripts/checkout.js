/**
 * Checkout page — subscription plan or one-time charge selection, order summary,
 * Pix Payment Components.
 * Environment / site / keys live on Setup (setup.html).
 */

import {
  createEndpoints,
  formatMoney,
  normalizeEnvironment,
} from "/shared/env-resolve.js";
import { createApi } from "./api.js";
import { initChargebee } from "./chargebee-loader.js";
import { loadClientConfig, saveClientConfig } from "./runtime-config.js";
import { seedFromEnvFile } from "./env-seed.js";

const els = {
  status: document.getElementById("status"),
  result: document.getElementById("result"),
  log: document.getElementById("log"),
  orderMode: document.getElementById("order-mode"),
  orderTrial: document.getElementById("order-trial"),
  orderAmount: document.getElementById("order-amount"),
  orderRenewal: document.getElementById("order-renewal"),
  orderPrice: document.getElementById("order-price"),
  startBtn: document.getElementById("start-checkout"),
  paymentMount: document.getElementById("payment-component"),
  paymentWait: document.getElementById("payment-wait"),
  payBtn: document.getElementById("pay-pix"),
  syncCatalog: document.getElementById("sync-catalog"),
  catalogStatus: document.getElementById("catalog-status"),
  setupBanner: document.getElementById("setup-banner"),
  checkoutType: document.getElementById("checkout-type"),
  planDesc: document.getElementById("plan-desc"),
  itemPriceLabel: document.getElementById("item-price-label"),
  itemPriceDetail: document.getElementById("item-price-detail"),
  orderTrialRow: document.getElementById("order-trial-row"),
  orderMethod: document.getElementById("order-method"),
  siteChip: document.getElementById("site-chip"),
  chipSite: document.getElementById("chip-site"),
  chipEnv: document.getElementById("chip-env"),
  form: {
    itemPriceId: document.getElementById("cfg-item-price"),
    amount: document.getElementById("cfg-amount"),
    currencyCode: document.getElementById("cfg-currency"),
    frequencyUnit: document.getElementById("cfg-frequency-unit"),
    frequencyPeriod: document.getElementById("cfg-frequency-period"),
  },
};

let clientConfig = loadClientConfig();
let selectedEnvironment = normalizeEnvironment(clientConfig.environment);
/** @type {Map<string, object>} */
let catalogById = new Map();
let pendingItemPriceId = "";
let activeSessionId = null;
let paymentComponent = null;
let checkoutFinishing = false;
/** "subscription" (plan item prices → paid / trial) or "one_time" (charge item prices). */
let checkoutType = clientConfig.checkoutType === "one_time" ? "one_time" : "subscription";

function isOneTime() {
  return checkoutType === "one_time";
}

function log(message, data) {
  const line =
    typeof data === "undefined"
      ? message
      : `${message} ${JSON.stringify(data, null, 2)}`;
  console.log(message, data ?? "");
  if (els.log) {
    els.log.textContent = `${els.log.textContent}${line}\n\n`;
    els.log.scrollTop = els.log.scrollHeight;
  }
}

function setStatus(text) {
  els.status.textContent = text;
}

function showResult(text, isError = false) {
  els.result.hidden = false;
  els.result.textContent = text;
  els.result.classList.toggle("error", isError);
}

function setupReady(config = clientConfig) {
  return Boolean(
    config.site?.trim() &&
      config.publishableKey?.trim() &&
      config.apiKey?.trim(),
  );
}

function endpoints() {
  let jsCdnUrl = clientConfig.jsCdnUrl || "";
  // Predev PC iframe always comes from js.predev.in; ignore stale predev1 picks.
  if (selectedEnvironment === "predev" && /js\.predev1\.in/.test(jsCdnUrl)) {
    jsCdnUrl = "https://js.predev.in/v2/chargebee.js";
  }
  return createEndpoints({
    environment: selectedEnvironment,
    predevStack: clientConfig.predevStack || "",
    customJsCdnUrl: jsCdnUrl,
  });
}

function readPlanFields() {
  return {
    itemPriceId: els.form.itemPriceId.value.trim() || pendingItemPriceId,
    amount: Number(els.form.amount.value),
    currencyCode: els.form.currencyCode.value.trim() || "BRL",
    frequencyUnit: els.form.frequencyUnit.value.trim() || "month",
    frequencyPeriod: Number(els.form.frequencyPeriod.value || 1),
    mode: checkoutModeFromSku(selectedSku()),
  };
}

function api() {
  return createApi(clientConfig.apiBaseUrl || "http://localhost:8082");
}

function skuHasTrial(sku) {
  return Boolean(sku && Number(sku.trialPeriod) > 0);
}

function selectedSku() {
  return catalogById.get(els.form.itemPriceId.value) || null;
}

function checkoutModeFromSku(sku) {
  if (isOneTime()) return "one_time";
  return skuHasTrial(sku) ? "trial" : "paid";
}

const MODE_COPY = {
  paid: {
    pill: "Paid",
    caption: "Paid — charge + enroll now",
    method: "Pix Automático",
    payButton: "Pay with Pix",
    ready: "Ready — pay with Pix and authorize recurring enrollment.",
    selected: "Pix selected — pay + authorize recurring enrollment.",
  },
  trial: {
    pill: "Trial",
    caption: "Trial — enroll Pix now, charge after plan trial",
    method: "Pix Automático",
    payButton: "Authorize Pix enrollment",
    ready: "Ready — authorize Pix enrollment (nothing due today).",
    selected: "Pix selected — authorize enrollment (no charge today).",
  },
  one_time: {
    pill: "One-time",
    caption: "One-time — single Pix payment, no enrollment",
    method: "Pix",
    payButton: "Pay with Pix",
    ready: "Ready — pay once with Pix.",
    selected: "Pix selected — one-time payment.",
  },
};

function applyCheckoutTypeChrome() {
  for (const btn of els.checkoutType?.querySelectorAll(".segment") || []) {
    const active = btn.dataset.type === checkoutType;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  els.planDesc.textContent = isOneTime()
    ? "One-time charge from the catalog — paid with a single Pix payment."
    : "Catalog-driven — trial vs paid comes from the price.";
  els.itemPriceLabel.textContent = isOneTime() ? "Charge" : "Plan";
  els.syncCatalog.textContent = isOneTime() ? "Sync charges" : "Sync plans";
}

function setCheckoutType(next) {
  const type = next === "one_time" ? "one_time" : "subscription";
  if (type === checkoutType) return;
  checkoutType = type;
  pendingItemPriceId = "";
  clientConfig = saveClientConfig({ ...clientConfig, checkoutType, itemPriceId: "" });
  resetItemPriceSelect();
  els.catalogStatus.textContent = "";
  applyCheckoutTypeChrome();
  refreshOrderSummary();
  if (setupReady()) {
    syncCatalog().catch((error) => {
      els.catalogStatus.textContent = error.message;
    });
  }
}

function trialLabelFromSku(sku) {
  if (!skuHasTrial(sku)) return "None (paid plan)";
  const unit = sku.trialPeriodUnit || "day";
  return `${sku.trialPeriod} ${unit}${Number(sku.trialPeriod) === 1 ? "" : "s"} (from plan)`;
}

function resetItemPriceSelect() {
  const select = els.form.itemPriceId;
  select.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = isOneTime() ? "Sync charges to choose…" : "Sync plans to choose…";
  select.appendChild(placeholder);
  select.value = "";
  catalogById = new Map();
}

function renderCatalogOptions(items, { preferredId } = {}) {
  const select = els.form.itemPriceId;
  const previous = preferredId || pendingItemPriceId || "";
  catalogById = new Map(items.map((sku) => [sku.id, sku]));

  select.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = isOneTime()
      ? "No active charge prices found"
      : "No active plan prices found";
    select.appendChild(empty);
    return;
  }

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = `Select a ${isOneTime() ? "charge" : "plan"} (${items.length})`;
  select.appendChild(placeholder);

  for (const sku of items) {
    const opt = document.createElement("option");
    opt.value = sku.id;
    opt.textContent = sku.label || sku.id;
    select.appendChild(opt);
  }

  if (previous && catalogById.has(previous)) {
    select.value = previous;
    pendingItemPriceId = previous;
  } else {
    select.value = "";
  }
}

function applySkuToForm(sku) {
  if (!sku) return;
  els.form.itemPriceId.value = sku.id;
  pendingItemPriceId = sku.id;
  if (sku.amount != null) els.form.amount.value = sku.amount;
  if (sku.currencyCode) els.form.currencyCode.value = sku.currencyCode;
  if (sku.period != null) els.form.frequencyPeriod.value = sku.period;
  if (sku.periodUnit) els.form.frequencyUnit.value = sku.periodUnit;
  clientConfig = saveClientConfig({
    ...clientConfig,
    ...readPlanFields(),
    mode: checkoutModeFromSku(sku),
  });
  refreshOrderSummary();
}

function refreshOrderSummary() {
  const sku = selectedSku();
  const empty = "—";

  // Only show plan fields after a catalog option is actually selected —
  // never leak a stale saved itemPriceId before Sync.
  els.orderTrialRow.hidden = isOneTime();
  els.orderMethod.textContent = isOneTime() ? "Pix" : "Pix Automático";

  if (!sku) {
    els.orderPrice.textContent = empty;
    els.orderTrial.textContent = empty;
    els.orderMode.textContent = isOneTime()
      ? "Sync charges and pick one"
      : "Sync plans and pick an item price";
    els.orderAmount.textContent = empty;
    els.orderRenewal.textContent = empty;
    els.itemPriceDetail.hidden = true;
    document.getElementById("order-panel")?.classList.remove("has-plan");
    document.getElementById("order-badge")?.replaceChildren();
    return;
  }

  const mode = checkoutModeFromSku(sku);
  const amount = Number(sku.amount ?? els.form.amount.value);
  const currency = sku.currencyCode || els.form.currencyCode.value || "BRL";
  const period = sku.period ?? Number(els.form.frequencyPeriod.value || 1);
  const unit = sku.periodUnit || els.form.frequencyUnit.value || "month";

  els.orderPrice.textContent = sku.id;
  els.itemPriceDetail.textContent = sku.id;
  els.itemPriceDetail.hidden = false;
  els.orderTrial.textContent = trialLabelFromSku(sku);
  els.orderMode.textContent = MODE_COPY[mode].caption;
  els.orderAmount.textContent =
    mode === "trial"
      ? `${formatMoney(0, currency)} (trial)`
      : formatMoney(amount, currency);
  els.orderRenewal.textContent =
    mode === "one_time"
      ? "None — one-time"
      : `${formatMoney(amount, currency)} / ${period} ${unit}`;

  document.getElementById("order-panel")?.classList.add("has-plan");
  const badge = document.getElementById("order-badge");
  if (badge) {
    badge.replaceChildren();
    const pill = document.createElement("span");
    pill.className = "mode-pill " + (mode === "one_time" ? "one-time" : mode);
    pill.textContent = MODE_COPY[mode].pill;
    badge.appendChild(pill);
  }
}

function refreshSetupChrome() {
  const ready = setupReady();
  els.setupBanner.hidden = ready;
  els.siteChip.hidden = !ready;
  if (ready) {
    els.chipSite.textContent = clientConfig.site;
    const env = normalizeEnvironment(clientConfig.environment);
    els.chipEnv.textContent =
      env === "predev"
        ? `Predev / ${clientConfig.predevStack || "—"}`
        : env === "devcb"
          ? "Dev"
          : "Prod";
  }
  els.startBtn.disabled = !ready;
  els.syncCatalog.disabled = !ready;
}

async function persistPlanToServer() {
  const values = readPlanFields();
  await api().putConfig({
    environment: clientConfig.environment,
    predevStack: clientConfig.predevStack,
    site: clientConfig.site,
    apiKey: clientConfig.apiKey,
    itemPriceId: values.itemPriceId,
    amount: values.amount,
    currencyCode: values.currencyCode,
    frequencyUnit: values.frequencyUnit,
    frequencyPeriod: values.frequencyPeriod,
  });
}

async function syncCatalog() {
  if (!setupReady()) {
    throw new Error(`Configure Setup before syncing ${isOneTime() ? "charges" : "plans"}.`);
  }
  if (clientConfig.environment === "predev" && !clientConfig.predevStack) {
    throw new Error("Set a predev stack on the Setup page.");
  }

  await persistPlanToServer();

  const kind = isOneTime() ? "charge" : "plan";
  els.catalogStatus.textContent = `Fetching ${kind} prices…`;
  els.syncCatalog.disabled = true;
  try {
    const { items, count } = await api().listItemPrices({ type: kind });
    renderCatalogOptions(items, {
      preferredId: readPlanFields().itemPriceId || pendingItemPriceId,
    });
    els.catalogStatus.textContent = `Loaded ${count} active ${kind} price${count === 1 ? "" : "s"}`;
    log("catalog synced", { kind, count });

    const selected = catalogById.get(els.form.itemPriceId.value);
    if (selected) applySkuToForm(selected);
    else refreshOrderSummary();
  } finally {
    els.syncCatalog.disabled = !setupReady();
  }
}

async function waitForCompletion(sessionId, { timeoutMs = 60000 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const { session } = await api().fetchSession(sessionId);
    log("session poll", {
      status: session.status,
      completedBy: session.completedBy,
      subscriptionId: session.subscriptionId,
    });
    if (session.status === "completed") return session;
    if (session.status === "failed") throw new Error(session.error || "Checkout failed");
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Timed out waiting for checkout completion");
}

const onError = (error) => {
  log("onError", error);
  const code = error?.error_code || error?.api_error_code || error?.code;
  const msg = String(error?.error_msg || error?.message || "");
  if (
    code === "payment_intent_authorized" ||
    /payment intent is authorized/i.test(msg)
  ) {
    setStatus("Payment intent already authorized — completing checkout…");
    if (activeSessionId && !checkoutFinishing) {
      onSuccess({ id: null, status: "authorized" }, { note: "recover_from_already_authorized" });
    }
    return;
  }
  setStatus("Payment failed — customer can retry or pick another method.");
  showResult(error?.message || "Payment could not be completed.", true);
};

const onPaymentMethodChange = (paymentMethodType) => {
  log("onPaymentMethodChange", { paymentMethodType });
  const mode = checkoutModeFromSku(selectedSku());
  setStatus(
    paymentMethodType === "pix"
      ? MODE_COPY[mode].selected
      : `Selected: ${paymentMethodType}`,
  );
};

const onSuccess = async (paymentIntent, extra) => {
  if (checkoutFinishing) {
    log("onSuccess ignored (already finishing)", { sessionId: activeSessionId });
    return;
  }
  checkoutFinishing = true;

  log("onSuccess paymentIntent", {
    id: paymentIntent?.id,
    status: paymentIntent?.status,
  });
  if (extra) log("onSuccess extra", extra);

  setStatus("Authorized — completing checkout…");

  try {
    try {
      const immediate = await api().completeSession(activeSessionId);
      log("complete response", {
        reused: immediate.reused,
        completedBy: immediate.session?.completedBy,
        subscriptionId: immediate.session?.subscriptionId,
      });
    } catch (error) {
      log("complete via browser deferred", {
        message: error.message,
        details: error.body,
      });
    }

    const session = await waitForCompletion(activeSessionId);
    if (session.mode === "one_time") {
      showResult(
        `Invoice ${session.invoiceId} (${session.invoiceStatus || "created"}) via ${session.completedBy}. One-time payment — no subscription or enrollment.`,
      );
    } else {
      const trialNote =
        session.mode === "trial" ? " First charge follows the plan trial." : "";
      showResult(
        `Subscription ${session.subscriptionId} (${session.subscriptionStatus || "created"}) via ${session.completedBy}.${trialNote}`,
      );
    }
    setStatus("Done.");
  } catch (error) {
    log("completion failed", { message: error.message });
    showResult(error.message, true);
    setStatus(error.message);
  }
};

async function teardownComponents() {
  try {
    await paymentComponent?.close?.();
  } catch (_) {
    /* ignore */
  }
  paymentComponent = null;
  els.paymentMount.innerHTML = "";
  if (els.paymentWait) els.paymentWait.hidden = false;
  if (els.payBtn) {
    els.payBtn.hidden = true;
    els.payBtn.disabled = false;
    els.payBtn.onclick = null;
  }
}

async function startCheckout() {
  if (!setupReady()) {
    setStatus("Open Setup and save site + both API keys first.");
    showResult("Missing setup", true);
    return;
  }
  if (!els.form.itemPriceId.value.trim() || !catalogById.has(els.form.itemPriceId.value)) {
    const what = isOneTime() ? "charge" : "plan";
    setStatus(`Sync ${what}s and pick a ${what}.`);
    showResult(`Pick a ${what} after Sync ${what}s`, true);
    return;
  }

  const values = {
    ...clientConfig,
    ...readPlanFields(),
  };

  await persistPlanToServer();

  const ep = endpoints();
  const domain = ep.initDomain(values.site);
  const jsUrl = ep.jsCdnUrl();

  els.result.hidden = true;
  checkoutFinishing = false;
  await teardownComponents();
  setStatus("Creating checkout session…");

  log("init Chargebee", {
    site: values.site,
    environment: values.environment,
    predevStack: values.predevStack,
    domain,
    jsUrl,
  });

  const cb = await initChargebee({
    site: values.site,
    publishableKey: values.publishableKey,
    domain: domain || undefined,
    jsUrl,
  });

  const customer = {
    firstName: "Demo",
    lastName: "Customer",
    email: `demo+${Date.now()}@example.com`,
  };

  const { session, paymentIntent } = await api().createSession({
    mode: values.mode,
    customer,
    plan: {
      itemPriceId: values.itemPriceId,
      amount: values.amount,
      currencyCode: values.currencyCode,
      frequencyUnit: values.frequencyUnit,
      frequencyPeriod: values.frequencyPeriod,
      trialPeriod: selectedSku()?.trialPeriod ?? null,
      trialPeriodUnit: selectedSku()?.trialPeriodUnit ?? null,
    },
  });

  activeSessionId = session.id;
  log("session created", {
    id: session.id,
    mode: session.mode,
    amounts: session.amounts,
    paymentIntentId: paymentIntent.id,
  });

  refreshOrderSummary();
  els.orderAmount.textContent = session.amounts.dueTodayLabel;
  els.orderRenewal.textContent = `${formatMoney(session.amounts.renewalAmount, session.currencyCode)} / ${session.frequencyPeriod} ${session.frequencyUnit}`;
  els.orderPrice.textContent = session.itemPriceId;
  els.orderMode.textContent = MODE_COPY[session.mode].caption;
  if (session.mode === "one_time") els.orderRenewal.textContent = "None — one-time";

  const isPayless =
    session.mode === "trial" ||
    Number(session.amounts?.paymentIntentAmount) === 0 ||
    Number(paymentIntent?.amount) === 0;

  // The plan line's name fills the statement descriptor's {{plan.name}} (dLocal sends it as the Pix Automático
  // enrollment description). PC forwards these lines to chargebee.js as paymentInfo.lineItems.
  const planName = selectedSku()?.name || session.itemPriceId;
  const isOneTimeSession = session.mode === "one_time";
  const cartLineItems = [
    { id: session.itemPriceId, type: isOneTimeSession ? "charge" : "plan", name: planName },
  ];

  // One-time: plain Pix payment — paymentType one_time, no subscription block, no enrollment.
  const additionalData = isOneTimeSession
    ? { paymentType: "one_time" }
    : {
        paymentType: "recurring",
        ...(isPayless ? { allowPaylessPaymentMethodAddition: true } : {}),
        subscription: {
          frequencyUnit: session.frequencyUnit,
          frequencyPeriod: session.frequencyPeriod,
          mandateFloorAmount: session.amounts.mandateFloorAmount,
        },
      };

  const context = {
    customer,
    billingAddress: { countryCode: "BR" },
    cart: { lineItems: cartLineItems },
    additionalData,
  };

  log("payment component context.cart.lineItems", context.cart.lineItems);
  log("payment component context.additionalData", context.additionalData);
  if (isPayless && context.additionalData.allowPaylessPaymentMethodAddition !== true) {
    log("WARN: payless trial but allowPaylessPaymentMethodAddition was not set on context");
  }
  // PC (always js.predev.in on Predev) must forward this into paymentInfo for
  // chargebee-js to put it on confirm. Live predev PC build still omits it;
  // js1.chargebee.com PC has GATEENGG-27923 / #639.
  if (isPayless && /js\.predev\.in/.test(jsUrl)) {
    log(
      "WARN: js.predev.in Payment Components do not forward allowPaylessPaymentMethodAddition yet — confirm omits it → Amount too low. Needs a predev PC deploy of #639.",
    );
  }
  if (
    isPayless &&
    values.environment === "production" &&
    /^https:\/\/js\.chargebee\.com\//.test(jsUrl)
  ) {
    log(
      "WARN: js.chargebee.com PC may be pre-#639. Prefer js1.chargebee.com on Setup.",
    );
  }

  const components = cb.components({
    locale: "pt",
    style: {
      theme: { accentColor: "blue", appearance: "light" },
      variables: { spacing: 1.25 },
    },
  });

  paymentComponent = components.create(
    "payment",
    {
      paymentIntent,
      layout: { type: "tab", showRadioButtons: true },
      paymentMethods: { allowed: ["pix"], sortOrder: ["pix"] },
      context,
    },
    { onError, onSuccess, onPaymentMethodChange },
  );

  await paymentComponent.mount("#payment-component");
  if (els.paymentWait) els.paymentWait.hidden = true;

  if (typeof paymentComponent.update === "function") {
    await paymentComponent.update({ context, paymentIntent });
    log("payment component update()", {
      paymentType: context.additionalData.paymentType,
      allowPaylessPaymentMethodAddition:
        context.additionalData.allowPaylessPaymentMethodAddition === true,
    });
  }

  if (els.payBtn) {
    els.payBtn.hidden = false;
    els.payBtn.disabled = false;
    els.payBtn.textContent = MODE_COPY[values.mode].payButton;
    els.payBtn.onclick = async () => {
      if (checkoutFinishing || els.payBtn.disabled) return;
      els.payBtn.disabled = true;
      setStatus("Confirming Pix…");
      try {
        await paymentComponent.validate();
        await paymentComponent.confirm();
      } catch (error) {
        log("confirm() threw", {
          message: error?.message || String(error),
          error_code: error?.error_code,
        });
        if (!checkoutFinishing) {
          els.payBtn.disabled = false;
          onError(error);
        }
      }
    };
  }

  setStatus(MODE_COPY[session.mode].ready);
}

async function boot() {
  const seeded = await seedFromEnvFile();
  clientConfig = { ...clientConfig, ...seeded, ...loadClientConfig() };
  selectedEnvironment = normalizeEnvironment(clientConfig.environment);

  if (clientConfig.amount != null) els.form.amount.value = clientConfig.amount;
  if (clientConfig.currencyCode) els.form.currencyCode.value = clientConfig.currencyCode;
  if (clientConfig.frequencyUnit) els.form.frequencyUnit.value = clientConfig.frequencyUnit;
  if (clientConfig.frequencyPeriod != null) {
    els.form.frequencyPeriod.value = clientConfig.frequencyPeriod;
  }
  pendingItemPriceId = String(clientConfig.itemPriceId || "").trim();
  applyCheckoutTypeChrome();
  resetItemPriceSelect();

  try {
    const serverConfig = await api().getConfig();
    const saved = loadClientConfig();
    clientConfig = {
      ...clientConfig,
      environment:
        saved.environment || serverConfig.environment || clientConfig.environment,
      predevStack:
        saved.predevStack || serverConfig.predevStack || clientConfig.predevStack,
      site: saved.site || serverConfig.site || clientConfig.site,
      itemPriceId: saved.itemPriceId || serverConfig.itemPriceId || clientConfig.itemPriceId,
      amount: saved.amount ?? serverConfig.amount ?? clientConfig.amount,
      currencyCode:
        saved.currencyCode || serverConfig.currencyCode || clientConfig.currencyCode,
      frequencyUnit:
        saved.frequencyUnit || serverConfig.frequencyUnit || clientConfig.frequencyUnit,
      frequencyPeriod:
        saved.frequencyPeriod ??
        serverConfig.frequencyPeriod ??
        clientConfig.frequencyPeriod,
    };
    selectedEnvironment = normalizeEnvironment(clientConfig.environment);
    pendingItemPriceId = String(clientConfig.itemPriceId || "").trim();
    if (clientConfig.amount != null) els.form.amount.value = clientConfig.amount;
    if (clientConfig.currencyCode) els.form.currencyCode.value = clientConfig.currencyCode;
    if (clientConfig.frequencyUnit) els.form.frequencyUnit.value = clientConfig.frequencyUnit;
    if (clientConfig.frequencyPeriod != null) {
      els.form.frequencyPeriod.value = clientConfig.frequencyPeriod;
    }
  } catch (error) {
    console.warn("Could not load server config yet", error);
    setStatus("Demo API unreachable — start the server, then refresh.");
  }

  refreshSetupChrome();
  refreshOrderSummary();
  if (setupReady()) {
    setStatus(
      isOneTime()
        ? "Sync charges, pick one, then start checkout."
        : "Sync plans, pick a price, then start checkout.",
    );
  } else {
    setStatus("Open Setup to connect a site, then return here.");
  }
}

els.syncCatalog?.addEventListener("click", () => {
  syncCatalog().catch((error) => {
    els.catalogStatus.textContent = error.message;
    showResult(error.message, true);
  });
});

els.checkoutType?.addEventListener("click", (event) => {
  const btn = event.target.closest(".segment");
  if (btn) setCheckoutType(btn.dataset.type);
});

els.form.itemPriceId?.addEventListener("change", () => {
  const sku = catalogById.get(els.form.itemPriceId.value);
  if (sku) applySkuToForm(sku);
  else refreshOrderSummary();
});

els.startBtn?.addEventListener("click", () => {
  startCheckout().catch((error) => {
    console.error(error);
    setStatus(error.message);
    showResult(error.message, true);
  });
});

boot();
