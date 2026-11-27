import { score } from "./game";
import type { Card, Color, EndReason, GameEvent, GameState, Knowledge } from "./types";

export type Viewer = string | "observer";

export interface ViewCard {
  /** Hidden (undefined) for the viewer's own hand. */
  card?: Card;
  know: Knowledge;
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
/** Reasoning is present only when the viewer is allowed to read it. */
export type PublicEvent = DistributiveOmit<GameEvent, "reasoning"> & { reasoning?: string };

export interface StateView {
  viewer: Viewer;
  players: { id: string; name: string; hand: ViewCard[] }[];
  current: string;
  turn: number;
  deckCount: number;
  piles: Record<Color, number>;
  discard: Card[];
  hints: number;
  maxHints: number;
  strikes: number;
  maxStrikes: number;
  score: number;
  status: "playing" | "ended";
  endReason: EndReason | null;
  finalTurnsLeft: number | null;
  log: PublicEvent[];
}

function canSeeReasoning(state: GameState, viewer: Viewer, author: string): boolean {
  if (viewer === "observer") return true;
  if (viewer === author) return true;
  return state.status === "ended" && state.config.revealReasoningAfterGame;
}

/** The only place game information is filtered for a given viewer. */
export function projectState(state: GameState, viewer: Viewer): StateView {
  return {
    viewer,
    players: state.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      hand: state.hands[i].map((h) => ({
        card: viewer === p.id ? undefined : h.card,
        know: h.know,
      })),
    })),
    current: state.players[state.current].id,
    turn: state.turn,
    deckCount: state.deck.length,
    piles: state.piles,
    discard: state.discard,
    hints: state.hints,
    maxHints: state.config.maxHints,
    strikes: state.strikes,
    maxStrikes: state.config.maxStrikes,
    score: score(state),
    status: state.status,
    endReason: state.endReason,
    finalTurnsLeft: state.finalTurnsLeft,
    log: state.log.map((e) => {
      const { reasoning, ...rest } = e;
      return canSeeReasoning(state, viewer, e.player) ? { ...rest, reasoning } : rest;
    }) as PublicEvent[],
  };
}
