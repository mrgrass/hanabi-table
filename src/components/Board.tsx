"use client";
import type { Card, Color } from "@/engine/types";
import type { PublicEvent, StateView, ViewCard } from "@/engine/view";

export const COLORS: Color[] = ["red", "yellow", "green", "blue", "white"];
/** A distinct shape per colour, so the game stays readable without colour vision. */
export const GLYPH: Record<Color, string> = { red: "▲", yellow: "★", green: "■", blue: "●", white: "◆" };

const initials = (n: string) => n.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase() || "?";

function Face({ color, rank, size = "md" }: { color: Color; rank: number; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`card ${size}`} data-color={color} title={`${color} ${rank}`}>
      <span className="corner tl"><b>{rank}</b><i>{GLYPH[color]}</i></span>
      <span className="center">{GLYPH[color]}</span>
      <span className="num">{rank}</span>
      <span className="corner br"><b>{rank}</b><i>{GLYPH[color]}</i></span>
    </span>
  );
}

function Back({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  return <span className={`card back ${size}`} aria-label="hidden card"><span className="burst">✺</span></span>;
}

function Chips({ k }: { k: ViewCard["know"] }) {
  const none = !k.color && !k.rank && !k.notColors.length && !k.notRanks.length;
  return (
    <span className="chips">
      {k.color && <span className="chip known" data-color={k.color} title={`known: ${k.color}`}>{GLYPH[k.color]}</span>}
      {k.rank && <span className="chip known rank" title={`known: ${k.rank}`}>{k.rank}</span>}
      {!k.color && k.notColors.map((c) => <span key={c} className="chip not" data-color={c} title={`not ${c}`}>{GLYPH[c]}</span>)}
      {!k.rank && k.notRanks.length > 0 && <span className="chip not rank" title={`not ${k.notRanks.join(", ")}`}>{k.notRanks.join("")}</span>}
      {none && <span className="chip empty">·</span>}
    </span>
  );
}

export function CardView({ c, slot }: { c: ViewCard; slot?: number }) {
  return (
    <span className="cardwrap">
      <span className="cardslot">
        {slot !== undefined && <span className="slot">{slot}</span>}
        {c.card ? <Face color={c.card.color} rank={c.card.rank} /> : <Back />}
      </span>
      <Chips k={c.know} />
    </span>
  );
}

const MiniCard = ({ c }: { c: Card }) => <Face color={c.color} rank={c.rank} size="sm" />;

export function describe(e: PublicEvent, name: (id: string) => string): string {
  if (e.type === "hint") {
    return `${name(e.player)} hints ${name(e.target)}: ${e.value} (${e.touched.length} card${e.touched.length === 1 ? "" : "s"}: pos ${e.touched.map((i) => i + 1).join(",")})`;
  }
  const c = `${e.card.color} ${e.card.rank}`;
  if (e.type === "play") return `${name(e.player)} plays slot ${e.index + 1} → ${c} ${e.success ? "✓" : "✗ strike"}`;
  return `${name(e.player)} discards slot ${e.index + 1} → ${c}`;
}

export function EventLine({ e, name }: { e: PublicEvent; name: (id: string) => string }) {
  if (e.type === "hint") {
    const isColor = e.kind === "color";
    return (
      <span className="evline">
        <span className="evicon hint" title="hint">✦</span>
        <b>{name(e.player)}</b> <span className="muted">→</span> <b>{name(e.target)}</b>
        {isColor ? <span className="chip known" data-color={e.value as Color}>{GLYPH[e.value as Color]}</span> : <span className="chip known rank">{e.value}</span>}
        <span className="muted">{e.touched.length === 1 ? "1 card" : `${e.touched.length} cards`} · slot {e.touched.map((i) => i + 1).join(", ")}</span>
      </span>
    );
  }
  const ok = e.type === "play" && e.success;
  return (
    <span className="evline">
      <span className={`evicon ${e.type === "play" ? (ok ? "ok" : "bad") : "disc"}`} title={e.type}>{e.type === "play" ? (ok ? "▶" : "✗") : "↓"}</span>
      <b>{name(e.player)}</b> <span className="muted">{e.type === "play" ? "plays" : "discards"} slot {e.index + 1}</span>
      <Face color={e.card.color} rank={e.card.rank} size="sm" />
      {e.type === "play" && !e.success && <span className="bad">strike</span>}
    </span>
  );
}

export function Tokens({ n, max, strike }: { n: number; max: number; strike?: boolean }) {
  return (
    <span className={`tokens ${strike ? "strikes" : "hints"}`}>
      {Array.from({ length: max }, (_, i) => <span key={i} className={`tok${i < n ? "" : " off"}`}>{strike ? "✕" : ""}</span>)}
    </span>
  );
}

export function Board({ view }: { view: StateView }) {
  const playing = view.status === "playing";
  return (
    <div>
      <section className="felt">
        <div className="piles">
          {COLORS.map((c) => (
            <div className="pile" key={c}>
              {view.piles[c] ? <Face color={c} rank={view.piles[c]} size="lg" /> : <span className="card lg slotempty" data-color={c}><span className="center">{GLYPH[c]}</span></span>}
              <span className="pilecount">{view.piles[c]}/5</span>
            </div>
          ))}
        </div>
        <div className="hud">
          <div className="scorebox"><span className="scorenum">{view.score}</span><span className="muted">/ 25</span></div>
          <div className="hudrow"><span className="hudlabel">Hints</span><Tokens n={view.hints} max={view.maxHints} /></div>
          <div className="hudrow"><span className="hudlabel">Strikes</span><Tokens n={view.strikes} max={view.maxStrikes} strike /></div>
          <div className="hudrow"><span className="hudlabel">Deck</span><span className="deck"><b>{view.deckCount}</b>{view.finalTurnsLeft !== null && <span className="tag warn">last round · {view.finalTurnsLeft} left</span>}</span></div>
        </div>
        {view.status === "ended" && (
          <div className={`banner ${view.endReason === "strikes" ? "bad" : "good"}`}>Game over · {view.endReason?.replace("_", " ")} · final score <b>{view.score}</b></div>
        )}
      </section>

      <div className="panel">
        <h2>Hands {view.viewer !== "observer" && <span className="tag">seen by {view.players.find((p) => p.id === view.viewer)?.name}</span>}</h2>
        {view.players.map((p) => {
          const turn = playing && view.current === p.id;
          return (
            <div key={p.id} className={`player${turn ? " turn" : ""}`}>
              <div className="who">
                <span className="avatar">{initials(p.name)}</span>
                <b>{p.name}</b>
                {turn && <span className="tag live pulse">to move</span>}
                {view.viewer === p.id && <span className="tag">hand hidden</span>}
              </div>
              <div className="hand">{p.hand.map((c, i) => <CardView key={i} c={c} slot={i + 1} />)}</div>
            </div>
          );
        })}
      </div>

      <div className="panel">
        <h2>Discard pile · {view.discard.length}</h2>
        <div className="discards">{view.discard.length === 0 ? <span className="muted">empty</span> : view.discard.map((c) => <MiniCard key={c.id} c={c} />)}</div>
      </div>
    </div>
  );
}
