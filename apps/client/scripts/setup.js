/**
 * Setup page — environment, site, keys, CDN.
 * Saved to localStorage + demo server /config for this run.
 */

import {
  createEndpoints,
  normalizeEnvironment,
  JS_CDNS,
} from "/shared/env-resolve.js";
import { createApi } from "./api.js";
import {
  loadClientConfig,
  saveClientConfig,
  clearClientConfig,
} from "./runtime-config.js";
import { seedFromEnvFile } from "./env-seed.js";

const els = {
  applySetup: document.getElementById("apply-setup"),
  resetSetup: document.getElementById("reset-setup"),
  setupStatus: document.getElementById("setup-status"),
  resolvedJs: document.getElementById("resolved-js"),
  resolvedApp: document.getElementById("resolved-app"),
  resolvedDomain: document.getElementById("resolved-domain"),
  envSegments: document.getElementById("env-segments"),
  predevWrap: document.getElementById("predev-stack-wrap"),
  predevStack: document.getElementById("cfg-predev-stack"),
  cdnWrap: document.getElementById("cdn-wrap"),
  cdnSegments: document.getElementById("cdn-segments"),
  form: {
    site: document.getElementById("cfg-site"),
    publishableKey: document.getElementById("cfg-publishable-key"),
    apiKey: document.getElementById("cfg-api-key"),
    apiBaseUrl: document.getElementById("cfg-api-base"),
  },
};

let clientConfig = loadClientConfig();
let selectedEnvironment = normalizeEnvironment(clientConfig.environment);
let selectedJsCdn = clientConfig.jsCdnUrl || "";

function readForm() {
  return {
    environment: selectedEnvironment,
    predevStack: els.predevStack.value.trim(),
    jsCdnUrl: selectedJsCdn,
    site: els.form.site.value.trim(),
    publishableKey: els.form.publishableKey.value.trim(),
    apiKey: els.form.apiKey.value.trim(),
    apiBaseUrl: els.form.apiBaseUrl.value.trim() || "http://localhost:8082",
  };
}

function fillForm(config) {
  selectedEnvironment = normalizeEnvironment(config.environment);
  selectedJsCdn = config.jsCdnUrl || "";
  // Predev PC always loads from js.predev.in — drop stale predev1 CDN picks.
  if (
    selectedEnvironment === "predev" &&
    /js\.predev1\.in/.test(selectedJsCdn)
  ) {
    selectedJsCdn = "https://js.predev.in/v2/chargebee.js";
  }
  els.predevStack.value = config.predevStack || "";
  els.form.site.value = config.site || "";
  els.form.publishableKey.value = config.publishableKey || "";
  els.form.apiKey.value = config.apiKey || "";
  els.form.apiBaseUrl.value = config.apiBaseUrl || "http://localhost:8082";
  syncEnvUi();
  updateResolvedPreview();
}

function endpoints() {
  return createEndpoints({
    environment: selectedEnvironment,
    predevStack: els.predevStack.value,
    customJsCdnUrl: selectedJsCdn,
  });
}

function syncEnvUi() {
  [...els.envSegments.querySelectorAll(".segment")].forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.env === selectedEnvironment);
  });
  els.predevWrap.hidden = selectedEnvironment !== "predev";
  els.cdnWrap.hidden = false;
  renderCdnSegments();
}

function renderCdnSegments() {
  const choices = JS_CDNS[selectedEnvironment] || [];
  const ep = createEndpoints({
    environment: selectedEnvironment,
    predevStack: els.predevStack.value,
  });
  const fallback = ep.defaultJsCdnUrl();
  if (!choices.includes(selectedJsCdn)) {
    selectedJsCdn = choices.includes(fallback) ? fallback : choices[0] || "";
  }

  els.cdnSegments.innerHTML = "";
  choices.forEach((url) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "segment" + (url === selectedJsCdn ? " active" : "");
    btn.textContent = shortCdnLabel(url);
    btn.title = url;
    btn.addEventListener("click", () => {
      selectedJsCdn = url;
      renderCdnSegments();
      updateResolvedPreview();
    });
    els.cdnSegments.appendChild(btn);
  });
}

