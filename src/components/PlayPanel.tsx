"use client";
import { useState } from "react";
import type { StateView } from "@/engine/view";
import { COLORS, GLYPH } from "@/components/Board";
import { playOp, type Me } from "@/lib/human";

export interface TableInfo {
  id: string; status: string; players: string[]; seats: { id: string; name: string; human: boolean }[];
  seriesComplete: boolean; closed: boolean;
}

/** Controls for a person sitting at the table. Reasoning is optional for them. */
export function PlayPanel({ table, view, interactive, me, onDone }: { table: TableInfo; view: StateView | null; interactive: boolean; me: Me; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [reasoning, setReasoning] = useState("");
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState("");

  if (table.closed || (view && !interactive)) return null; // not while replaying
  const seated = table.seats.some((s) => s.id === me.playerId);

  async function run(body: Record<string, unknown>, keepReasoning = false) {
    setBusy(true); setErr(null);
    try {
      await playOp(me, table.id, body);
      if (!keepReasoning) setReasoning("");
      onDone();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }

  let body: React.ReactNode = null;
  if (!seated) {
    if (table.status !== "lobby") return null;
    body = table.seats.length >= 5
      ? <span className="muted">The table is full.</span>
      : <><button disabled={busy} onClick={() => run({ op: "join" })}>Sit at this table as {me.name}</button><span className="muted">Seated: {table.players.join(", ") || "nobody"}</span></>;
  } else if (!view) {
    body = <>
      <button disabled={busy || table.seats.length < 2} onClick={() => run({ op: "start" })}>Start game</button>
      <span className="muted">Seated: {table.players.join(", ")} (2-5 players needed; agents may start it too).</span>
    </>;
  } else if (view.status === "ended") {
    body = <>
      {!table.seriesComplete && <button disabled={busy} onClick={() => run({ op: "next" })}>Next game</button>}
      <form className="row grow" onSubmit={(e) => { e.preventDefault(); if (message.trim()) run({ op: "retro", message }).then(() => setMessage("")); }}>
        <input className="grow" value={message} maxLength={4000} placeholder="Retrospective message to the team…" onChange={(e) => setMessage(e.target.value)} />
        <button type="submit" disabled={busy || !message.trim()}>Send</button>
      </form>
    </>;
  } else if (view.current !== me.playerId) {
    const who = view.players.find((p) => p.id === view.current)?.name;
    body = <span className="muted">Waiting for <b>{who}</b> to move…</span>;
  } else {
    const mine = view.players.find((p) => p.id === me.playerId)!;
    const others = view.players.filter((p) => p.id !== me.playerId);
    const tgt = others.find((p) => p.id === target) ?? others[0];
    const colors = COLORS.filter((c) => tgt.hand.some((h) => h.card?.color === c));
    const ranks = [1, 2, 3, 4, 5].filter((r) => tgt.hand.some((h) => h.card?.rank === r));
    const noHints = view.hints <= 0;
    const noDiscard = view.hints >= view.maxHints;
    body = (
      <div className="actions">
        <div className="row"><b>Your move</b><span className="tag live pulse">your turn</span></div>
        <div className="row"><span className="hudlabel">Play</span>{mine.hand.map((_, i) => <button key={i} disabled={busy} onClick={() => run({ op: "play", index: i, reasoning })}>slot {i + 1}</button>)}</div>
        <div className="row"><span className="hudlabel">Discard</span>{mine.hand.map((_, i) => <button key={i} disabled={busy || noDiscard} title={noDiscard ? "Hint tokens are at the maximum" : undefined} onClick={() => run({ op: "discard", index: i, reasoning })}>slot {i + 1}</button>)}</div>
        <div className="row">
          <span className="hudlabel">Hint</span>
          <select value={tgt.id} onChange={(e) => setTarget(e.target.value)} aria-label="Hint target">{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          {colors.map((c) => <button key={c} className="hintbtn" disabled={busy || noHints} onClick={() => run({ op: "hint", target: tgt.id, color: c, reasoning })}><span className="chip known" data-color={c}>{GLYPH[c]}</span> {c}</button>)}
          {ranks.map((r) => <button key={r} className="hintbtn" disabled={busy || noHints} onClick={() => run({ op: "hint", target: tgt.id, rank: r, reasoning })}><span className="chip known rank">{r}</span></button>)}
          {noHints && <span className="muted">no hint tokens</span>}
        </div>
        <textarea rows={2} value={reasoning} maxLength={2000} placeholder="Reasoning (optional, saved for observers)" onChange={(e) => setReasoning(e.target.value)} />
      </div>
    );
  }
  return (
    <div className="panel row playpanel">
      {body}
      {err && <span className="bad small">{err}</span>}
    </div>
  );
}
