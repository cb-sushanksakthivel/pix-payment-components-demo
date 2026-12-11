/**
 * Plan / site settings for this server process.
 *
 * Defaults from env.js. PUT /config overlays into .data/runtime-config.json.
 * Environment: production | devcb | predev (+ predevStack).
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { env } from "./env.js";
import {
  ENVIRONMENTS,
  normalizeEnvironment,
  normalizePredevDomain,
} from "../../shared/env-resolve.js";
import { listVariants } from "./variants/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, ".data");
const CONFIG_FILE = path.join(DATA_DIR, "runtime-config.json");

const PLAN_KEYS = [
  "environment",
  "predevStack",
  "site",
  "apiKey",
  "itemPriceId",
  "amount",
  "currencyCode",
  "trialDays",
  "frequencyUnit",
  "frequencyPeriod",
];

function looksLikePlaceholderKey(value) {
  return !value || String(value).includes("your-");
}

/** Prefer Setup-pushed key; fall back to apps/server/env.js. */
export function resolveApiKey() {
  const overrides = readOverrides();
  const fromSetup = String(overrides.apiKey || "").trim();
  if (!looksLikePlaceholderKey(fromSetup)) return fromSetup;
  const fromEnv = String(env.apiKey || "").trim();
  if (!looksLikePlaceholderKey(fromEnv)) return fromEnv;
  return "";
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readOverrides() {
  ensureDir();
  if (!fs.existsSync(CONFIG_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeOverrides(data) {
  ensureDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2));
}

function defaultsFromEnv() {
  return {
    environment: normalizeEnvironment(env.environment || "production"),
    predevStack: env.predevStack || "",
    site: env.site,
    itemPriceId: env.itemPriceId,
    amount: Number(env.amount),
    currencyCode: env.currencyCode || "BRL",
    trialDays: Number(env.trialDays ?? 14),
    frequencyUnit: env.frequencyUnit || "month",
    frequencyPeriod: Number(env.frequencyPeriod ?? 1),
    webhookBasicAuth: Boolean(env.webhookUser && env.webhookPassword),
  };
}

export function getRuntimeConfig() {
  const merged = { ...defaultsFromEnv(), ...readOverrides() };
  merged.environment = normalizeEnvironment(merged.environment);
  if (merged.environment === "predev" && merged.predevStack) {
    const normalized = normalizePredevDomain(merged.predevStack);
    if (normalized) {
      // Keep user-facing stack as predev2 (without .in) when possible
      merged.predevStack = normalized.replace(/\.in$/, "");
    }
  }
  return merged;
}

export function getPublicConfig() {
  const config = getRuntimeConfig();
  const { apiKey: _secret, ...safe } = config;
  return {
    ...safe,
    variants: listVariants(),
    environments: ENVIRONMENTS,
    hasApiKey: Boolean(resolveApiKey()),
  };
}

export function updateRuntimeConfig(patch = {}) {
  const current = readOverrides();
  const next = { ...current };
  for (const key of PLAN_KEYS) {
    if (patch[key] === undefined || patch[key] === null || patch[key] === "") {
      if (key === "predevStack" && patch[key] === "") next[key] = "";
      continue;
    }
    if (key === "amount" || key === "trialDays" || key === "frequencyPeriod") {
      next[key] = Number(patch[key]);
    } else if (key === "environment") {
      next[key] = normalizeEnvironment(patch[key]);
    } else {
      next[key] = String(patch[key]).trim();
    }
  }
  writeOverrides(next);
  return getPublicConfig();
}

export function clearRuntimeConfig() {
  if (fs.existsSync(CONFIG_FILE)) fs.unlinkSync(CONFIG_FILE);
  return getPublicConfig();
}
