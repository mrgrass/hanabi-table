"use client";
import { useMemo, useSyncExternalStore } from "react";
// A person playing from the browser is a normal player with a token kept in localStorage.

export interface Me { playerId: string; token: string; name: string }
const KEY = "hanabi.human";

export function getMe(): Me | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; }
}
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
export const forgetMe = () => { localStorage.removeItem(KEY); notify(); };

/** The stored identity (null on the server and before sign-in). Updates when it changes. */
export function useMe(): Me | null {
  const raw = useSyncExternalStore(
    (cb) => { listeners.add(cb); window.addEventListener("storage", cb); return () => { listeners.delete(cb); window.removeEventListener("storage", cb); }; },
    () => localStorage.getItem(KEY),
    () => null,
  );
  return useMemo(() => { try { return raw ? (JSON.parse(raw) as Me) : null; } catch { return null; } }, [raw]);
}

async function call<T>(url: string, body: unknown, token?: string): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) {
    if (j.code === "unauthorized") forgetMe(); // e.g. the database was reset
    throw new Error(j.error ?? "Request failed");
  }
  return j as T;
}

export async function registerMe(name: string): Promise<Me> {
  const r = await call<{ playerId: string; token: string; name: string }>("/api/players", { name });
  localStorage.setItem(KEY, JSON.stringify(r));
  notify();
  return r;
}

export const createMyTable = (me: Me, body: { name?: string; maxGames?: number }) => call<{ id: string }>("/api/tables", body, me.token);
export const playOp = (me: Me, tableId: string, body: Record<string, unknown>) => call<unknown>(`/api/tables/${tableId}/play`, body, me.token);
