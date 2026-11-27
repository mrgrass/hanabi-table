import { makeRng } from "./rng";
import { COLORS, type Card, type Rank } from "./types";

const COPIES: Record<Rank, number> = { 1: 3, 2: 2, 3: 2, 4: 2, 5: 1 };

/** Ordered (unshuffled) 50-card deck with stable ids. */
export function buildDeck(): Card[] {
  const cards: Card[] = [];
  let id = 0;
  for (const color of COLORS) {
    for (const rank of [1, 2, 3, 4, 5] as Rank[]) {
      for (let c = 0; c < COPIES[rank]; c++) cards.push({ id: id++, color, rank });
    }
  }
  return cards;
}

export function shuffledDeck(seed: string): Card[] {
  const rng = makeRng(seed);
  const deck = buildDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