function shortCdnLabel(url) {
  return url.replace("https://", "").replace("/v2/chargebee.js", "");
}

function updateResolvedPreview() {
  try {
    const values = readForm();
    const ep = endpoints();
    const site = values.site || "{site}";
    els.resolvedApp.textContent = values.site
      ? ep.siteHost(values.site)
      : `{site}.${ep.domainSuffix()}`;
    els.resolvedJs.textContent = ep.jsCdnUrl();
    els.resolvedDomain.textContent = values.site
      ? ep.initDomain(values.site) || "(default / prod)"
      : selectedEnvironment === "production"
        ? "(default / prod)"
        : ep.siteOrigin(site);
  } catch (error) {
    els.resolvedApp.textContent = error.message;
    els.resolvedJs.textContent = "—";
    els.resolvedDomain.textContent = "—";
  }
}

function api() {
  return createApi(readForm().apiBaseUrl);
}

async function applySetup() {
  const values = readForm();
  if (values.environment === "predev" && !values.predevStack) {
    throw new Error("Enter a predev stack (e.g. predev2).");
  }
  if (!values.site || !values.publishableKey || !values.apiKey) {
    throw new Error(
      "Site, publishable key, and full-access API key are required.",
    );
  }

  const previous = loadClientConfig();
  clientConfig = saveClientConfig({
    ...previous,
    ...values,
  });
  els.setupStatus.textContent = "Saving…";

  const serverConfig = await api().putConfig({
    environment: values.environment,
    predevStack: values.predevStack,
    site: values.site,
    apiKey: values.apiKey,
    itemPriceId: previous.itemPriceId,
    amount: previous.amount,
    currencyCode: previous.currencyCode,
    frequencyUnit: previous.frequencyUnit,
    frequencyPeriod: previous.frequencyPeriod,
  });

  updateResolvedPreview();
  els.setupStatus.textContent = `Saved · ${serverConfig.environment}${
    serverConfig.predevStack ? "/" + serverConfig.predevStack : ""
  } · ${serverConfig.site}`;
}

async function resetSetup() {
  clearClientConfig();
  await api().clearConfig().catch(() => null);
  const seeded = await seedFromEnvFile();
  clientConfig = {
    ...seeded,
    publishableKey: seeded.publishableKey || "",
    apiKey: seeded.apiKey || "",
    jsCdnUrl: seeded.jsCdnUrl || "",
    apiBaseUrl: seeded.apiBaseUrl || "http://localhost:8082",
  };
  fillForm(clientConfig);
  els.setupStatus.textContent = "Reset to env.js defaults";
}

async function boot() {
  const seeded = await seedFromEnvFile();
  clientConfig = { ...clientConfig, ...seeded, ...loadClientConfig() };

  try {
    const serverConfig = await createApi(clientConfig.apiBaseUrl).getConfig();
    const saved = loadClientConfig();
    clientConfig = {
      ...clientConfig,
      environment:
        saved.environment || serverConfig.environment || clientConfig.environment,
      predevStack:
        saved.predevStack || serverConfig.predevStack || clientConfig.predevStack,
      site: saved.site || serverConfig.site || clientConfig.site,
    };
  } catch {
    els.setupStatus.textContent =
      "Demo API unreachable — start the server, then Save.";
  }

  fillForm(clientConfig);
}

els.envSegments?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-env]");
  if (!btn) return;
  selectedEnvironment = btn.dataset.env;
  selectedJsCdn = "";
  syncEnvUi();
  updateResolvedPreview();
});

els.predevStack?.addEventListener("input", () => {
  syncEnvUi();
  updateResolvedPreview();
});

["input", "change"].forEach((evt) => {
  Object.values(els.form).forEach((input) => {
    input?.addEventListener(evt, updateResolvedPreview);
  });
});

els.applySetup?.addEventListener("click", () => {
  applySetup().catch((error) => {
    els.setupStatus.textContent = error.message;
  });
});

els.resetSetup?.addEventListener("click", () => {
  resetSetup().catch((error) => {
    els.setupStatus.textContent = error.message;
  });
});

boot();
