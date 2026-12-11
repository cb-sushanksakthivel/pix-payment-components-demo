# Pix FAQ

Short answers. Each flow is explained step by step in [FLOWS.md](FLOWS.md).

## Is completing from `onSuccess` enough, or do I need webhooks?

Use both. `onSuccess` gives the customer an immediate result; the `payment_intent_updated` webhook
completes the checkout if the tab was closed first. Both call the same idempotent function. Renewals,
dunning and a payer revoking the mandate in their bank happen with no browser at all, so webhooks are the
only signal for those. Setup: [WEBHOOKS.md](WEBHOOKS.md).

## How do I charge now and keep Pix for future payments?

Use the Paid flow (`paymentType: "recurring"`). It creates a Pix Automático enrollment with the payment.
A One-time payment (`paymentType: "one_time"`) has nothing reusable to keep, which is why its invoice is
created with `retain_payment_source=false`.

## Who sets the trial length?

The plan item price. The Trial flow sends no `trial_end`; Chargebee applies the plan's trial.

## What happens to the Pix enrollment when a subscription is cancelled?

Nothing — it stays active until the payment source is deleted or the payer revokes it in their bank app.
Delete the payment source if the mandate must end.

## How are failed renewals handled?

Configure Real Time Payments dunning for Pix on the Chargebee site, and listen to `payment_failed` /
`invoice_updated` webhooks.
