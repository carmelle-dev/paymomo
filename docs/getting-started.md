# Getting started

You need Node.js 22 or later.

paymomo is not on npm yet. Until it is, clone the repository and run
`pnpm install && pnpm build`. Once published:

```bash
npm install paymomo
```

## Create a client

```ts
import { createClient } from 'paymomo';
import { fedapay } from 'paymomo/fedapay';

const momo = createClient({
  provider: fedapay({ secretKey: process.env.FEDAPAY_SECRET_KEY!, env: 'sandbox' }),
});
```

`env` is required: `'sandbox'` or `'production'`.

## Ask for a payment

```ts
const tx = await momo.collect({
  amount: 100,
  currency: 'XOF',
  phone: '0164000001', // succeeds in the FedaPay sandbox
  reference: 'ORDER-1042', // one per payment
  description: 'Order #1042',
});
```

`tx.status` is `'pending'`: the customer still has to approve on their phone.

| Field         | Notes                                                                  |
| ------------- | ---------------------------------------------------------------------- |
| `amount`      | Positive integer. Decimals are refused, not rounded.                   |
| `currency`    | `XOF`, `XAF` or `EUR`, depending on the provider.                      |
| `phone`       | International format, or a 10-digit Benin number starting with 01.     |
| `reference`   | Your own id. Sending it again does not charge twice.                   |
| `description` | Optional.                                                              |
| `callbackUrl` | Optional. Used by MTN.                                                 |
| `operator`    | Optional, `'mtn'` (default), `'moov'` or `'celtiis'`. Used by FedaPay. |

## Read the status

```ts
const latest = await momo.getStatus(tx.id);
```

Keep `tx.id` and the provider name in your database: paymomo stores nothing.

Next: [webhooks](./webhooks).
