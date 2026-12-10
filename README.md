# paymomo

One TypeScript API to collect Mobile Money payments, whatever the provider.
Built for developers in West Africa, starting with Benin.

> **Work in progress.** paymomo is not published yet. FedaPay payments and webhooks are tested
> in the FedaPay sandbox, MTN only against a mocked API.

## Status

| Feature            | MTN MoMo | FedaPay |
| ------------------ | -------- | ------- |
| Authentication     | Done     | Done    |
| Collect a payment  | Done     | Done    |
| Transaction status | Done     | Done    |
| Webhooks           | Done     | Done    |

Already in place: `createClient()`, input validation, typed errors and an HTTP layer with timeouts.

## Usage (MTN MoMo)

```ts
import { createClient } from 'paymomo';
import { mtn } from 'paymomo/mtn';

const momo = createClient({
  provider: mtn({ subscriptionKey, apiUser, apiKey, env: 'sandbox' }),
});

const tx = await momo.collect({
  amount: 5000,
  currency: 'XOF',
  phone: '+2290197000000',
  reference: 'CMD-1042',
});
// tx.status === 'pending': the customer approves on their phone

const latest = await momo.getStatus(tx.id);
```

- **Sandbox currency:** the MTN sandbox only accepts EUR, so there XOF and XAF amounts are
  sent, and returned, as EUR.
- **Production:** also pass `targetEnvironment`, the value MTN gives you for your country.
- **Webhooks:** see below.
- **Retries:** calling `collect()` again with the same `reference` does not charge twice.

### Switching to FedaPay

Change the provider line, nothing else:

```ts
import { fedapay } from 'paymomo/fedapay';

const momo = createClient({
  provider: fedapay({ secretKey, env: 'sandbox' }),
});
```

- FedaPay needs the customer's operator: `collect()` takes `operator: 'mtn' | 'moov'`
  (`'mtn'` by default, ignored by `mtn()`). Moov customers need `operator: 'moov'`.
- Payments are made without leaving your site: paymomo asks FedaPay to start the mobile
  money payment directly. Supported so far: MTN and Moov in Benin, MTN in Côte d'Ivoire,
  Moov in Togo (XOF only).
- FedaPay webhooks are set in your FedaPay dashboard, not through `callbackUrl`. Subscribe to
  transaction events only, and pass the endpoint secret:
  `fedapay({ secretKey, webhookSecret, env })`.
- **Sandbox:** the payment is simulated. `0164000001` and `0166000001` succeed, other numbers
  fail. The operator modes are not verified in production yet.
- A `refunded` transaction is not supported yet (refunds come with v1.1).

### Webhooks

`parseWebhook()` needs the **raw** request body: parsed JSON is rejected. With Express:

```ts
app.all('/webhooks/momo', express.raw({ type: '*/*' }), async (req, res) => {
  const event = await momo.parseWebhook({ body: req.body, headers: req.headers });
  if (event.transaction.status === 'successful') {
    // fulfil the order event.transaction.reference
  }
  res.sendStatus(200);
});
```

- paymomo never trusts the body: it reads the status again from the provider API.
- FedaPay signs its webhooks: an invalid or older than 5 minutes signature throws
  `InvalidSignatureError`. MTN does not sign (`event.signatureVerified` is `false`).
- MTN sends a callback once, without retrying: also poll with `getStatus()` for pending payments.
- The callback domain must be the one declared as `callbackHost` when the API user was created.
- MTN may use POST or PUT, hence `app.all` above.
- `event.raw` is the provider payload: it can hold customer data and, with FedaPay, your
  account details. Do not log it.

### Sandbox credentials

With the subscription key of the MTN **Collection** product:

```ts
import { createSandboxCredentials } from 'paymomo/mtn';

const { apiUser, apiKey } = await createSandboxCredentials({
  subscriptionKey: process.env.MTN_SUBSCRIPTION_KEY!,
  callbackHost: 'example.com',
});
```

## Design rules

- Amounts are positive integers, never rounded.
- Phone numbers are converted to E.164. Benin 10-digit numbers (`01…`) are accepted.
- `collect()` always returns `pending`.
- No keys, tokens or full phone numbers in error messages.
- The library stores nothing and has no runtime dependencies.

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

## Contributing

Requires Node.js 22+. See [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
