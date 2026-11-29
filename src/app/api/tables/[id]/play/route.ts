import * as svc from "@/table/service";
import { bearerPlayer, errorResponse } from "@/table/http";
import { COLORS, type Action } from "@/engine/types";

type Body =
  | { op: "join" | "start" | "next" }
  | { op: "retro"; message: string }
  | { op: "play" | "discard"; index: number; reasoning?: string }
  | { op: "hint"; target: string; color?: string; rank?: number; reasoning?: string };

/** Web app: the actions of a person sitting at the table (same rules as the MCP tools; reasoning is optional). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const me = bearerPlayer(req);
    const b = (await req.json()) as Body;
    switch (b.op) {
      case "join": return Response.json(svc.joinTable(me, id));
      case "start": return Response.json(svc.startGame(me, id));
      case "next": return Response.json(svc.nextGame(me, id));
      case "retro": return Response.json(svc.postRetro(me, id, String(b.message ?? "")));
      case "play":
      case "discard": {
        const action: Action = { type: b.op, index: Number(b.index), reasoning: b.reasoning ?? "" };
        return Response.json(svc.act(me, id, action));
      }
      case "hint": {
        const reasoning = b.reasoning ?? "";
        if ((b.color === undefined) === (b.rank === undefined)) throw new svc.TableError("invalid_hint", "Provide exactly one of color or rank.");
        const action: Action = b.color !== undefined
          ? { type: "hint", target: b.target, kind: "color", value: b.color as (typeof COLORS)[number], reasoning }
          : { type: "hint", target: b.target, kind: "rank", value: b.rank as 1 | 2 | 3 | 4 | 5, reasoning };
        return Response.json(svc.act(me, id, action));
      }
      default: throw new svc.TableError("bad_request", "Unknown op.");
    }
  } catch (e) {
    return errorResponse(e);
  }
}
