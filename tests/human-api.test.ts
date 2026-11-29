import { beforeEach, describe, expect, it } from "vitest";

process.env.HANABI_DB = ":memory:";
import { resetDb } from "@/store/db";
import { POST as registerRoute } from "@/app/api/players/route";
import { POST as createRoute } from "@/app/api/tables/route";
import { POST as playRoute } from "@/app/api/tables/[id]/play/route";
import { GET as tableRoute } from "@/app/api/tables/[id]/route";
import * as svc from "@/table/service";

beforeEach(() => { resetDb(); });

const post = (body: unknown, token?: string) =>
  new Request("http://x", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("human (web) play API", () => {
  it("registers, creates a table, plays without reasoning and never leaks the own hand", async () => {
    const me = await (await registerRoute(post({ name: "Matteo" }))).json();
    expect(me.token).toBeTruthy();
    expect((await createRoute(post({ name: "T" }))).status).toBe(401); // no token

    const t = await (await createRoute(post({ name: "T", maxGames: 2 }, me.token))).json();
    const bot = svc.authenticate(svc.registerPlayer("bot").token);
    svc.joinTable(bot, t.id);

    const start = await playRoute(post({ op: "start" }, me.token), ctx(t.id));
    expect(start.status).toBe(200);

    // seated human is always viewed as themselves, even if "observer" is requested
    const res = await tableRoute(new Request(`http://x/api/tables/${t.id}?viewer=observer&me=${me.playerId}`), ctx(t.id));
    const d = await res.json();
    expect(d.game.view.viewer).toBe(me.playerId);
    expect(d.game.view.players[0].hand.every((c: { card?: unknown }) => c.card === undefined)).toBe(true);

    expect((await playRoute(post({ op: "play", index: 0 }, me.token), ctx(t.id))).status).toBe(200);
    const again = await playRoute(post({ op: "play", index: 0 }, me.token), ctx(t.id));
    expect(again.status).toBe(400); // not your turn
    expect((await again.json()).code).toBe("not_your_turn");
  });

  it("hints work from the web too", async () => {
    const me = await (await registerRoute(post({ name: "Matteo" }))).json();
    const t = await (await createRoute(post({}, me.token))).json();
    const bot = svc.authenticate(svc.registerPlayer("bot").token);
    svc.joinTable(bot, t.id);
    await playRoute(post({ op: "start" }, me.token), ctx(t.id));
    const state = svc.getState(svc.authenticate(me.token), t.id);
    const other = state.players.find((p) => p.id !== me.playerId)!;
    const card = other.hand[0].card!;
    const r = await playRoute(post({ op: "hint", target: other.id, color: card.color }, me.token), ctx(t.id));
    expect(r.status).toBe(200);
  });
});
