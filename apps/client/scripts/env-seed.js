/** Optional defaults from apps/client/env.js (gitignored). */
export async function seedFromEnvFile() {
  try {
    const mod = await import("../env.js");
    const env = mod.env || {};
    return {
      environment: env.environment || "production",
      predevStack: env.predevStack || "",
      site: env.site || "",
      publishableKey: env.publishableKey || "",
      apiKey: env.apiKey || "",
      jsCdnUrl: env.jsCdnUrl || env.jsUrl || "",
      apiBaseUrl: env.apiBaseUrl || "http://localhost:8082",
    };
  } catch {
    return {};
  }
}
