# Pix checkout flows — paid, trial, one-time

How this demo takes a Pix payment through **Payment Components** and **dLocal**, and turns it into
Chargebee records. Use it as the implementation guide; the code paths are linked per step. All three flows have been
tested end to end through the browser path against a Chargebee test-mode site.

| Flow | Picked from | Due today | Pix Automático mandate | Completes with | Ends as |
|---|---|---|---|---|---|
| **Paid** | Plan item price **without** a trial | Plan price | Yes — created with the payment | `subscription_for_items` | Active subscription, paid invoice, Pix payment source |
| **Trial** | Plan item price **with** a trial | R$0 | Yes — enrollment only | `subscription_for_items` | Subscription `in_trial`, no invoice, Pix payment source |
| **One-time** | Charge item price | Charge price | No | `invoices/create_for_charge_items_and_charges` | Paid one-time invoice, no subscription, no payment source |

The page derives the flow; nobody picks "paid" or "trial" by hand:

- **Subscription** tab → plan item prices. A plan with `trial_period > 0` runs **Trial**, otherwise **Paid**.
- **One-time** tab → charge item prices → **One-time**.

---

## The shape every flow shares

```text
Browser (apps/client)            Demo server (apps/server)              Chargebee / dLocal
─────────────────────            ─────────────────────────              ──────────────────
Start checkout ───────────────▶  POST /checkout/sessions
                                   save session (keyed by PI id)
                                   POST /payment_intents ─────────────▶ payment_intent (inited)
               ◀────────────── { session, paymentIntent }
Mount Payment Components
  (paymentIntent + context)
Pay / Authorize ─ confirm ─────────────────────────────────────────────▶ dLocal Pix (QR / bank app)
                                                                        payment_intent → authorized
onSuccess ────────────────────▶  POST /checkout/sessions/:id/complete
                                   GET  /payment_intents/:id (must be authorized)
                                   POST /customers ───────────────────▶ customer
                                   POST <completion API> ─────────────▶ subscription / invoice
                                                                        payment_intent → consumed
               ◀────────────── session (completed)
                                 ▲
payment_intent_updated webhook ──┘  same complete function (backup when the browser never calls)
```

