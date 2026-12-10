# Webhooks

`parseWebhook()` takes the raw request body and the headers.

```ts
const event = await momo.parseWebhook({ body: rawBody, headers });

if (event.transaction.status === 'successful') {
  // fulfil event.transaction.reference
}
```

The status in `event.transaction` is read from the provider API, not from the request. A
webhook alone is never proof of payment.

The same webhook can arrive more than once, so make sure an order is only fulfilled once.

## Getting the raw body

A body already parsed as JSON is refused, because signatures are computed on the exact bytes.

### Express

```ts
app.post('/webhooks/momo', express.raw({ type: '*/*' }), async (req, res) => {
  await momo.parseWebhook({ body: req.body, headers: req.headers });
  res.sendStatus(200);
});
```

### Fastify

```ts
app.register(async (webhooks) => {
  webhooks.removeAllContentTypeParsers();
  webhooks.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });
  webhooks.post('/webhooks/momo', async (request, reply) => {
    await momo.parseWebhook({ body: request.body as Buffer, headers: request.headers });
    return reply.code(200).send();
  });
});
```

### Next.js

```ts
export async function POST(request: Request) {
  await momo.parseWebhook({ body: await request.text(), headers: request.headers });
  return new Response(null, { status: 200 });
}
```

Complete projects, with error handling, are in
[`examples/`](https://github.com/carmelle-dev/paymomo/tree/main/examples).

`event.raw` can hold customer data and, with FedaPay, your account details. Do not log it.
