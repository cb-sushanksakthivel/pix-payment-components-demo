export function createApi(apiBaseUrl) {
  const base = apiBaseUrl.replace(/\/$/, "");

  async function request(path, options = {}) {
    const response = await fetch(`${base}${path}`, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(body.error || `Request failed (${response.status})`);
      err.status = response.status;
      err.body = body;
      throw err;
    }
    return body;
  }

  return {
    getConfig: () => request("/config"),
    putConfig: (patch) =>
      request("/config", { method: "PUT", body: JSON.stringify(patch) }),
    clearConfig: () => request("/config", { method: "DELETE" }),
    listItemPrices: ({ currency = "", type = "plan" } = {}) => {
      const params = new URLSearchParams({ type });
      if (currency && String(currency).trim()) params.set("currency", String(currency).trim());
      return request(`/catalog/item-prices?${params.toString()}`);
    },
    createSession: (payload) =>
      request("/checkout/sessions", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    completeSession: (sessionId) =>
      request(`/checkout/sessions/${encodeURIComponent(sessionId)}/complete`, {
        method: "POST",
        body: "{}",
      }),
    fetchSession: (sessionId) =>
      request(`/checkout/sessions/${encodeURIComponent(sessionId)}`),
  };
}
