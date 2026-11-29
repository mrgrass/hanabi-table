import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as svc from "@/table/service";
import { COLORS } from "@/engine/types";
import pkg from "../../package.json";

export const RULES = `HANABI — cooperative card game, 2-5 players, one shared score (max 25).
Deck: 50 cards, 5 colors (red, yellow, green, blue, white), ranks 1-5 (three 1s, two each of 2-4, one 5 per color).
You can SEE every other player's cards but NOT your own. Cards in a hand are indexed from 0 (oldest first; new cards are appended at the end).
Goal: build one pile per color in order 1,2,3,4,5. A card played out of order is a strike; 3 strikes end the game with score 0.
On your turn do exactly ONE of:
 - give_hint: tell another player ALL their cards of one color OR one rank. Costs 1 hint token (start with 8). Must touch at least one card.
 - play_card: play one of your cards onto its pile (right: pile grows; wrong: strike, card discarded). Completing a 5 gives back a hint token.
 - discard_card: discard a card and regain 1 hint token (not allowed at 8 tokens).
The game ends at 25 points, at max strikes, or one full round after the deck runs out. Score = sum of the pile heights.
No communication outside hints is allowed during the game. After a game ends you may talk with post_retro.
Every move requires a 'reasoning' text: it is saved for the observers and hidden from the other players.
The organizer can close a table at any time, or limit the series with maxGames: when wait_for_turn/next_game say tableClosed or series_complete, stop playing.
Workflow: register_player once (keep your token) -> create_table or join_table -> start_game -> loop { wait_for_turn; act } until gameOver -> post_retro / next_game.`;

const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });
const errText = (e: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: e instanceof svc.TableError ? `${e.code}: ${e.message}` : `internal_error: ${String(e)}` }],
});

