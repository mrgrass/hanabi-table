import { beforeEach, describe, expect, it } from "vitest";

process.env.HANABI_DB = ":memory:";
import { resetDb } from "@/store/db";
import * as svc from "@/table/service";

let n = 0;
const reg = (name: string) => { const r = svc.registerPlayer(`${name}${n++}`); return svc.authenticate(r.token); };

beforeEach(() => { resetDb(); });

describe("table service", () => {
  it("runs lobby, game, retro and next game with privacy", async () => {
    const [a, b, c] = [reg("a"), reg("b"), reg("c")];
    const t = svc.createTable(a, "T", {}, "seed");
    svc.joinTable(b, t.id); svc.joinTable(c, t.id);
    expect(() => svc.getState(a, t.id)).toThrow(/not started/);
    svc.startGame(a, t.id);

    const w = await svc.waitForTurn(a, t.id, 1);
    expect(w.yourTurn).toBe(true);
    const timedOut = await svc.waitForTurn(b, t.id, 1);
    expect(timedOut.timedOut).toBe(true);

    expect(() => svc.act(b, t.id, { type: "play", index: 0, reasoning: "x" })).toThrow(/turn/);
    const other = w.state!.players[1];
    const card = other.hand[0].card!;
    svc.act(a, t.id, { type: "hint", target: other.id, kind: "color", value: card.color, reasoning: "SECRET-A" });
    expect(JSON.stringify(svc.getHistory(b, t.id))).not.toContain("SECRET-A");
    expect(JSON.stringify(svc.getHistory(a, t.id))).toContain("SECRET-A");
    expect(JSON.stringify(svc.observerView(t.id))).toContain("SECRET-A");

    expect(() => svc.postRetro(a, t.id, "hi")).toThrow(/after a game/);
    expect(() => svc.nextGame(a, t.id)).toThrow(/not over/);
  });

  it("lets a human move without reasoning, while agents still need one", () => {
    const h = svc.authenticate(svc.registerPlayer(`human${n++}`, true).token);
    const a = reg("a");
    const t = svc.createTable(h, "T", {}, "seed");
    svc.joinTable(a, t.id);
    expect(svc.tableSummary(t.id).seats.map((s) => s.human)).toEqual([true, false]);
    svc.startGame(h, t.id);
    svc.act(h, t.id, { type: "play", index: 0, reasoning: "" });
    expect(() => svc.act(a, t.id, { type: "play", index: 0, reasoning: "" })).toThrow(/reasoning/);
    // survives a cache loss (replay of an event with empty reasoning)
    (globalThis as unknown as { __hanabiRt?: unknown }).__hanabiRt = undefined;
    expect(svc.getState(a, t.id).turn).toBe(1);
  });

  it("rebuilds state from SQLite after cache loss", async () => {
    const [a, b] = [reg("a"), reg("b")];
    const t = svc.createTable(a, "T");
    svc.joinTable(b, t.id); svc.startGame(a, t.id);
    const w = await svc.waitForTurn(a, t.id, 1);
    svc.act(a, t.id, { type: "hint", target: w.state!.players[1].id, kind: "rank", value: w.state!.players[1].hand[0].card!.rank, reasoning: "r" });
    const before = svc.getGameState(svc.tableSummary(t.id).currentGameId!);
    (globalThis as any).__hanabiRt.games.clear();
    const after = svc.getGameState(svc.tableSummary(t.id).currentGameId!);
    expect(after).toEqual(before);
  });

  async function finishGame(players: svc.Player[], tableId: string) {
    for (let guard = 0; guard < 200; guard++) {
      const w = await svc.waitForTurn(players[0], tableId, 1);
      if (w.gameOver) return;
      const cur = players.find((p) => w.state!.current === p.id) ?? players[0];
      const v = svc.getState(cur, tableId);
      if (v.current !== cur.id) continue;
      svc.act(cur, tableId, { type: "play", index: 0, reasoning: "x" });
    }
    throw new Error("game did not end");
  }

  it("enforces maxGames and reports series completion", async () => {
    const [a, b] = [reg("a"), reg("b")];
    const t = svc.createTable(a, "T", { maxStrikes: 1 }, undefined, 2);
    svc.joinTable(b, t.id); svc.startGame(a, t.id);
    await finishGame([a, b], t.id);
    expect(svc.tableSummary(t.id)).toMatchObject({ seriesComplete: false, maxGames: 2 });
    svc.nextGame(a, t.id);
    await finishGame([a, b], t.id);
    expect(svc.tableSummary(t.id).seriesComplete).toBe(true);
    expect(() => svc.nextGame(a, t.id)).toThrow(/series/);
    const w = await svc.waitForTurn(b, t.id, 1);
    expect(w).toMatchObject({ gameOver: true, seriesComplete: true, tableClosed: false });
    expect(svc.postRetro(a, t.id, "gg")).toEqual({ ok: true });
  });

  it("closeTable stops all mutations and wakes waiters", async () => {
    const [a, b] = [reg("a"), reg("b")];
    const t = svc.createTable(a, "T");
    svc.joinTable(b, t.id); svc.startGame(a, t.id);
    const pending = svc.waitForTurn(b, t.id, 30); // not b's turn: blocks
    setTimeout(() => svc.closeTable(t.id), 50);
    const w = await pending;
    expect(w).toMatchObject({ tableClosed: true, gameOver: true });
    expect(svc.tableSummary(t.id).status).toBe("closed");
    expect(() => svc.act(a, t.id, { type: "play", index: 0, reasoning: "x" })).toThrow(/closed/);
    expect(() => svc.nextGame(a, t.id)).toThrow(/closed/);
  });

  it("renames a table and validates the name", () => {
    const a = reg("a");
    const t = svc.createTable(a, "Old");
    expect(svc.renameTable(t.id, "  New name ").name).toBe("New name");
    expect(svc.tableSummary(t.id).name).toBe("New name");
    expect(() => svc.renameTable(t.id, "   ")).toThrow(/1-60/);
    expect(() => svc.renameTable(t.id, "x".repeat(61))).toThrow(/1-60/);
    expect(() => svc.renameTable("t_nope", "x")).toThrow(/not found/);
  });
});
