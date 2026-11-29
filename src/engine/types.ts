export const COLORS = ["red", "yellow", "green", "blue", "white"] as const;
export type Color = (typeof COLORS)[number];
export type Rank = 1 | 2 | 3 | 4 | 5;
export const RANKS: Rank[] = [1, 2, 3, 4, 5];

export interface Card {
  id: number;
  color: Color;
  rank: Rank;
}

/** What a player knows about one of the cards in a hand, derived only from hints. */
export interface Knowledge {
  color: Color | null;
  rank: Rank | null;
  notColors: Color[];
  notRanks: Rank[];
}

export interface HeldCard {
  card: Card;
  know: Knowledge;
}

export interface GameConfig {
  seed: string;
  maxHints: number;
  maxStrikes: number;
  /** Cards per hand. Defaults to 5 for 2-3 players, 4 for 4-5. */
  handSize: number;
  /** Final score is forced to 0 when the strikes run out (standard rule). */
  zeroOnStrikeout: boolean;
  /** Standard rule: you may not discard while hint tokens are at max. */
  allowDiscardAtMaxHints: boolean;
  /** Allow hints that touch no card. */
  allowEmptyHints: boolean;
  maxReasoningLength: number;
  /** Reasoning becomes readable by every player once the game is over. */
  revealReasoningAfterGame: boolean;
}

export interface PlayerInfo {
  id: string;
  name: string;
  /** A person playing from the web app: their moves do not need a reasoning. */
  human?: boolean;
}

export type Action =
  | { type: "hint"; target: string; kind: "color"; value: Color; reasoning: string }
  | { type: "hint"; target: string; kind: "rank"; value: Rank; reasoning: string }
  | { type: "play"; index: number; reasoning: string }
  | { type: "discard"; index: number; reasoning: string };

export type EndReason = "perfect" | "strikes" | "deck_exhausted";

interface EventBase {
  id: number;
  /** 0-based turn counter. */
  turn: number;
  player: string;
  reasoning: string;
}

export type GameEvent =
  | (EventBase & {
      type: "hint";
      target: string;
      kind: "color" | "rank";
      value: Color | Rank;
      /** Indices (in the target's hand) of touched cards. */
      touched: number[];
    })
  | (EventBase & {
      type: "play";
      index: number;
      card: Card;
      success: boolean;
      drew: boolean;
    })
  | (EventBase & {
      type: "discard";
      index: number;
      card: Card;
      drew: boolean;
    });

export interface GameState {
  config: GameConfig;
  players: PlayerInfo[];
  hands: HeldCard[][];
  deck: Card[];
  piles: Record<Color, number>;
  discard: Card[];
  hints: number;
  strikes: number;
  turn: number;
  current: number;
  /** Turns remaining once the deck has run out, null before that. */
  finalTurnsLeft: number | null;
  status: "playing" | "ended";
  endReason: EndReason | null;
  log: GameEvent[];
}

export interface ActionError {
  code:
    | "game_over"
    | "not_your_turn"
    | "no_reasoning"
    | "reasoning_too_long"
    | "no_hint_tokens"
    | "invalid_target"
    | "invalid_index"
    | "invalid_hint"
    | "empty_hint"
    | "discard_at_max_hints";
  message: string;
}

export type ActionResult =
  | { ok: true; state: GameState; event: GameEvent }
  | { ok: false; error: ActionError };
