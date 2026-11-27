import * as svc from "@/table/service";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const q = new URL(req.url).searchParams;
    const table = svc.tableSummary(id);
    const games = svc.gamesOf(id);
    const gameId = q.get("game") ? Number(q.get("game")) : games.at(-1)?.gameId;
    const viewer = q.get("viewer") || "observer";
    const stepQ = q.get("step");
    const retro = svc.retroMessages(id);
    if (gameId === undefined) return Response.json({ table, games, retro, game: null });
    const game = svc.replayView(gameId, viewer, stepQ === null ? undefined : Number(stepQ));
    return Response.json({ table, games, retro, game });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 404 });
  }
}
