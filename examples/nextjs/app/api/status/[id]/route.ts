import { httpStatus, momo, publicView } from '../../../../lib/momo';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json(publicView(await momo().getStatus(id)));
  } catch (error) {
    return new Response(null, { status: httpStatus(error) });
  }
}
