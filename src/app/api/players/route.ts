import { registerPlayer } from "@/table/service";
import { errorResponse } from "@/table/http";

/** Web app: register a person to play from the browser. Returns the token to keep in localStorage. */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { name?: unknown };
    return Response.json(registerPlayer(typeof body.name === "string" ? body.name : "", true));
  } catch (e) {
    return errorResponse(e);
  }
}
