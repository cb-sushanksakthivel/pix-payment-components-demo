import { getRuntimeConfig, resolveApiKey } from "./runtime-config.js";
import { createEndpoints } from "../../shared/env-resolve.js";

export function chargebeeBase() {
  const config = getRuntimeConfig();
  const endpoints = createEndpoints({
    environment: config.environment,
    predevStack: config.predevStack,
  });
  return endpoints.apiBaseUrl(config.site);
}

export function authHeader() {
  const apiKey = resolveApiKey();
  if (!apiKey) {
    const err = new Error(
      "Missing full-access API key. Save it on Setup (or apps/server/env.js).",
    );
    err.status = 500;
    throw err;
  }
  return {
    Authorization: "Basic " + Buffer.from(`${apiKey}:`).toString("base64"),
  };
}

export async function chargebeeForm(apiPath, params) {
  // Server-to-server calls never show in the browser's Network tab; log them here instead.
  // The API key travels in the Authorization header, so params are safe to print.
  console.log("[chargebee] POST", apiPath, params);
  const response = await fetch(`${chargebeeBase()}${apiPath}`, {
    method: "POST",
    headers: {
      ...authHeader(),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
  });

  const body = await response.json();
  if (!response.ok) {
    const err = new Error(body?.message || `Chargebee API ${response.status}`);
    err.status = response.status;
    err.body = body;
    throw err;
  }
  return body;
}

export async function chargebeeGet(apiPath) {
  const response = await fetch(`${chargebeeBase()}${apiPath}`, {
    method: "GET",
    headers: { ...authHeader() },
  });
  const body = await response.json();
  if (!response.ok) {
    const err = new Error(body?.message || `Chargebee API ${response.status}`);
    err.status = response.status;
    err.body = body;
    throw err;
  }
  return body;
}
