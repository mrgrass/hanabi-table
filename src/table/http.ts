import { TableError, authenticate, type Player } from "@/table/service";

/** Player from the `Authorization: Bearer <token>` header (the web app keeps the token in localStorage). */
export function bearerPlayer(req: Request): Player {
  const h = req.headers.get("authorization") ?? "";
  return authenticate(h.replace(/^Bearer\s+/i, "") || undefined);
}

export function errorResponse(e: unknown) {
  const status = e instanceof TableError ? (e.code === "unauthorized" ? 401 : e.code === "no_such_table" ? 404 : 400) : 500;
  return Response.json({ error: String(e instanceof Error ? e.message : e), code: e instanceof TableError ? e.code : "internal_error" }, { status });
}
