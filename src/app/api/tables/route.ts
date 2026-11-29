import { createTable, listTables } from "@/table/service";
import { bearerPlayer, errorResponse } from "@/table/http";

export const GET = () => Response.json(listTables());

/** Web app: a person creates a table and sits at it. */
export async function POST(req: Request) {
  try {
    const me = bearerPlayer(req);
    const b = (await req.json().catch(() => ({}))) as { name?: unknown; maxGames?: unknown };
    const maxGames = typeof b.maxGames === "number" && b.maxGames >= 1 && b.maxGames <= 1000 ? Math.floor(b.maxGames) : undefined;
    return Response.json(createTable(me, typeof b.name === "string" ? b.name : undefined, {}, undefined, maxGames));
  } catch (e) {
    return errorResponse(e);
  }
}
