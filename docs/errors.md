# Errors

All errors extend `PaymomoError` and have a stable `code`.

| Error                      | `code`                  | When                                                    |
| -------------------------- | ----------------------- | ------------------------------------------------------- |
| `InvalidAmountError`       | `invalid_amount`        | Wrong amount, or currency not supported                 |
| `InvalidPhoneError`        | `invalid_phone`         | The number cannot be read                               |
| `InvalidRequestError`      | `invalid_request`       | Missing setting or field, or refused by the provider    |
| `AuthenticationError`      | `authentication_failed` | Wrong keys                                              |
| `InvalidSignatureError`    | `invalid_signature`     | Bad webhook signature, or body not raw                  |
| `ProviderUnavailableError` | `provider_unavailable`  | Network error, timeout, 429, 5xx or unexpected response |
| `TransactionNotFoundError` | `transaction_not_found` | Unknown id                                              |

```ts
import { PaymomoError } from 'paymomo';

try {
  await momo.collect(input);
} catch (error) {
  if (error instanceof PaymomoError) console.error(error.code, error.message);
  else throw error;
}
```

Messages never contain keys, tokens or full phone numbers.

paymomo does not retry on its own. After a `ProviderUnavailableError` on `collect()`, the
request may still have reached the provider: call it again with the **same** `reference`.
