import * as svc from "@/table/service";
import { TableError } from "@/table/service";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const q = new URL(req.url).searchParams;
    const table = svc.tableSummary(id);
    const games = svc.gamesOf(id);
    const gameId = q.get("game") ? Number(q.get("game")) : games.at(-1)?.gameId;
    // A person seated at this table always sees it as themselves (their own hand stays hidden).
    const meId = q.get("me");
    const viewer = meId && table.seats.some((s) => s.id === meId) ? meId : q.get("viewer") || "observer";
    const stepQ = q.get("step");
    const retro = svc.retroMessages(id);
    if (gameId === undefined) return Response.json({ table, games, retro, game: null });
    const game = svc.replayView(gameId, viewer, stepQ === null ? undefined : Number(stepQ));
    return Response.json({ table, games, retro, game });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 404 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await req.json()) as { name?: unknown };
    if (typeof body.name !== "string") throw new TableError("bad_name", "Body must be {\"name\": string}.");
    return Response.json(svc.renameTable(id, body.name));
  } catch (e) {
    const status = e instanceof TableError && e.code === "bad_name" ? 400 : 404;
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status });
  }
}
