# paymomo

[![npm](https://img.shields.io/npm/v/paymomo)](https://www.npmjs.com/package/paymomo)
[![CI](https://github.com/carmelle-dev/paymomo/actions/workflows/ci.yml/badge.svg)](https://github.com/carmelle-dev/paymomo/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-brightgreen)

**One TypeScript API to collect Mobile Money payments, whatever the provider.**
Built for developers in West Africa, starting with Benin.

English · [Français](README.fr.md) · [Documentation](https://carmelle-dev.github.io/paymomo/)

- **Switch providers** by changing the provider line, not your code.
- **Same statuses and errors** with MTN MoMo and FedaPay.
- **Safe by default:** no double charge on retries, webhooks always re-checked.
- **No runtime dependencies.** Typed, ESM and CommonJS.

> **Early release (0.x).** The API may still change. FedaPay payments and webhooks are tested
> in the FedaPay sandbox, MTN only against a mocked API. Try a small real payment before going
> live.

## Providers

|                    | MTN MoMo (direct)         | FedaPay                                                         |
| ------------------ | ------------------------- | --------------------------------------------------------------- |
| Import             | `paymomo/mtn`             | `paymomo/fedapay`                                               |
| Collect and status | ✅                        | ✅                                                              |
| Webhooks           | ✅ unsigned               | ✅ signed                                                       |
| Operators          | MTN                       | MTN, Moov and Celtiis (Benin), MTN (Côte d'Ivoire), Moov (Togo) |
| Currencies         | XOF, XAF (EUR in sandbox) | XOF                                                             |
| Tested             | Mocked API                | Sandbox                                                         |

Payouts, refunds and more providers (Orange Money, Wave) are planned after v1.0.

## Installation

Requires Node.js 22+.

```bash
npm install paymomo
```

## Quick start

```ts
import { createClient } from 'paymomo';
import { fedapay } from 'paymomo/fedapay';

const momo = createClient({
  provider: fedapay({ secretKey: process.env.FEDAPAY_SECRET_KEY!, env: 'sandbox' }),
});

// 1. Ask for the payment
const tx = await momo.collect({
  amount: 100,
  currency: 'XOF',
  phone: '0164000001', // FedaPay sandbox number that succeeds
  reference: `ORDER-${Date.now()}`, // unique per payment: use your order number
});
console.log(tx.status); // 'pending': the customer approves on their phone

// 2. Follow it, by polling or with a webhook
const latest = await momo.getStatus(tx.id);
console.log(latest.status);
```

To use MTN directly, change the provider:

```ts
import { mtn } from 'paymomo/mtn';

const momo = createClient({
  provider: mtn({ subscriptionKey, apiUser, apiKey, env: 'sandbox' }),
});
```

## Transactions

| `status`     | Meaning                      |
| ------------ | ---------------------------- |
| `pending`    | Waiting for the customer     |
| `successful` | Paid                         |
| `failed`     | Refused, see `failureReason` |
| `cancelled`  | Cancelled or rejected        |
| `expired`    | Not approved in time         |

`failureReason` is one of `insufficient_funds`, `payer_rejected`, `limit_reached`,
`invalid_phone`, `timeout`, `provider_error` or `unknown`. FedaPay documents no failure codes,
so its failures are mostly `unknown`.

A transaction also has `id`, `reference`, `provider`, `amount`, `currency`, `phone`,
`createdAt`, `providerTransactionId` (when the provider gives one) and `raw`.

- `collect()` always returns `pending`.
- Calling `collect()` again with the same `reference` does not charge twice.
- Amounts are positive integers, never rounded.
- Phone numbers are converted to E.164. Benin 10-digit numbers (`01…`) are accepted.
- paymomo stores nothing: keep `tx.id` and the provider name in your database.

## Webhooks

`parseWebhook()` needs the **raw** request body: parsed JSON is rejected. With Express:

```ts
app.all('/webhooks/momo', express.raw({ type: '*/*' }), async (req, res) => {
  const event = await momo.parseWebhook({ body: req.body, headers: req.headers });
  if (event.transaction.status === 'successful') {
    // fulfil the order event.transaction.reference (only once)
  }
  res.sendStatus(200);
});
```

paymomo never trusts the body: it reads the status again from the provider API. A webhook may
be delivered more than once, so make your handler idempotent.

`event.raw` is the provider payload: it can hold customer data and, with FedaPay, your account
details. Do not log it.

## Provider guides

### FedaPay

- Pass `operator: 'mtn' | 'moov' | 'celtiis'` to `collect()`. It defaults to `'mtn'`: Moov
  customers need `'moov'`, Celtiis customers `'celtiis'`.
- The payment starts directly on the phone, without a checkout page.
- Webhooks are set in the FedaPay dashboard, not through `callbackUrl`. Subscribe to
  transaction events only, and pass the endpoint secret:
  `fedapay({ secretKey, webhookSecret, env })`. Signatures older than 5 minutes are refused.
- In the sandbox the payment is simulated: `0164000001` and `0166000001` succeed, other numbers
  fail. The operator modes are not verified in production yet.
- A `refunded` transaction is not supported yet.

### MTN MoMo

- Create sandbox credentials with the subscription key of the **Collection** product:

  ```ts
  import { createSandboxCredentials } from 'paymomo/mtn';

  const { apiUser, apiKey } = await createSandboxCredentials({
    subscriptionKey: process.env.MTN_SUBSCRIPTION_KEY!,
    callbackHost: 'example.com',
  });
  ```

- The MTN sandbox only accepts EUR: XOF and XAF amounts are sent, and returned, as EUR.
- In production, also pass `targetEnvironment`, the value MTN gives you for your country.
  MTN hosts vary: `baseUrl` overrides the default one.
- Transaction ids are derived from your `reference` and `apiUser`. Before changing `apiUser`, set
  `referenceNamespace` to the old value, or old references could be charged again.
- Pass `callbackUrl` to `collect()`. Its domain must be the `callbackHost` of your API user.
- MTN does not sign callbacks (`event.signatureVerified` is `false`) and may use POST or PUT.
- MTN sends a callback once, without retrying: also poll pending payments with `getStatus()`.

## Examples

Runnable projects with a payment route, a status route and a webhook route:
[Express](examples/express), [Fastify](examples/fastify) and [Next.js](examples/nextjs).

## Errors

Every error extends `PaymomoError` and has a stable `code`.

| Error                      | `code`                  |
| -------------------------- | ----------------------- |
| `InvalidAmountError`       | `invalid_amount`        |
| `InvalidPhoneError`        | `invalid_phone`         |
| `InvalidRequestError`      | `invalid_request`       |
| `AuthenticationError`      | `authentication_failed` |
| `InvalidSignatureError`    | `invalid_signature`     |
| `ProviderUnavailableError` | `provider_unavailable`  |
| `TransactionNotFoundError` | `transaction_not_found` |

Error messages never contain keys, tokens or full phone numbers. paymomo never retries a
request by itself.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
