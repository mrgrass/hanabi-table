/** Smoke test: N random bots play GAMES games through the real MCP HTTP endpoint. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const URL_ = process.env.MCP_URL ?? "http://localhost:3000/api/mcp";
const N = Number(process.argv[2] ?? 3);
const GAMES = Number(process.argv[3] ?? 2);

async function client() {
  const c = new Client({ name: "bot", version: "0" });
  await c.connect(new StreamableHTTPClientTransport(new URL(URL_)));
  return c;
}
async function call(c: Client, name: string, args: Record<string, unknown>) {
  const r = (await c.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  const t = r.content[0].text;
  if (r.isError) throw new Error(t);
  return JSON.parse(t);
}
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

async function bot(i: number, tableId: string | null, onTable: (id: string) => void, tablePromise: Promise<string>) {
  const c = await client();
  const { token, playerId } = await call(c, "register_player", { name: `bot${i}-${Date.now()}` });
  let id: string;
  if (i === 0) {
    id = (await call(c, "create_table", { token, name: "bots", seed: "smoke" })).id;
    onTable(id);
  } else {
    id = await tablePromise;
    await call(c, "join_table", { token, tableId: id });
  }
  const scores: number[] = [];
  for (let g = 1; g <= GAMES; g++) {
    if (i === 0) {
      while ((await call(c, "list_tables", { token })).find((t: any) => t.id === id).players.length < N) await new Promise((r) => setTimeout(r, 100));
      await call(c, g === 1 ? "start_game" : "next_game", { token, tableId: id });
    }
    for (;;) {
      let w;
      try { w = await call(c, "wait_for_turn", { token, tableId: id, timeoutSeconds: 5 }); }
      catch (e) { if (/not started/.test(String(e))) { await new Promise((r) => setTimeout(r, 100)); continue; } throw e; }
      if (w.gameOver) { scores.push(w.state.score); break; }
      if (!w.yourTurn) continue;
      const s = w.state;
      const myHand = s.players.find((p: any) => p.id === playerId).hand;
      for (let tries = 0; tries < 40; tries++) {
        const kind = pick(["hint", "hint", "play", "discard"]);
        try {
          if (kind === "hint") {
            const t = pick(s.players.filter((p: any) => p.id !== playerId)) as any;
            const card = pick(t.hand as any[]).card;
            await call(c, "give_hint", { token, tableId: id, target: t.id, ...(Math.random() < 0.5 ? { color: card.color } : { rank: card.rank }), reasoning: "random hint" });
          } else {
            await call(c, kind === "play" ? "play_card" : "discard_card", { token, tableId: id, index: Math.floor(Math.random() * myHand.length), reasoning: "random " + kind });
          }
          break;
        } catch { /* illegal move, retry */ }
      }
    }
    // wait for game N+1 to exist before looping (only seat 0 starts it)
    if (g < GAMES) {
      await call(c, "post_retro", { token, tableId: id, message: `bot${i} says gg ${g}` });
      if (i !== 0) await new Promise((r) => setTimeout(r, 500));
    }
  }
  await c.close();
  return scores;
}

let resolveTable!: (id: string) => void;
const tablePromise = new Promise<string>((r) => (resolveTable = r));
const results = await Promise.all(Array.from({ length: N }, (_, i) => bot(i, null, resolveTable, tablePromise)));
console.log("scores per bot (should match):", JSON.stringify(results));
