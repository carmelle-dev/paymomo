# Statuses

| `status`     | Meaning               | MTN MoMo                     | FedaPay                   |
| ------------ | --------------------- | ---------------------------- | ------------------------- |
| `pending`    | Waiting for approval  | `PENDING`                    | `pending`                 |
| `successful` | Paid                  | `SUCCESSFUL`                 | `approved`, `transferred` |
| `failed`     | Refused               | `FAILED`, other reasons      | `declined`                |
| `cancelled`  | Cancelled or rejected | `FAILED` `APPROVAL_REJECTED` | `canceled`                |
| `expired`    | Not approved in time  | `FAILED` `EXPIRED`           | `expired`                 |

FedaPay's `refunded` is not supported yet and throws.

## Failure reasons

`failureReason` is set when the status is `failed`, `cancelled` or `expired`.

| `failureReason`      | MTN MoMo                             |
| -------------------- | ------------------------------------ |
| `insufficient_funds` | `NOT_ENOUGH_FUNDS`                   |
| `payer_rejected`     | `APPROVAL_REJECTED`                  |
| `limit_reached`      | `PAYER_LIMIT_REACHED`                |
| `invalid_phone`      | `PAYEE_NOT_FOUND`, `PAYER_NOT_FOUND` |
| `timeout`            | `EXPIRED`                            |
| `provider_error`     | `INTERNAL_PROCESSING_ERROR`          |
| `unknown`            | anything else                        |

FedaPay documents no failure codes: `expired` gives `timeout`, other failures `unknown`.

The provider's own response is in `transaction.raw`.
