# Pix via Payment Components — demo

Reference integration for **Payment Components + dLocal Pix (BRL)**, covering three checkout flows:

| Flow | You sell | Due today | What Chargebee ends up with |
|---|---|---|---|
| **Paid** | A plan with no trial | Plan price | Active subscription, paid invoice, Pix Automático payment source |
| **Trial** | A plan with a trial | R$0 | Subscription in trial, Pix Automático payment source; first charge after the trial |
| **One-time** | A one-time charge | Charge price | Paid one-time invoice; no subscription, nothing saved |

**Start here → [`docs/FLOWS.md`](docs/FLOWS.md)**: each flow step by step — the payment intent, the exact
Payment Components `context`, the API call that completes it, and what gets created.

---

## Run

```bash
cd pix-payment-components-demo

cp apps/client/env.js.example apps/client/env.js
cp apps/server/env.js.example apps/server/env.js
# fill site and keys (or enter them on the Setup page)

pnpm i
pnpm run dev
```

| | URL |
|--|-----|
| Checkout | http://localhost:8081/ |
| Setup | http://localhost:8081/setup.html |
| API | http://localhost:8082/health |
| Config | `GET/PUT/DELETE /config` |
| Webhook | `POST /webhooks/chargebee` |

1. **Setup** → Prod / Dev / Predev (stack if Predev) → site + **publishable** + **full-access** keys →
   pick the JS CDN → **Save**. Save also pushes site, environment and the full-access key to the demo
   server.
2. **Checkout** → choose **Subscription** or **One-time** → **Sync plans** / **Sync charges** → pick an
   item price. Amount, currency and frequency come from the catalog.
   - Subscription: a plan **with** a trial runs **Trial**, without one runs **Paid**. There is no manual
     toggle or trial-days field.
   - One-time: lists charge item prices.
3. **Start checkout** → fill the Pix form (CPF/CNPJ) → **Pay with Pix** / **Authorize Pix enrollment** →
   approve in the bank app / dLocal sandbox.

Reload after changing the JS CDN (`Chargebee.init` runs once per page). For Trial, use a CDN whose
Payment Components forward `allowPaylessPaymentMethodAddition` (`js1.chargebee.com` does) — see
[`docs/FLOWS.md`](docs/FLOWS.md#2-trial).

The demo server logs every Chargebee API call it makes (`[chargebee] POST …`) in its terminal; those
server-to-server calls never appear in the browser's Network tab.

---

## Environments

| Setup | Site host | JS CDN |
|----|---------|---------|
| **Prod** | `{site}.chargebee.com` | `js1.chargebee.com` / `js.chargebee.com` |
| **Dev** | `{site}.devcb.in` | `js.devcb.in` / `js1.devcb.in` |
| **Predev** | `{site}.{stack}.in` | `js.predev.in` (Payment Components assets come from there too) |

On non-prod, `Chargebee.init({ domain })` is set to the site origin.

---

## Layout

```
apps/client/                 static pages on :8081
  index.html                 Checkout
  setup.html                 Setup (environment, site, keys, CDN)
  scripts/checkout.js        catalog, order summary, Payment Components mount, completion polling
  scripts/setup.js           Setup page
  scripts/chargebee-loader.js loads chargebee.js from the chosen CDN, init once
  scripts/api.js             calls to the demo server
apps/server/                 Express API on :8082
  server.js                  routes + webhook handler
  checkout-service.js        create session + payment intent; completeCheckoutSession (shared, idempotent)
  variants/                  paid.js · trial.js · one_time.js — amounts and the completion call per flow
  catalog-service.js         plan / charge item prices for the dropdown
  chargebee.js               Chargebee REST helpers
  store.js                   file-backed sessions + processed webhook ids (.data/)
  runtime-config.js          env.js defaults + Setup overrides
shared/env-resolve.js        environment → site host, API base, JS CDN, init domain
docs/                        guides (below)
```

---

## Production checklist

- [ ] Full-access API key only on your server; the browser gets the publishable key. (The demo's Setup
      page sends the full-access key from the browser to the local demo server — local convenience only.)
- [ ] Payment intent created server-side for the amount due today.
- [ ] Completion from **both** `onSuccess` and the `payment_intent_updated` webhook, idempotent on
      `payment_intent_id`.
- [ ] Webhook events de-duplicated by `event.id`.
- [ ] One-time invoices sent with `retain_payment_source=false`.
- [ ] Real Time Payments dunning configured for Pix renewals.

## Docs

| | |
|---|---|
| [`docs/FLOWS.md`](docs/FLOWS.md) | The three flows, end to end — start here |
| [`docs/WEBHOOKS.md`](docs/WEBHOOKS.md) | Exposing the local API and registering webhooks |
| [`docs/PIX_FAQ.md`](docs/PIX_FAQ.md) | Short answers not covered by the flow guide |

---

## Author

Built and maintained by **Sushank Sakthivel Nagarajan** ([@cb-sushanksakthivel](https://github.com/cb-sushanksakthivel)).
