import { exportGame } from "@/table/service";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json(exportGame(Number(id)), { headers: { "content-disposition": `attachment; filename="hanabi-game-${id}.json"` } });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 404 });
  }
}
