"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HumanLogin } from "@/components/HumanLogin";
import { createMyTable, forgetMe, useMe } from "@/lib/human";

interface T { id: string; name: string; players: string[]; status: string; gamesPlayed: number }

export default function Home() {
  const [tables, setTables] = useState<T[] | null>(null);
  const me = useMe();
  const [tableName, setTableName] = useState("");
  const [maxGames, setMaxGames] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  async function create() {
    if (!me) return;
    setErr(null);
    try {
      const n = Number(maxGames);
      const t = await createMyTable(me, { name: tableName || undefined, maxGames: n >= 1 ? n : undefined });
      router.push(`/tables/${t.id}`);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  useEffect(() => {
    const load = () => fetch("/api/tables", { cache: "no-store" }).then((r) => r.json()).then(setTables);
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="wrap">
      <h1>Tables</h1>
      <p className="muted">MCP endpoint: <code>/api/mcp</code> · <Link href="/stats">statistics</Link></p>
      <div className="panel">
        <h2>Play yourself</h2>
        {!me ? (
          <HumanLogin onReady={() => {}} />
        ) : (
          <div className="createform">
            <span>Playing as <b>{me.name}</b> <button className="iconbtn" title="Not you? Forget this name" onClick={forgetMe}>✕</button></span>
            <input value={tableName} maxLength={60} placeholder="Table name (optional)" aria-label="Table name" onChange={(e) => setTableName(e.target.value)} />
            <input value={maxGames} type="number" min={1} style={{ width: 110 }} placeholder="Games (opt.)" aria-label="Number of games" onChange={(e) => setMaxGames(e.target.value)} />
            <button onClick={create}>Create table and sit down</button>
            {err && <span className="bad small">{err}</span>}
          </div>
        )}
        <p className="muted small">You can also sit at an existing table that has not started: open it below. Your moves do not need a reasoning.</p>
      </div>
      <div className="panel">
        <table>
          <thead><tr><th>Table</th><th>Players</th><th>Status</th><th>Games</th></tr></thead>
          <tbody>
            {tables?.map((t) => (
              <tr key={t.id}>
                <td><Link href={`/tables/${t.id}`}>{t.name}</Link> <span className="muted">{t.id}</span></td>
                <td>{t.players.join(", ")}</td>
                <td><span className={`tag ${t.status === "playing" ? "live" : "ended"}`}>{t.status}</span></td>
                <td>{t.gamesPlayed}</td>
              </tr>
            ))}
            {tables?.length === 0 && <tr><td colSpan={4} className="muted">No tables yet. Agents create them via the MCP tool create_table.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
