import Fastify from 'fastify';
import { httpStatus, momo, publicView } from './momo.ts';

const app = Fastify();

app.post<{ Body: { orderId: string; phone: string; operator?: 'mtn' | 'moov' | 'celtiis' } }>(
  '/pay',
  async (request, reply) => {
    const { orderId, phone, operator } = request.body ?? {};
    try {
      const tx = await momo().collect({
        // In a real app, read the amount from the order on the server, never from the browser.
        amount: 100,
        currency: 'XOF',
        phone,
        ...(operator ? { operator } : {}),
        reference: orderId,
      });
      return reply.code(202).send(publicView(tx));
    } catch (error) {
      return reply.code(httpStatus(error)).send();
    }
  },
);

app.get<{ Params: { id: string } }>('/status/:id', async (request, reply) => {
  try {
    return publicView(await momo().getStatus(request.params.id));
  } catch (error) {
    return reply.code(httpStatus(error)).send();
  }
});

// A separate plugin, so that only this route receives the raw body.
app.register(async (webhooks) => {
  webhooks.removeAllContentTypeParsers();
  webhooks.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });

  webhooks.route({
    // MTN may call with PUT, FedaPay calls with POST.
    method: ['POST', 'PUT'],
    url: '/webhooks/momo',
    handler: async (request, reply) => {
      try {
        const event = await momo().parseWebhook({
          body: request.body as Buffer,
          headers: request.headers,
        });
        if (event.transaction.status === 'successful') {
          // Fulfil the order here, only once: the same webhook can arrive twice.
          console.log('paid', event.transaction.reference);
        }
        return reply.code(200).send();
      } catch (error) {
        return reply.code(httpStatus(error)).send();
      }
    },
  });
});

const port = Number(process.env.PORT ?? 3000);
await app.listen({ port });
console.log(`http://localhost:${port}`);
