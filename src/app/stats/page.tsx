"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

interface S { gameId: number; tableId: string; number: number; players: number; status: string; endReason: string | null; score: number; rawScore: number; strikes: number; turns: number; hints: number; plays: number; discards: number }

const PALETTE = ["#2f5d8a", "#d64545", "#3f9b5b", "#e0b02a", "#8a4fb0", "#d98324"];

function Chart({ series }: { series: { id: string; pts: { x: number; y: number }[] }[] }) {
  const W = 700, H = 220, P = 30;
  const maxX = Math.max(1, ...series.flatMap((s) => s.pts.map((p) => p.x)));
  const sx = (x: number) => P + ((x - 1) / Math.max(1, maxX - 1)) * (W - 2 * P);
  const sy = (y: number) => H - P - (y / 25) * (H - 2 * P);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Score per game">
      {[0, 5, 10, 15, 20, 25].map((y) => <g key={y}><line x1={P} x2={W - P} y1={sy(y)} y2={sy(y)} stroke="var(--line)" /><text x={4} y={sy(y) + 4} fontSize="10" fill="var(--muted)">{y}</text></g>)}
      {series.map((s, i) => (
        <g key={s.id} stroke={PALETTE[i % PALETTE.length]} fill={PALETTE[i % PALETTE.length]}>
          <polyline fill="none" strokeWidth="2" points={s.pts.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")} />
          {s.pts.map((p) => <circle key={p.x} cx={sx(p.x)} cy={sy(p.y)} r="3" stroke="none" />)}
        </g>
      ))}
      <text x={W / 2} y={H - 6} fontSize="10" textAnchor="middle" fill="var(--muted)">game number</text>
    </svg>
  );
}

export default function Stats() {
  const [rows, setRows] = useState<S[] | null>(null);
  useEffect(() => { fetch("/api/stats", { cache: "no-store" }).then((r) => r.json()).then(setRows); }, []);
  const ended = useMemo(() => (rows ?? []).filter((r) => r.status === "ended"), [rows]);
  const byTable = useMemo(() => {
    const m = new Map<string, S[]>();
    ended.forEach((r) => m.set(r.tableId, [...(m.get(r.tableId) ?? []), r]));
    return m;
  }, [ended]);
  const series = [...byTable.entries()].map(([id, rs]) => ({ id, pts: rs.map((r) => ({ x: r.number, y: r.score })) }));
  if (!rows) return <div className="wrap">Loading…</div>;
  return (
    <div className="wrap">
      <p><Link href="/">← tables</Link></p>
      <h1>Statistics</h1>
      <div className="panel">
        <h2>Score per game (one line per table)</h2>
        <Chart series={series} />
        <div className="row">{series.map((s, i) => <span key={s.id}><span className="tok" style={{ background: PALETTE[i % PALETTE.length], display: "inline-block" }} /> {s.id}</span>)}</div>
      </div>
      <div className="panel">
        <h2>Games</h2>
        <table>
          <thead><tr><th>Table</th><th>#</th><th>Players</th><th>Status</th><th>Score</th><th>Strikes</th><th>Turns</th><th>Hints</th><th>Plays</th><th>Discards</th><th>End</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.gameId}>
                <td><Link href={`/tables/${r.tableId}`}>{r.tableId}</Link></td><td>{r.number}</td><td>{r.players}</td><td>{r.status}</td>
                <td><b>{r.score}</b>{r.score !== r.rawScore && <span className="muted"> ({r.rawScore})</span>}</td>
                <td>{r.strikes}</td><td>{r.turns}</td><td>{r.hints}</td><td>{r.plays}</td><td>{r.discards}</td><td>{r.endReason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
