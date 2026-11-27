"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

interface T { id: string; name: string; players: string[]; status: string; gamesPlayed: number }

export default function Home() {
  const [tables, setTables] = useState<T[] | null>(null);
  useEffect(() => {
    const load = () => fetch("/api/tables", { cache: "no-store" }).then((r) => r.json()).then(setTables);
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="wrap">
      <h1>Hanabi Table</h1>
      <p className="muted">MCP endpoint: <code>/api/mcp</code> · <Link href="/stats">statistics</Link></p>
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
