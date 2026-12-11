/**
 * Chargebee environment resolution for this demo.
 *
 * Environments: production | devcb | predev
 * Predev needs a stack id (predev2, predev51, …) → domain `{site}.predev{N}.in`
 * JS CDN defaults from env; can override (js vs js1 on prod/dev).
 * Predev always uses js.predev.in — PC iframe assets also come from there
 * (js.predev1.in is a separate chargebee.js feature host; not needed for PC).
 * Chargebee.init({ domain }) is set only for non-prod.
 */

export const ENVIRONMENTS = [
  { id: "production", label: "Prod" },
  { id: "devcb", label: "Dev" },
  { id: "predev", label: "Predev" },
];

/** CDNs developers commonly switch between (Custom JS / PC testing). */
export const JS_CDNS = {
  // js1 has the GATEENGG-27923 PC build; js.chargebee.com is still awaiting deploy approval.
  production: [
    "https://js1.chargebee.com/v2/chargebee.js",
    "https://js.chargebee.com/v2/chargebee.js",
  ],
  devcb: [
    "https://js.devcb.in/v2/chargebee.js",
    "https://js1.devcb.in/v2/chargebee.js",
  ],
  predev: ["https://js.predev.in/v2/chargebee.js"],
};

/**
 * Accepts `predev2`, `predev2.in`, or `2` → `predev2.in`.
 * Returns null if invalid / empty.
 */
export function normalizePredevDomain(raw) {
  let value = String(raw || "").trim().toLowerCase();
  if (!value) return null;

  if (value.startsWith("https://")) value = value.slice("https://".length);
  else if (value.startsWith("http://")) value = value.slice("http://".length);
  if (value.endsWith("/")) value = value.slice(0, -1);

  if (/^\d+$/.test(value)) value = `predev${value}`;
  if (!value.endsWith(".in")) value = `${value}.in`;

  if (!/^predev\d*\.in$/.test(value)) return null;
  return value;
}

export function normalizeEnvironment(raw) {
  const value = String(raw || "").trim().toLowerCase();
  if (value === "dev" || value === "devcb") return "devcb";
  if (value === "predev") return "predev";
  if (value === "prod" || value === "production" || !value) return "production";
  // Legacy free-text like "predev2" → treat as predev (stack should be set separately)
  if (/^predev\d*$/.test(value) || /^predev\d*\.in$/.test(value)) return "predev";
  return "production";
}

/**
 * @param {{ environment: string, predevStack?: string, customJsCdnUrl?: string }} opts
 */
export function createEndpoints({
  environment,
  predevStack = "",
  customJsCdnUrl = "",
} = {}) {
  const env = normalizeEnvironment(environment);

  function domainSuffix() {
    if (env === "production") return "chargebee.com";
    if (env === "devcb") return "devcb.in";
    const suffix = normalizePredevDomain(predevStack);
    if (!suffix) {
      throw new Error("Enter a predev stack (e.g. predev2).");
    }
    return suffix;
  }

  function siteHost(site) {
    const trimmed = String(site || "").trim();
    if (!trimmed) throw new Error("Site subdomain is required.");
    return `${trimmed}.${domainSuffix()}`;
  }

  function siteOrigin(site) {
    return `https://${siteHost(site)}`;
  }

  function defaultJsCdnUrl() {
    if (env === "production") return JS_CDNS.production[0];
    if (env === "devcb") return JS_CDNS.devcb[0];
    // Site stack (predev2, predev51, …) ≠ JS host. PC always loads from js.predev.in.
    return "https://js.predev.in/v2/chargebee.js";
  }

  function jsCdnUrl() {
    const custom = String(customJsCdnUrl || "").trim();
    if (custom) return custom;
    return defaultJsCdnUrl();
  }

  /** Passed to Chargebee.init({ domain }) — null on production. */
  function initDomain(site) {
    if (env === "production") return null;
    return siteOrigin(site);
  }

  function apiBaseUrl(site) {
    return `${siteOrigin(site)}/api/v2`;
  }

  function selectableJsCdns() {
    return JS_CDNS[env] || JS_CDNS.production;
  }

  return {
    environment: env,
    predevStack,
    domainSuffix,
    siteHost,
    siteOrigin,
    defaultJsCdnUrl,
    jsCdnUrl,
    initDomain,
    apiBaseUrl,
    selectableJsCdns,
  };
}

/** Convenience wrappers used by older call sites. */
export function appUrlFor(environment, site, predevStack = "") {
  try {
    return createEndpoints({ environment, predevStack }).siteOrigin(site);
  } catch {
    return "";
  }
}

export function apiBaseUrlFor(environment, site, predevStack = "") {
  try {
    return createEndpoints({ environment, predevStack }).apiBaseUrl(site);
  } catch {
    return "";
  }
}

export function jsUrlFor(environment, override = "", predevStack = "") {
  return createEndpoints({
    environment,
    predevStack,
    customJsCdnUrl: override,
  }).jsCdnUrl();
}

export function formatMoney(amountMinor, currencyCode = "BRL") {
  const value = Number(amountMinor || 0) / 100;
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency: currencyCode,
    }).format(value);
  } catch {
    return `${currencyCode} ${value.toFixed(2)}`;
  }
}

/** @deprecated use ENVIRONMENTS — kept for GET /config consumers */
export const ENVIRONMENT_PRESETS = ENVIRONMENTS;
