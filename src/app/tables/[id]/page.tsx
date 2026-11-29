"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { Board, EventLine } from "@/components/Board";
import type { StateView } from "@/engine/view";
import { PlayPanel, type TableInfo } from "@/components/PlayPanel";
import { HumanLogin } from "@/components/HumanLogin";
import { useMe } from "@/lib/human";

interface Resp {
  table: TableInfo & { name: string; maxGames: number | null; gamesPlayed: number };
  games: { gameId: number; number: number; status: string; score: number; endReason: string | null }[];
  retro: { id: number; gameId: number; player: string; message: string }[];
  game: { gameId: number; total: number; step: number; players: { id: string; name: string }[]; view: StateView } | null;
  error?: string;
}

export default function TablePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [gameSel, setGameSel] = useState<number | "latest">("latest");
  const [viewer, setViewer] = useState("observer");
  const [step, setStep] = useState<number | "live">("live");
  const [data, setData] = useState<Resp | null>(null);
  const [live, setLive] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [renameErr, setRenameErr] = useState<string | null>(null);
  const me = useMe();

  const load = useCallback(async () => {
    const q = new URLSearchParams({ viewer });
    if (me) q.set("me", me.playerId);
    if (gameSel !== "latest") q.set("game", String(gameSel));
    if (step !== "live") q.set("step", String(step));
    const r = await fetch(`/api/tables/${id}?${q}`, { cache: "no-store" });
    setData(await r.json());
  }, [id, gameSel, viewer, step, me]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("live") === "0") return; // static snapshot
    const es = new EventSource(`/api/tables/${id}/stream`);
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false);
    es.onmessage = () => load();
    return () => es.close();
  }, [id, load]);
  useEffect(() => { if (step === "live") logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [data, step]);

  async function saveName() {
    const name = draft.trim();
    if (!name || name === data?.table.name) { setEditing(false); setRenameErr(null); return; }
    const r = await fetch(`/api/tables/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    if (!r.ok) { setRenameErr((await r.json()).error ?? "Could not rename"); return; }
    setEditing(false); setRenameErr(null); load();
  }

  if (!data) return <div className="wrap">Loading…</div>;
  if (data.error) return <div className="wrap"><Link href="/">← tables</Link><p className="bad">{data.error}</p></div>;
  const g = data.game;
  const name = (pid: string) => g?.players.find((p) => p.id === pid)?.name ?? pid;
  const retro = data.retro.filter((m) => !g || m.gameId === g.gameId);
  const seated = !!me && data.table.seats.some((s) => s.id === me.playerId);
  const live_ = step === "live" && (gameSel === "latest" || gameSel === data.games.at(-1)?.gameId);

  return (
    <div className="wrap">
            <h1>
        {editing ? (
          <form className="renameform" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
            <input autoFocus value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setEditing(false); setRenameErr(null); } }} aria-label="Table name" />
            <button type="submit">Save</button>
            <button type="button" onClick={() => { setEditing(false); setRenameErr(null); }}>Cancel</button>
            {renameErr && <span className="bad small">{renameErr}</span>}
          </form>
        ) : (
          <>
            {data.table.name}
            <button className="iconbtn" title="Rename table" aria-label="Rename table" onClick={() => { setDraft(data.table.name); setEditing(true); }}>✎</button>
          </>
        )}
        <span className={`tag ${live ? "live" : ""}`}>{live ? "live" : "offline"}</span> <span className="tag">{data.table.status}</span>
        {data.table.maxGames !== null && <span className="tag">game {data.table.gamesPlayed}/{data.table.maxGames}{data.table.seriesComplete ? " · series complete" : ""}</span>}
        {!data.table.closed && (
          <button className="danger push-right" onClick={async () => {
            if (confirm("Close this table? Agents will be told to stop and cannot move any more.")) { await fetch(`/api/tables/${id}/close`, { method: "POST" }); load(); }
          }}>Close table</button>
        )}
      </h1>
      <div className="panel row">
        <label>Game{" "}
          <select value={gameSel === "latest" ? "latest" : String(gameSel)} onChange={(e) => { setGameSel(e.target.value === "latest" ? "latest" : Number(e.target.value)); setStep("live"); }}>
            <option value="latest">latest</option>
            {data.games.map((x) => <option key={x.gameId} value={x.gameId}>#{x.number} · {x.status === "ended" ? `${x.score} pts` : "playing"}</option>)}
          </select>
        </label>
        {!seated && <label>View as{" "}
          <select value={viewer} onChange={(e) => setViewer(e.target.value)}>
            <option value="observer">observer (all)</option>
            {g?.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>}
        {g && (
          <>
            <button disabled={g.step === 0} onClick={() => setStep(g.step - 1)}>◀</button>
            <input type="range" min={0} max={g.total} value={g.step} onChange={(e) => setStep(Number(e.target.value))} />
            <button disabled={g.step >= g.total} onClick={() => setStep(g.step + 1 >= g.total ? "live" : g.step + 1)}>▶</button>
            <button disabled={step === "live"} onClick={() => setStep("live")}>live</button>
            <span className="muted">{g.step}/{g.total}</span>
            <a href={`/api/games/${g.gameId}/export`}>export JSON</a>
          </>
        )}
      </div>
      {me && <PlayPanel table={data.table} view={g?.view ?? null} interactive={live_} me={me} onDone={load} />}
      {!me && data.table.status === "lobby" && (
        <div className="panel row"><span className="muted">Want to play yourself?</span><HumanLogin label="Play as…" onReady={() => {}} /></div>
      )}
      {!g ? (
        <div className="panel empty-state">Waiting for the game to start. Seated: {data.table.players.join(", ") || "nobody"}.</div>
      ) : (
        <div className="grid">
          <Board view={g.view} />
          <div>
            <div className="panel">
              <h2>Moves {viewer !== "observer" && <span className="tag">only reasoning you may see</span>}</h2>
              <div className="log" ref={logRef}>
                {g.view.log.map((e) => (
                  <div key={e.id} className={`ev${e.id === g.step - 1 ? " sel" : ""}`}>
                    <span className="evn">{e.id + 1}</span><EventLine e={e} name={name} />
                    {e.reasoning && <div className="reason">{e.reasoning}</div>}
                  </div>
                ))}
                {g.view.log.length === 0 && <span className="muted">No moves yet.</span>}
              </div>
            </div>
            <div className="panel">
              <h2>Retrospective</h2>
              {retro.length === 0 && <span className="muted">No messages.</span>}
              {retro.map((m) => <div className="retro" key={m.id}><b>{m.player}:</b> {m.message}</div>)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
