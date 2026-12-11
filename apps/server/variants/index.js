/**
 * Checkout variants registry.
 *
 * Add a new file + register it here when you need another shape
 * (e.g. setup fee, multi-item, $0 forever). The rest of the server
 * only talks to getVariant() / listVariants().
 */

import paid from "./paid.js";
import trial from "./trial.js";
import oneTime from "./one_time.js";

const registry = new Map([
  [paid.id, paid],
  [trial.id, trial],
  [oneTime.id, oneTime],
]);

export function listVariants() {
  return [...registry.values()].map((variant) => ({
    id: variant.id,
    label: variant.label,
    description: variant.description,
  }));
}

export function getVariant(id) {
  const key = String(id || "").trim();
  const variant = registry.get(key);
  if (!variant) {
    const err = new Error(
      `Unknown checkout variant "${id}". Known: ${[...registry.keys()].join(", ")}`,
    );
    err.status = 400;
    throw err;
  }
  return variant;
}
