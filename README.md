# paymomo

One TypeScript API to collect Mobile Money payments, whatever the provider.
Built for developers in West Africa, starting with Benin.

> **Work in progress.** paymomo is not published yet and cannot process payments so far.

## Status

| Feature            | MTN MoMo | FedaPay |
| ------------------ | -------- | ------- |
| Authentication     | Done     | Planned |
| Collect a payment  | Planned  | Planned |
| Transaction status | Planned  | Planned |
| Webhooks           | Planned  | Planned |

Already in place: `createClient()`, input validation, typed errors and an HTTP layer with timeouts.

## Planned API

This is the target for v1. **It does not work yet.** Switching providers changes one line.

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

## Available today: MTN sandbox credentials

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
