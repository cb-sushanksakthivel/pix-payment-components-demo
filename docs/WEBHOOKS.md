# Webhook setup (required for shareable / production Pix)

Pix via dLocal settles asynchronously. This demo completes checkout from **both**:

1. Browser `onSuccess` → `POST /checkout/sessions/:id/complete`
2. Chargebee webhook `payment_intent_updated` (status `authorized`) → same complete function

Both paths are **idempotent**. Whichever wins first creates the subscription; the other no-ops.

## 1. Expose your local API

```bash
# example with cloudflared
cloudflared tunnel --url http://localhost:8082

# or ngrok
ngrok http 8082
```

Copy the HTTPS URL, e.g. `https://abc123.ngrok-free.app`.

## 2. Register the webhook in Chargebee

Settings → Configure Chargebee → Webhooks → Add webhook

| Field | Value |
|--------|--------|
| URL | `https://<public-host>/webhooks/chargebee` |
| API version | Latest |
| Basic auth | Optional — set `webhookUser` / `webhookPassword` in `apps/server/env.js` |

### Events to enable

Minimum for this demo:

- `payment_intent_updated` — creates the subscription when PI is `authorized`
- `payment_failed` — decline / RTP dunning visibility
- `subscription_created` / `subscription_activated`
- `invoice_updated` / `invoice_generated`
- `subscription_cancelled` — logged; enrollment is not auto-revoked

## 3. Verify

1. Start `pnpm run dev`
2. Start tunnel → register webhook
3. Run a Paid, Trial or One-time checkout with Pix
4. Server terminal should show:

```text
[webhook] payment_intent_updated ev_...
[webhook] payment_intent pi_... authorized
[session:complete] ok chs_... paid sub= ... inv= ... via webhook
```

If the browser finished first you will see `via browser` and the webhook will log already completed.

## 4. What to copy into your app

| Pattern | Why |
|---------|-----|
| Checkout session keyed by `payment_intent_id` | Webhook can find cart/customer without the browser |
| Single `completeCheckoutSession()` | No double subscriptions |
| Dedupe webhook `event.id` | Chargebee retries |
| Return 2xx quickly; 5xx only on real failures | Controls retries |
| Trial: PI amount `0` + `allowPaylessPaymentMethodAddition`; the plan's own trial applies | Enroll Pix Automático without charging today |
| One-time: invoice with `payment_intent[id]` + `retain_payment_source=false` | Single Pix payment, nothing saved |

Do not create the subscription only from the browser in production.
