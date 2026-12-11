import { formatMoney } from "../../../shared/env-resolve.js";

/**
 * Enroll Pix now with a $0 payment_intent; first charge after the plan trial.
 * Mandate floor uses the post-trial renewal amount.
 *
 * trial_end is not overridden — the item price’s catalog trial applies.
 */
export default {
  id: "trial",
  label: "Trial",
  description: "Authorize Pix enrollment only; first charge after trial.",

  resolveAmounts({ amount, currencyCode }) {
    const renewal = Number(amount);
    return {
      paymentIntentAmount: 0,
      mandateFloorAmount: renewal,
      dueTodayLabel: `${formatMoney(0, currencyCode)} (trial)`,
      renewalAmount: renewal,
    };
  },

  completion: "subscription",

  buildSubscriptionParams(session) {
    return {
      "subscription_items[item_price_id][0]": session.itemPriceId,
      "subscription_items[quantity][0]": "1",
      "payment_intent[id]": session.paymentIntentId,
    };
  },
};
