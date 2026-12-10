import { httpStatus, momo, publicView } from '../../../lib/momo';

export async function POST(request: Request) {
  try {
    const { orderId, phone, operator } = await request.json();
    const tx = await momo().collect({
      // In a real app, read the amount from the order on the server, never from the browser.
      amount: 100,
      currency: 'XOF',
      phone,
      operator,
      reference: orderId,
    });
    return Response.json(publicView(tx), { status: 202 });
  } catch (error) {
    return new Response(null, { status: httpStatus(error) });
  }
}
