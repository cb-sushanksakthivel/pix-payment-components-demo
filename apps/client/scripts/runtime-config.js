/**
 * Client-side settings (browser) — environment, site, keys, plan fields.
 */

const STORAGE_KEY = "pc-pix-demo.client-config";

export const CLIENT_DEFAULTS = {
  environment: "production",
  predevStack: "",
  jsCdnUrl: "",
  site: "",
  publishableKey: "",
  apiKey: "",
  apiBaseUrl: "http://localhost:8082",
  mode: "paid",
};

export function loadClientConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...CLIENT_DEFAULTS };
    return { ...CLIENT_DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...CLIENT_DEFAULTS };
  }
}

export function saveClientConfig(config) {
  const next = { ...CLIENT_DEFAULTS, ...config };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearClientConfig() {
  localStorage.removeItem(STORAGE_KEY);
  return { ...CLIENT_DEFAULTS };
}
