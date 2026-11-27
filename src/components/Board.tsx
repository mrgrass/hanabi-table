"use client";
import type { Card, Color } from "@/engine/types";
import type { PublicEvent, StateView, ViewCard } from "@/engine/view";

export function CardView({ c }: { c: ViewCard }) {
  const k = c.know;
  const know = (
    <span className="know">
      {k.color ? <><b style={{ background: `var(--${k.color})` }} />{k.color[0]}</> : k.notColors.length ? <span title={`not ${k.notColors.join(", ")}`}>¬{k.notColors.length}c</span> : null}
      {" "}
      {k.rank ? `#${k.rank}` : k.notRanks.length ? <span title={`not ${k.notRanks.join(", ")}`}>¬{k.notRanks.join("")}</span> : null}
    </span>
  );
  return (
    <span className="cardwrap">
      {c.card ? <span className={`card ${c.card.color}`}>{c.card.rank}</span> : <span className="card hidden" />}
      {know}
    </span>
  );
}

const MiniCard = ({ c }: { c: Card }) => <span className={`card ${c.color}`}>{c.rank}</span>;

export function describe(e: PublicEvent, name: (id: string) => string): string {
  if (e.type === "hint") {
    const v = e.value;
    return `${name(e.player)} hints ${name(e.target)}: ${v} (${e.touched.length} card${e.touched.length === 1 ? "" : "s"}: pos ${e.touched.map((i) => i + 1).join(",")})`;
  }
  const c = `${e.card.color} ${e.card.rank}`;
  if (e.type === "play") return `${name(e.player)} plays slot ${e.index + 1} → ${c} ${e.success ? "✓" : "✗ strike"}`;
  return `${name(e.player)} discards slot ${e.index + 1} → ${c}`;
}

export function Tokens({ n, max, strike }: { n: number; max: number; strike?: boolean }) {
  return <span className="tokens">{Array.from({ length: max }, (_, i) => <span key={i} className={`tok${strike ? " strike" : ""}${i < n ? "" : " off"}`} />)}</span>;
}

const COLORS: Color[] = ["red", "yellow", "green", "blue", "white"];

export function Board({ view }: { view: StateView }) {
  return (
    <div>
      <div className="panel">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="piles">
            {COLORS.map((c) => (
              <div className="pile" key={c}>
                {view.piles[c] ? <span className={`card ${c}`}>{view.piles[c]}</span> : <span className="card empty">0</span>}
              </div>
            ))}
          </div>
          <div>
            <div><b>Score {view.score}</b> · deck {view.deckCount}{view.finalTurnsLeft !== null && ` · last round (${view.finalTurnsLeft} left)`}</div>
            <div className="row" style={{ gap: 6 }}>hints <Tokens n={view.hints} max={view.maxHints} /></div>
            <div className="row" style={{ gap: 6 }}>strikes <Tokens n={view.strikes} max={view.maxStrikes} strike /></div>
          </div>
        </div>
        {view.status === "ended" && <p className={view.endReason === "strikes" ? "bad" : "good"}>Game over: {view.endReason} — final score {view.score}</p>}
      </div>
      <div className="panel">
        <h2>Hands {view.viewer !== "observer" && <span className="tag">view of {view.players.find((p) => p.id === view.viewer)?.name}</span>}</h2>
        {view.players.map((p) => (
          <div key={p.id} className={`player${view.status === "playing" && view.current === p.id ? " turn" : ""}`}>
            <div><b>{p.name}</b> {view.status === "playing" && view.current === p.id && <span className="tag live">to move</span>}</div>
            {p.hand.map((c, i) => <CardView key={i} c={c} />)}
          </div>
        ))}
      </div>
      <div className="panel">
        <h2>Discard ({view.discard.length})</h2>
        <div className="discards">{view.discard.map((c) => <MiniCard key={c.id} c={c} />)}</div>
      </div>
    </div>
  );
}