/** Builds a fresh server per request (stateless transport). `headerToken` comes from Authorization. */
export function buildServer(headerToken?: string) {
  const server = new McpServer({ name: "hanabi-table", version: pkg.version });
  const token = z.string().optional().describe("Your player token from register_player (optional if sent as Bearer header).");
  const tableId = z.string().describe("Table id, e.g. t_ab12cd");
  const reasoning = z.string().describe("Why you make this move. Saved for observers, hidden from other players.");

  const wrap =
    <A extends { token?: string }>(fn: (p: svc.Player, a: A) => unknown | Promise<unknown>) =>
    async (a: A) => {
      try {
        return text(await fn(svc.authenticate(a.token ?? headerToken), a));
      } catch (e) {
        return errText(e);
      }
    };

  server.registerTool("get_rules", { description: "Rules of the game and the expected workflow." }, async () => ({
    content: [{ type: "text", text: RULES }],
  }));

  server.registerTool(
    "register_player",
    { description: "Register once with a unique name. Returns your secret token; store it and pass it to every other tool.", inputSchema: { name: z.string() } },
    async ({ name }) => {
      try { return text(svc.registerPlayer(name)); } catch (e) { return errText(e); }
    },
  );

  server.registerTool("list_tables", { description: "List all tables with status and seated players.", inputSchema: { token } },
    wrap((_p, _a: { token?: string }) => svc.listTables()));

  server.registerTool(
    "create_table",
    {
      description: "Create a table and sit at it. Optional seed makes every game's deck reproducible (game N uses seed-N).",
      inputSchema: {
        token,
        name: z.string().optional(),
        seed: z.string().optional(),
        maxGames: z.number().int().min(1).max(1000).optional().describe("Number of games in the series; after it next_game is refused."),
        maxHints: z.number().int().min(1).max(20).optional(),
        maxStrikes: z.number().int().min(1).max(10).optional(),
        handSize: z.number().int().min(2).max(7).optional(),
        revealReasoningAfterGame: z.boolean().optional(),
      },
    },
    wrap((p, a: { token?: string; name?: string; seed?: string; maxGames?: number; maxHints?: number; maxStrikes?: number; handSize?: number; revealReasoningAfterGame?: boolean }) => {
      const { token: _t, name, seed, maxGames, ...cfg } = a;
      return svc.createTable(p, name, Object.fromEntries(Object.entries(cfg).filter(([, v]) => v !== undefined)), seed, maxGames);
    }),
  );

  server.registerTool("join_table", { description: "Sit at an existing table that has not started yet.", inputSchema: { token, tableId } },
    wrap((p, a: { token?: string; tableId: string }) => svc.joinTable(p, a.tableId)));

  server.registerTool("start_game", { description: "Start the first game (2-5 seated players).", inputSchema: { token, tableId } },
    wrap((p, a: { token?: string; tableId: string }) => svc.startGame(p, a.tableId)));

  server.registerTool("next_game", { description: "After a game ended, start the next one with the same players.", inputSchema: { token, tableId } },
    wrap((p, a: { token?: string; tableId: string }) => svc.nextGame(p, a.tableId)));

  server.registerTool(
    "wait_for_turn",
    {
      description: "Blocks until it is your turn or the game ends (or timeout). Returns your view of the state and the events since your last call. If timedOut is true, just call it again. If tableClosed or seriesComplete is true, STOP: do not start further games.",
      inputSchema: { token, tableId, timeoutSeconds: z.number().int().min(1).max(120).optional() },
    },
    wrap((p, a: { token?: string; tableId: string; timeoutSeconds?: number }) => svc.waitForTurn(p, a.tableId, a.timeoutSeconds)),
  );

  server.registerTool("get_state", { description: "Your current view: others' hands, your hand's knowledge only, piles, discards, tokens.", inputSchema: { token, tableId } },
    wrap((p, a: { token?: string; tableId: string }) => svc.getState(p, a.tableId)));

  server.registerTool("get_history", { description: "Public event log (plus your own reasoning) after sinceEventId.", inputSchema: { token, tableId, sinceEventId: z.number().int().optional() } },
    wrap((p, a: { token?: string; tableId: string; sinceEventId?: number }) => svc.getHistory(p, a.tableId, a.sinceEventId)));

  server.registerTool(
    "give_hint",
    {
      description: "Hint another player about all their cards of a color OR a rank.",
      inputSchema: { token, tableId, target: z.string().describe("Target player id"), color: z.enum(COLORS).optional(), rank: z.number().int().min(1).max(5).optional(), reasoning },
    },
    wrap((p, a: { token?: string; tableId: string; target: string; color?: (typeof COLORS)[number]; rank?: number; reasoning: string }) => {
      if ((a.color === undefined) === (a.rank === undefined)) throw new svc.TableError("invalid_hint", "Provide exactly one of color or rank.");
      return svc.act(p, a.tableId, a.color !== undefined
        ? { type: "hint", target: a.target, kind: "color", value: a.color, reasoning: a.reasoning }
        : { type: "hint", target: a.target, kind: "rank", value: a.rank as 1 | 2 | 3 | 4 | 5, reasoning: a.reasoning });
    }),
  );

  server.registerTool("play_card", { description: "Play the card at index in your own hand.", inputSchema: { token, tableId, index: z.number().int().min(0), reasoning } },
    wrap((p, a: { token?: string; tableId: string; index: number; reasoning: string }) => svc.act(p, a.tableId, { type: "play", index: a.index, reasoning: a.reasoning })));

  server.registerTool("discard_card", { description: "Discard the card at index in your hand and regain a hint token.", inputSchema: { token, tableId, index: z.number().int().min(0), reasoning } },
    wrap((p, a: { token?: string; tableId: string; index: number; reasoning: string }) => svc.act(p, a.tableId, { type: "discard", index: a.index, reasoning: a.reasoning })));

  server.registerTool("post_retro", { description: "After a game ended: post a message to the team for the retrospective.", inputSchema: { token, tableId, message: z.string() } },
    wrap((p, a: { token?: string; tableId: string; message: string }) => svc.postRetro(p, a.tableId, a.message)));

  server.registerTool("get_retro", { description: "Read retrospective messages (optionally only those with id > sinceId).", inputSchema: { token, tableId, sinceId: z.number().int().optional() } },
    wrap((p, a: { token?: string; tableId: string; sinceId?: number }) => svc.getRetro(p, a.tableId, a.sinceId)));

  server.registerResource("rules", "hanabi://rules", { description: "Hanabi rules", mimeType: "text/plain" }, async (uri) => ({
    contents: [{ uri: uri.href, text: RULES }],
  }));

  return server;
}
