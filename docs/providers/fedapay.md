# FedaPay

```ts
import { fedapay } from 'paymomo/fedapay';

const provider = fedapay({
  secretKey: process.env.FEDAPAY_SECRET_KEY!, // sk_sandbox_… or sk_live_…
  webhookSecret: process.env.FEDAPAY_WEBHOOK_SECRET!, // wh_…, for webhooks only
  env: 'sandbox',
});
```

The payment request goes straight to the customer's phone, without a checkout page.

## Coverage

XOF only.

| Country       | `operator: 'mtn'` | `operator: 'moov'` | `operator: 'celtiis'` |
| ------------- | ----------------- | ------------------ | --------------------- |
| Benin         | yes               | yes                | yes                   |
| Côte d'Ivoire | yes               | no                 | no                    |
| Togo          | no                | yes                | no                    |

`operator` defaults to `'mtn'`, so pass `'moov'` for Moov customers and `'celtiis'` for Celtiis
customers.

## Retries

Calling `collect()` again with the same `reference` reuses the transaction. If a payment request
was already accepted, no new one is sent. Two simultaneous calls from different servers are not
covered: disable the pay button and avoid parallel retries.

## Webhooks

Add an endpoint in the FedaPay dashboard, subscribe to the `transaction.*` events only and
copy its secret into `webhookSecret`. Signatures older than 5 minutes are refused.

## Sandbox

Payments are simulated: `0164000001` and `0166000001` succeed, other numbers fail.

The live operator modes have not been tested yet. Try a small real payment before going live.
