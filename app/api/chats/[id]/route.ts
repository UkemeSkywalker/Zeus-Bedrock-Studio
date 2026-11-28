import { deleteChat, getChat, isValidId } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isValidId(id)) return new Response("Bad id", { status: 400 });
  const chat = await getChat(id);
  return chat ? Response.json(chat) : new Response("Not found", { status: 404 });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isValidId(id)) return new Response("Bad id", { status: 400 });
  await deleteChat(id);
  return new Response(null, { status: 204 });
}
