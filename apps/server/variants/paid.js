import { formatMoney } from "../../../shared/env-resolve.js";

/** Charge today + enroll Pix Automático for renewals. */
export default {
  id: "paid",
  label: "Paid",
  description: "Charge the plan amount now and enroll Pix Automático.",

  resolveAmounts({ amount, currencyCode }) {
    const paidAmount = Number(amount);
    return {
      paymentIntentAmount: paidAmount,
      mandateFloorAmount: paidAmount,
      dueTodayLabel: formatMoney(paidAmount, currencyCode),
      renewalAmount: paidAmount,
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
