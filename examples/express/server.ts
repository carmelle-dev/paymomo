import express from 'express';
import { httpStatus, momo, publicView } from './momo.ts';

const app = express();

app.post('/pay', express.json(), async (req, res) => {
  const { orderId, phone, operator } = req.body ?? {};
  try {
    const tx = await momo().collect({
      // In a real app, read the amount from the order on the server, never from the browser.
      amount: 100,
      currency: 'XOF',
      phone,
      operator,
      reference: orderId,
    });
    res.status(202).json(publicView(tx));
  } catch (error) {
    res.sendStatus(httpStatus(error));
  }
});

app.get('/status/:id', async (req, res) => {
  try {
    res.json(publicView(await momo().getStatus(req.params.id)));
  } catch (error) {
    res.sendStatus(httpStatus(error));
  }
});

// express.raw: the signature is computed on the exact bytes received.
// MTN may call with PUT, FedaPay calls with POST.
const webhook: express.RequestHandler = async (req, res) => {
  try {
    const event = await momo().parseWebhook({ body: req.body, headers: req.headers });
    if (event.transaction.status === 'successful') {
      // Fulfil the order here, only once: the same webhook can arrive twice.
      console.log('paid', event.transaction.reference);
    }
    res.sendStatus(200);
  } catch (error) {
    res.sendStatus(httpStatus(error));
  }
};
const raw = express.raw({ type: '*/*' });
app.route('/webhooks/momo').post(raw, webhook).put(raw, webhook);

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`http://localhost:${port}`));
