import { closeTable } from "@/table/service";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json(closeTable(id));
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 404 });
  }
}
