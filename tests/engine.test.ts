import { describe, expect, it } from "vitest";
import { buildDeck, shuffledDeck } from "@/engine/deck";
import { applyAction, newGame, score } from "@/engine/game";
import { makeRng } from "@/engine/rng";
import { projectState } from "@/engine/view";
import { COLORS, type Action, type GameState } from "@/engine/types";

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
const R = "because";

describe("deck", () => {
  it("has 50 cards with the right distribution", () => {
    const d = buildDeck();
    expect(d).toHaveLength(50);
    expect(d.filter((c) => c.color === "red" && c.rank === 1)).toHaveLength(3);
    expect(d.filter((c) => c.color === "red" && c.rank === 5)).toHaveLength(1);
  });
  it("shuffles deterministically by seed", () => {
    const ids = (s: string) => shuffledDeck(s).map((c) => c.id).join(",");
    expect(ids("a")).toBe(ids("a"));
    expect(ids("a")).not.toBe(ids("b"));
  });
});

describe("rules", () => {
  it("deals 5 cards for 3 players and 4 for 4", () => {
    expect(newGame(players(3), { seed: "x" }).hands[0]).toHaveLength(5);
    expect(newGame(players(4), { seed: "x" }).hands[0]).toHaveLength(4);
  });

  it("rejects moves out of turn and without reasoning", () => {
    const g = newGame(players(3), { seed: "x" });
    const a: Action = { type: "play", index: 0, reasoning: R };
    expect(applyAction(g, "p1", a)).toMatchObject({ ok: false, error: { code: "not_your_turn" } });
    expect(applyAction(g, "p0", { ...a, reasoning: "  " })).toMatchObject({ ok: false, error: { code: "no_reasoning" } });
  });

  it("hint costs a token, records touched cards and knowledge, and does not mutate input", () => {
    const g = newGame(players(3), { seed: "x" });
    const target = g.hands[1][0].card;
    const r = applyAction(g, "p0", { type: "hint", target: "p1", kind: "color", value: target.color, reasoning: R });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.hints).toBe(7);
    expect(g.hints).toBe(8);
    expect(r.event).toMatchObject({ type: "hint" });
    expect(r.state.hands[1][0].know.color).toBe(target.color);
    expect(r.state.current).toBe(1);
  });

  it("rejects empty hints, self hints and discards at max hints", () => {
    const g = newGame(players(2), { seed: "x" });
    expect(applyAction(g, "p0", { type: "hint", target: "p0", kind: "rank", value: 1, reasoning: R })).toMatchObject({
      error: { code: "invalid_target" },
    });
    expect(applyAction(g, "p0", { type: "discard", index: 0, reasoning: R })).toMatchObject({
      error: { code: "discard_at_max_hints" },
    });
    const absent = COLORS.find((c) => !g.hands[1].some((h) => h.card.color === c));
    if (absent) {
      expect(applyAction(g, "p0", { type: "hint", target: "p1", kind: "color", value: absent, reasoning: R })).toMatchObject({
        error: { code: "empty_hint" },
      });
    }
  });

  it("discard gives back a token; failed play costs a strike and 3 strikes end the game", () => {
    let g = newGame(players(2), { seed: "x", maxStrikes: 1 });
    const hinted = applyAction(g, "p0", { type: "hint", target: "p1", kind: "rank", value: g.hands[1][0].card.rank, reasoning: R });
    if (!hinted.ok) throw new Error("hint failed");
    g = hinted.state;
    const d = applyAction(g, "p1", { type: "discard", index: 0, reasoning: R });
    expect(d.ok && d.state.hints).toBe(8);
    if (!d.ok) return;
    const bad = d.state.hands[0].findIndex((h) => h.card.rank !== 1);
    if (bad >= 0) {
      const p = applyAction(d.state, "p0", { type: "play", index: bad, reasoning: R });
      expect(p.ok && p.state.strikes).toBe(1);
      expect(p.ok && p.state.status).toBe("ended");
      expect(p.ok && score(p.state)).toBe(0);
    }
  });
});

describe("random full games", () => {
  function playRandom(seed: string, n: number): GameState {
    const rng = makeRng("bot" + seed);
    let g = newGame(players(n), { seed });
    let guard = 0;
    while (g.status === "playing" && guard++ < 500) {
      const me = g.players[g.current].id;
      const choices: Action[] = [];
      g.hands[g.current].forEach((_, i) => {
        choices.push({ type: "play", index: i, reasoning: R }, { type: "discard", index: i, reasoning: R });
      });
      g.players.forEach((p) => {
        if (p.id === me) return;
        for (const h of g.hands[g.players.indexOf(p)]) {
          choices.push({ type: "hint", target: p.id, kind: "color", value: h.card.color, reasoning: R });
          choices.push({ type: "hint", target: p.id, kind: "rank", value: h.card.rank, reasoning: R });
        }
      });
      for (let tries = 0; tries < 50; tries++) {
        const r = applyAction(g, me, choices[Math.floor(rng() * choices.length)]);
        if (r.ok) {
          g = r.state;
          // invariants
          const inPlay = g.deck.length + g.discard.length + g.hands.flat().length + COLORS.reduce((s, c) => s + g.piles[c], 0);
          expect(inPlay).toBe(50);
          expect(g.hints).toBeGreaterThanOrEqual(0);
          expect(g.hints).toBeLessThanOrEqual(8);
          break;
        }
      }
    }
    return g;
  }

  it("always terminates and conserves cards (2-5 players)", () => {
    for (const n of [2, 3, 4, 5]) {
      for (let i = 0; i < 20; i++) expect(playRandom(`${n}-${i}`, n).status).toBe("ended");
    }
  });
});

describe("views and reasoning privacy", () => {
  it("hides own cards and other players' reasoning during the game", () => {
    let g = newGame(players(3), { seed: "v" });
    const r = applyAction(g, "p0", { type: "hint", target: "p1", kind: "rank", value: g.hands[1][0].card.rank, reasoning: "SECRET-P0" });
    if (!r.ok) throw new Error("x");
    g = r.state;
    const v1 = projectState(g, "p1");
    expect(v1.players[1].hand.every((c) => c.card === undefined)).toBe(true);
    expect(v1.players[0].hand.every((c) => c.card !== undefined)).toBe(true);
    expect(JSON.stringify(v1)).not.toContain("SECRET-P0");
    expect(JSON.stringify(projectState(g, "p0"))).toContain("SECRET-P0");
    expect(JSON.stringify(projectState(g, "observer"))).toContain("SECRET-P0");
    expect(projectState(g, "observer").players[1].hand[0].card).toBeDefined();
  });

  it("reveals reasoning after the game only when configured", () => {
    for (const reveal of [false, true]) {
      let g = newGame(players(2), { seed: "v", maxStrikes: 1, revealReasoningAfterGame: reveal });
      const a = applyAction(g, "p0", { type: "hint", target: "p1", kind: "rank", value: g.hands[1][0].card.rank, reasoning: "SECRET-P0" });
      if (!a.ok) throw new Error("x");
      g = a.state;
      const idx = g.hands[1].findIndex((h) => h.card.rank !== 1);
      const b = applyAction(g, "p1", { type: "play", index: idx, reasoning: "x" });
      if (!b.ok) throw new Error("y");
      expect(b.state.status).toBe("ended");
      expect(JSON.stringify(projectState(b.state, "p1")).includes("SECRET-P0")).toBe(reveal);
    }
  });
});
