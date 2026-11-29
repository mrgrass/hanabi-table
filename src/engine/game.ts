import { shuffledDeck } from "./deck";
import {
  COLORS,
  type Action,
  type ActionResult,
  type Card,
  type Color,
  type GameConfig,
  type GameEvent,
  type GameState,
  type HeldCard,
  type PlayerInfo,
} from "./types";

export function defaultHandSize(players: number): number {
  return players <= 3 ? 5 : 4;
}

export function makeConfig(players: number, partial: Partial<GameConfig> = {}): GameConfig {
  return {
    seed: partial.seed ?? Math.random().toString(36).slice(2),
    maxHints: 8,
    maxStrikes: 3,
    handSize: defaultHandSize(players),
    zeroOnStrikeout: true,
    allowDiscardAtMaxHints: false,
    allowEmptyHints: false,
    maxReasoningLength: 2000,
    revealReasoningAfterGame: false,
    ...partial,
  };
}

function held(card: Card): HeldCard {
  return { card, know: { color: null, rank: null, notColors: [], notRanks: [] } };
}

export function newGame(players: PlayerInfo[], partial: Partial<GameConfig> = {}): GameState {
  if (players.length < 2 || players.length > 5) throw new Error("Hanabi needs 2-5 players");
  const config = makeConfig(players.length, partial);
  const deck = shuffledDeck(config.seed);
  const hands: HeldCard[][] = players.map(() => []);
  for (let c = 0; c < config.handSize; c++) {
    for (let p = 0; p < players.length; p++) hands[p].push(held(deck.pop()!));
  }
  return {
    config,
    players,
    hands,
    deck,
    piles: Object.fromEntries(COLORS.map((c) => [c, 0])) as Record<Color, number>,
    discard: [],
    hints: config.maxHints,
    strikes: 0,
    turn: 0,
    current: 0,
    finalTurnsLeft: null,
    status: "playing",
    endReason: null,
    log: [],
  };
}

export function score(state: GameState): number {
  if (state.endReason === "strikes" && state.config.zeroOnStrikeout) return 0;
  return COLORS.reduce((s, c) => s + state.piles[c], 0);
}

function err(code: import("./types").ActionError["code"], message: string): ActionResult {
  return { ok: false, error: { code, message } };
}

/**
 * Pure transition: validates the action and returns the next state plus the
 * event it produced. The input state is never mutated.
 */
export function applyAction(prev: GameState, playerId: string, action: Action): ActionResult {
  if (prev.status === "ended") return err("game_over", "The game is over.");
  if (prev.players[prev.current].id !== playerId) {
    return err("not_your_turn", `It is ${prev.players[prev.current].name}'s turn.`);
  }
  const reasoning = typeof action.reasoning === "string" ? action.reasoning.trim() : "";
  if (!reasoning && !prev.players[prev.current].human) return err("no_reasoning", "Every move requires a non-empty reasoning.");
  if (reasoning.length > prev.config.maxReasoningLength) {
    return err("reasoning_too_long", `Reasoning exceeds ${prev.config.maxReasoningLength} characters.`);
  }

  const s = structuredClone(prev);
  const me = s.current;
  const base = { id: s.log.length, turn: s.turn, player: playerId, reasoning };
  let event: GameEvent;
  let drewLast = false;

  if (action.type === "hint") {
    if (s.hints <= 0) return err("no_hint_tokens", "No hint tokens left.");
    const t = s.players.findIndex((p) => p.id === action.target);
    if (t < 0 || t === me) return err("invalid_target", "Target must be another player at the table.");
    const valid =
      action.kind === "color"
        ? (COLORS as readonly string[]).includes(action.value as string)
        : action.kind === "rank" && [1, 2, 3, 4, 5].includes(action.value as number);
    if (!valid) return err("invalid_hint", "Invalid hint value.");
    const touched: number[] = [];
    s.hands[t].forEach((h, i) => {
      const match = action.kind === "color" ? h.card.color === action.value : h.card.rank === action.value;
      if (match) {
        touched.push(i);
        if (action.kind === "color") h.know.color = action.value as Color;
        else h.know.rank = action.value as 1 | 2 | 3 | 4 | 5;
      } else if (action.kind === "color") {
        if (!h.know.notColors.includes(action.value as Color)) h.know.notColors.push(action.value as Color);
      } else if (!h.know.notRanks.includes(action.value as 1 | 2 | 3 | 4 | 5)) {
        h.know.notRanks.push(action.value as 1 | 2 | 3 | 4 | 5);
      }
    });
    if (touched.length === 0 && !s.config.allowEmptyHints) {
      return err("empty_hint", "A hint must touch at least one card.");
    }
    s.hints -= 1;
    event = { ...base, type: "hint", target: action.target, kind: action.kind, value: action.value, touched };
  } else {
    const hand = s.hands[me];
    if (!Number.isInteger(action.index) || action.index < 0 || action.index >= hand.length) {
      return err("invalid_index", `Card index must be between 0 and ${hand.length - 1}.`);
    }
    if (action.type === "discard" && !s.config.allowDiscardAtMaxHints && s.hints >= s.config.maxHints) {
      return err("discard_at_max_hints", "You cannot discard while hint tokens are at the maximum.");
    }
    const [{ card }] = hand.splice(action.index, 1);
    const drew = s.deck.length > 0;
    if (action.type === "play") {
      const success = s.piles[card.color] === card.rank - 1;
      if (success) {
        s.piles[card.color] = card.rank;
        if (card.rank === 5 && s.hints < s.config.maxHints) s.hints += 1;
      } else {
        s.discard.push(card);
        s.strikes += 1;
      }
      event = { ...base, type: "play", index: action.index, card, success, drew };
    } else {
      s.discard.push(card);
      if (s.hints < s.config.maxHints) s.hints += 1;
      event = { ...base, type: "discard", index: action.index, card, drew };
    }
    if (drew) {
      hand.push(held(s.deck.pop()!));
      drewLast = s.deck.length === 0;
    }
  }

  s.log.push(event);

  // End-of-game checks.
  const total = COLORS.reduce((n, c) => n + s.piles[c], 0);
  if (total === COLORS.length * 5) {
    s.status = "ended";
    s.endReason = "perfect";
  } else if (s.strikes >= s.config.maxStrikes) {
    s.status = "ended";
    s.endReason = "strikes";
  } else if (drewLast && s.finalTurnsLeft === null) {
    s.finalTurnsLeft = s.players.length;
  } else if (s.finalTurnsLeft !== null) {
    s.finalTurnsLeft -= 1;
    if (s.finalTurnsLeft === 0) {
      s.status = "ended";
      s.endReason = "deck_exhausted";
    }
  }

  s.turn += 1;
  s.current = (s.current + 1) % s.players.length;
  return { ok: true, state: s, event };
}
