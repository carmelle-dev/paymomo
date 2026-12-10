import { httpStatus, momo } from '../../../../lib/momo';

async function webhook(request: Request) {
  try {
    const event = await momo().parseWebhook({
      // text(), not json(): the signature is computed on the raw body.
      body: await request.text(),
      headers: request.headers,
    });
    if (event.transaction.status === 'successful') {
      // Fulfil the order here, only once: the same webhook can arrive twice.
      console.log('paid', event.transaction.reference);
    }
    return new Response(null, { status: 200 });
  } catch (error) {
    return new Response(null, { status: httpStatus(error) });
  }
}

// MTN may call with PUT, FedaPay calls with POST.
export { webhook as POST, webhook as PUT };
