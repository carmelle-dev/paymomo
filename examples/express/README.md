# paymomo with Express

Requires Node.js 22.18+. From the repository root, build paymomo first:

```bash
pnpm install && pnpm build
cd examples/express
pnpm install
cp .env.example .env   # then add your sandbox keys
pnpm start
```

Ask for a payment (`0164000001` succeeds in the FedaPay sandbox):

```bash
curl -X POST http://localhost:3000/pay -H 'Content-Type: application/json' \
  -d '{"orderId":"ORDER-1","phone":"0164000001"}'
```

Then read its status with the returned `id`:

```bash
curl http://localhost:3000/status/ID
```

Webhooks arrive on `/webhooks/momo`. To receive them on your computer, expose it with a
tunnel (`ngrok http 3000`), then set that address in the FedaPay dashboard.
