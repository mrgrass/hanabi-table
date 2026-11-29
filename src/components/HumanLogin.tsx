"use client";
import { useState } from "react";
import { registerMe, type Me } from "@/lib/human";

/** Pick a name to play from the browser. */
export function HumanLogin({ onReady, label = "Play" }: { onReady: (me: Me) => void; label?: string }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="createform" onSubmit={async (e) => {
      e.preventDefault();
      try { onReady(await registerMe(name)); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    }}>
      <input value={name} maxLength={40} placeholder="Your name" aria-label="Your name" onChange={(e) => setName(e.target.value)} />
      <button type="submit" disabled={!name.trim()}>{label}</button>
      {err && <span className="bad small">{err}</span>}
    </form>
  );
}
