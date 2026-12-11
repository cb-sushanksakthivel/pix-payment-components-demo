/**
 * Fetch active item prices (PC 2.0) for the checkout dropdown:
 * plans for subscription checkout, charges for one-time checkout.
 * Paginates up to maxPages × 100.
 */

import { chargebeeGet } from "./chargebee.js";

function mapItemPrice(resource) {
  return {
    id: String(resource.id || ""),
    name: String(resource.name || resource.id || ""),
    currencyCode: String(resource.currency_code || ""),
    amount: Number(resource.price ?? 0),
    period: resource.period != null ? Number(resource.period) : null,
    periodUnit: resource.period_unit || null,
    trialPeriod: resource.trial_period != null ? Number(resource.trial_period) : null,
    trialPeriodUnit: resource.trial_period_unit || null,
    status: String(resource.status || "active"),
    itemType: String(resource.item_type || "plan"),
  };
}

const ITEM_TYPES = new Set(["plan", "charge"]);

/** Short dropdown label: name, price and cadence. The id is shown separately under the select. */
function labelFor(sku) {
  const name = String(sku.name || sku.id).replace(/\s+/g, " ").trim();
  const price = `${sku.currencyCode} ${(Number(sku.amount || 0) / 100).toFixed(2)}`;
  const cadence =
    sku.period && sku.periodUnit
      ? ` / ${sku.period === 1 ? "" : sku.period + " "}${sku.periodUnit}`
      : "";
  const trial = sku.trialPeriod
    ? ` · ${sku.trialPeriod}-${sku.trialPeriodUnit || "day"} trial`
    : "";
  return `${name} — ${price}${cadence}${trial}`;
}

/**
 * @param {{ currencyCode?: string, itemType?: "plan" | "charge", maxPages?: number }} [opts]
 */
export async function listItemPrices(opts = {}) {
  const itemType = ITEM_TYPES.has(opts.itemType) ? opts.itemType : "plan";
  const maxPages = Number(opts.maxPages ?? 5);
  const currencyFilter = opts.currencyCode
    ? String(opts.currencyCode).trim().toUpperCase()
    : "";

  const items = [];
  let offset = null;

  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({
      limit: "100",
      "status[is]": "active",
      "item_type[is]": itemType,
    });
    if (offset) params.set("offset", offset);

    const body = await chargebeeGet(`/item_prices?${params.toString()}`);
    const list = Array.isArray(body.list) ? body.list : [];

    for (const row of list) {
      const resource = row?.item_price;
      if (!resource || !resource.id) continue;
      const sku = mapItemPrice(resource);
      if (currencyFilter && sku.currencyCode.toUpperCase() !== currencyFilter) {
        continue;
      }
      items.push({ ...sku, label: labelFor(sku) });
    }

    const next = body.next_offset;
    if (typeof next === "string" && next) offset = next;
    else break;
  }

  items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return items;
}

export function listPlanItemPrices(opts = {}) {
  return listItemPrices({ ...opts, itemType: "plan" });
}
