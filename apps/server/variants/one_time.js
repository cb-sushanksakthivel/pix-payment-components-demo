import { formatMoney } from "../../../shared/env-resolve.js";

/**
 * One-time Pix payment for a charge item price: no subscription, no Pix Automático enrollment.
 * The authorized payment_intent pays an invoice created with
 * POST /invoices/create_for_charge_items_and_charges.
 */
export default {
  id: "one_time",
  label: "One-time",
  description: "Charge a one-time item price with a single Pix payment (no enrollment).",
  completion: "invoice",

  resolveAmounts({ amount, currencyCode }) {
    const total = Number(amount);
    return {
      paymentIntentAmount: total,
      mandateFloorAmount: null,
      dueTodayLabel: formatMoney(total, currencyCode),
      renewalAmount: null,
    };
  },

  buildInvoiceParams(session, customerId) {
    return {
      customer_id: customerId,
      "item_prices[item_price_id][0]": session.itemPriceId,
      "item_prices[quantity][0]": "1",
      "payment_intent[id]": session.paymentIntentId,
      // A one-time Pix payment has no reusable payment method (no enrollment) to keep. Left at its
      // default (true), the invoice create fails with 500 internal_error on dLocal Pix.
      retain_payment_source: "false",
    };
  },
};