**The amount due today.** This demo sets the payment intent amount to the item price from the catalog,
which equals the first invoice because it sells one item, quantity 1, with no coupons or added tax. If
your checkout can add tax, coupons, add-ons or setup fees, get the amount from an estimate instead and
use its `amount_due`: `POST /estimates/create_subscription_for_items` for Paid and Trial (also use the
estimate's renewal amount for `mandateFloorAmount`), `POST /estimates/create_invoice_for_items` for
One-time. Otherwise the amount authorized over Pix won't match the invoice.

Rules that hold for all three:

1. **The full-access API key stays on the server.** The browser only needs the publishable key.
2. **Create the payment intent on the server**, for the amount due today, in `BRL`.
3. **Complete from the browser *and* the webhook.** Both call one function,
   `completeCheckoutSession` ([checkout-service.js](../apps/server/checkout-service.js)), which is
   idempotent on the session (keyed by `payment_intent_id`). Whichever arrives first creates the
   records; the other is a no-op.
4. **Check the payment intent is `authorized` before completing.** Completion re-reads it from
   Chargebee rather than trusting the browser.
5. **The customer's CPF/CNPJ is collected inside the Payment Component.** Your code never handles it.

Where each piece lives:

| Concern | File |
|---|---|
| Per-flow amounts and completion call | [`apps/server/variants/`](../apps/server/variants/) — `paid.js`, `trial.js`, `one_time.js` |
| Session create / complete (shared) | [`apps/server/checkout-service.js`](../apps/server/checkout-service.js) |
| HTTP routes + webhook | [`apps/server/server.js`](../apps/server/server.js) |
| Catalog (plans / charges) | [`apps/server/catalog-service.js`](../apps/server/catalog-service.js) |
| Payment Components mount + `context` | [`apps/client/scripts/checkout.js`](../apps/client/scripts/checkout.js) (`startCheckout`) |

---

## 1. Paid

Charge the plan price now **and** set up Pix Automático so renewals are collected without a new QR.

**Catalog:** an active BRL plan item price with no trial (e.g. `BRL-No_trial-BRL-Monthly`).

**Server — create the payment intent** ([`variants/paid.js`](../apps/server/variants/paid.js)):

```http
POST /api/v2/payment_intents
amount=10000            # plan price, minor units (R$100.00)
currency_code=BRL
```

**Browser — mount Payment Components:**

```js
components.create("payment", {
  paymentIntent,
  paymentMethods: { allowed: ["pix"], sortOrder: ["pix"] },
  context: {
    customer: { firstName, lastName, email },
    billingAddress: { countryCode: "BR" },
    cart: { lineItems: [{ id: itemPriceId, type: "plan", name: planName }] },
    additionalData: {
      paymentType: "recurring",
      subscription: {
        frequencyUnit: "month",       // from the item price
        frequencyPeriod: 1,
        mandateFloorAmount: 10000,    // renewal amount the bank mandate must allow
      },
    },
  },
}, { onSuccess, onError, onPaymentMethodChange });
```

- `paymentType: "recurring"` + `subscription` is what makes dLocal create the Pix Automático
  enrollment alongside the payment.
- The plan line's `name` fills the statement descriptor's `{{plan.name}}`, which dLocal shows as the
  enrollment description in the payer's bank app.

**Server — complete** (`buildSubscriptionParams`):

```http
POST /api/v2/customers/{customer_id}/subscription_for_items
subscription_items[item_price_id][0]=BRL-No_trial-BRL-Monthly
subscription_items[quantity][0]=1
payment_intent[id]={payment_intent_id}
```

**Result:** subscription `active`, first invoice `paid`, a Pix payment source (type `pix`, gateway
`dlocal`, `reference_id` = the dLocal enrollment id `E-…`) set as the customer's primary.

> The payment source is created as `pending_verification` and moves to `valid` when dLocal notifies
> Chargebee that the enrollment is active. Renewals need it to be `valid`.

---

## 2. Trial

Enroll Pix Automático now, charge nothing today; the first charge happens when the plan's trial
ends.

**Catalog:** an active BRL plan item price **with** a trial (e.g. `BRL_Trial-BRL-Daily`, 3-day trial).
The trial length comes from the item price; the demo does not send `trial_end`.

**Server — create the payment intent** ([`variants/trial.js`](../apps/server/variants/trial.js)):

```http
POST /api/v2/payment_intents
amount=0
currency_code=BRL
```

**Browser — mount Payment Components:** same as Paid, with two differences:

```js
additionalData: {
  paymentType: "recurring",
  allowPaylessPaymentMethodAddition: true,   // required for a R$0 intent
  subscription: {
    frequencyUnit: "day",
    frequencyPeriod: 1,
    mandateFloorAmount: 10000,               // the post-trial charge, not 0
  },
},
```

- Without `allowPaylessPaymentMethodAddition`, confirm fails with *Amount too low*. The Payment
  Components build you load must forward the flag (`js1.chargebee.com` does); pick the CDN on the Setup
  page.
- `mandateFloorAmount` is the amount renewals will charge, so the bank mandate allows it.

**What happens on Chargebee's side:** for a R$0 dLocal Pix intent, Chargebee holds the payment
attempt in `pending_authorization` until the payer approves the enrollment and dLocal's enrollment
webhook arrives; only then does the intent become `authorized`.

**Server — complete:** identical call to Paid (`subscription_for_items` + `payment_intent[id]`).

**Result:** subscription `in_trial` (`trial_end` = now + plan trial), **no invoice**, a Pix payment
source with status `valid` set as primary.

---

## 3. One-time

Take a single Pix payment for a one-time charge. No subscription, no mandate.

**Catalog:** an active BRL **charge** item price (e.g. `Onetime-BRL`, R$10).

**Server — create the payment intent** ([`variants/one_time.js`](../apps/server/variants/one_time.js)):

```http
POST /api/v2/payment_intents
amount=1000             # charge price
currency_code=BRL
```

**Browser — mount Payment Components:**

```js
context: {
  customer: { firstName, lastName, email },
  billingAddress: { countryCode: "BR" },
  cart: { lineItems: [{ id: "Onetime-BRL", type: "charge", name: "Onetime BRL" }] },
  additionalData: { paymentType: "one_time" },   // no subscription block, no enrollment
},
```

**Server — complete** (`buildInvoiceParams`):

```http
POST /api/v2/invoices/create_for_charge_items_and_charges
customer_id={customer_id}
item_prices[item_price_id][0]=Onetime-BRL
item_prices[quantity][0]=1
payment_intent[id]={payment_intent_id}
retain_payment_source=false
```

- **`retain_payment_source=false` is required today.** A one-time Pix payment leaves nothing reusable
  to save, but this endpoint defaults to retaining the payment source, and with the default Chargebee
  returns `500 internal_error` after the payer has already paid (the intent stays `authorized`,
  unconsumed). `retain_payment_source` remains the merchant's choice; for Pix, "pay now and keep it for
  later" means the **Paid** flow (`paymentType: "recurring"`).

**Result:** invoice `paid`, `recurring: false`, one `charge_item_price` line; no subscription; no
payment source on the customer.

---

## Webhooks

Register `POST https://<public-host>/webhooks/chargebee` on the site (setup in
[WEBHOOKS.md](WEBHOOKS.md)). The handler in [`server.js`](../apps/server/server.js):

| Event | Action |
|---|---|
| `payment_intent_updated` with `status: authorized` | Runs the same `completeCheckoutSession` — backup for a closed tab |
| `payment_failed` | Logged (renewal declines / dunning) |
| `subscription_created` / `_activated` / `_started` | Logged — provision access here |
| `invoice_generated` / `invoice_updated` | Logged |
| `subscription_cancelled` | Logged — cancelling a subscription does **not** revoke the Pix enrollment; delete the payment source if the mandate must end |

Events are de-duplicated by `event.id`. Locally, the webhook needs a public URL (tunnel) to reach the
demo server. Renewals after a Paid or Trial checkout are collected by
Chargebee through the enrollment with no browser involved, so webhooks are the only signal for them.

---

## Browser-side details worth copying

- **One confirm only.** The demo's own **Pay with Pix** button calls `validate()` then `confirm()` and
  is disabled while running ([checkout.js](../apps/client/scripts/checkout.js)); `onSuccess` is guarded
  by `checkoutFinishing` so a second callback does not complete twice.
- **After `onSuccess`, poll your own backend, not Chargebee.** The page calls `complete`, then polls
  `GET /checkout/sessions/:id` until `completed` or `failed`, so it shows the right result whether the
  browser or the webhook finished the checkout.
- **`Chargebee.init` runs once per page.** Changing the JS CDN on Setup needs a reload.
- **Non-production sites** need `Chargebee.init({ domain: "https://{site}.devcb.in" })` (or the predev
  host); production needs no `domain`. [`shared/env-resolve.js`](../shared/env-resolve.js) builds these.
