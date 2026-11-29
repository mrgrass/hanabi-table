import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { db } from "@/store/db";
import { applyAction, newGame, score } from "@/engine/game";
import { projectState, type StateView, type Viewer } from "@/engine/view";
import type { Action, GameConfig, GameState, PlayerInfo } from "@/engine/types";

export class TableError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

interface Runtime {
  bus: EventEmitter;
  games: Map<number, GameState>;
  cursors: Map<string, number>;
}
const g = globalThis as unknown as { __hanabiRt?: Runtime };
function rt(): Runtime {
  if (!g.__hanabiRt) {
    const bus = new EventEmitter();
    bus.setMaxListeners(0);
    g.__hanabiRt = { bus, games: new Map(), cursors: new Map() };
  }
  return g.__hanabiRt;
}
export const bus = () => rt().bus;

const rid = (n = 4) => randomBytes(n).toString("hex");

// ---------- players ----------
export interface Player { id: string; name: string; human?: boolean }

interface PlayerRow { id: string; name: string; human: number }
const toPlayer = (r: PlayerRow): Player => (r.human ? { id: r.id, name: r.name, human: true } : { id: r.id, name: r.name });

/** `human` marks a person playing from the web app: their moves do not require a reasoning. */
export function registerPlayer(name: string, human = false): { playerId: string; token: string; name: string } {
  name = name.trim();
  if (!name || name.length > 40) throw new TableError("bad_name", "Name must be 1-40 characters.");
  if (db().prepare("SELECT 1 FROM players WHERE name = ?").get(name)) {
    throw new TableError("name_taken", `Name "${name}" is already registered.`);
  }
  const id = "p_" + rid(3);
  const token = rid(16);
  db().prepare("INSERT INTO players (id, name, token, created, human) VALUES (?,?,?,?,?)").run(id, name, token, Date.now(), human ? 1 : 0);
  return { playerId: id, token, name };
}

export function authenticate(token: string | undefined): Player {
  const row = token
    ? (db().prepare("SELECT id, name, human FROM players WHERE token = ?").get(token) as PlayerRow | undefined)
    : undefined;
  if (!row) throw new TableError("unauthorized", "Missing or invalid player token.");
  return toPlayer(row);
}

// ---------- tables ----------
interface TableRow { id: string; name: string; config: string; seed: string | null; created: number; max_games: number | null; closed: number }

function tableRow(id: string): TableRow {
  const t = db().prepare("SELECT * FROM tables WHERE id = ?").get(id) as TableRow | undefined;
  if (!t) throw new TableError("no_such_table", `Table ${id} not found.`);
  return t;
}

export function seatedPlayers(tableId: string): Player[] {
  return (db()
    .prepare("SELECT p.id, p.name, p.human FROM table_players tp JOIN players p ON p.id = tp.player_id WHERE tp.table_id = ? ORDER BY tp.seat")
    .all(tableId) as PlayerRow[]).map(toPlayer);
}

function latestGameRow(tableId: string) {
  return db().prepare("SELECT * FROM games WHERE table_id = ? ORDER BY number DESC LIMIT 1").get(tableId) as
    | { id: number; number: number; config: string; players: string }
    | undefined;
}

export function createTable(creator: Player, name: string | undefined, config: Partial<GameConfig> = {}, seed?: string, maxGames?: number) {
  const id = "t_" + rid(3);
  const { seed: _ignored, ...cfg } = config;
  db().prepare("INSERT INTO tables (id, name, config, seed, created, max_games) VALUES (?,?,?,?,?,?)").run(
    id, name?.trim() || `Table ${id}`, JSON.stringify(cfg), seed ?? null, Date.now(), maxGames ?? null,
  );
  joinTable(creator, id);
  return tableSummary(id);
}

export function joinTable(player: Player, tableId: string) {
  assertOpen(tableId);
  const seated = seatedPlayers(tableId);
  if (seated.some((p) => p.id === player.id)) return tableSummary(tableId);
  const last = latestGameRow(tableId);
  if (last) throw new TableError("table_started", "The table already has games; seats are fixed.");
  if (seated.length >= 5) throw new TableError("table_full", "A table seats at most 5 players.");
  db().prepare("INSERT INTO table_players (table_id, player_id, seat) VALUES (?,?,?)").run(tableId, player.id, seated.length);
  rt().bus.emit("table:" + tableId);
  return tableSummary(tableId);
}

export function tableSummary(tableId: string) {
  const t = tableRow(tableId);
  const last = latestGameRow(tableId);
  let status: "lobby" | "playing" | "ended" | "closed" = "lobby";
  let gameId: number | null = null;
  if (last) {
    gameId = last.id;
    status = loadGame(last.id).status === "ended" ? "ended" : "playing";
  }
  const gamesPlayed = (db().prepare("SELECT COUNT(*) c FROM games WHERE table_id = ?").get(tableId) as { c: number }).c;
  const seriesComplete = t.max_games !== null && gamesPlayed >= t.max_games && status === "ended";
  if (t.closed) status = "closed";
  return {
    id: t.id,
    name: t.name,
    players: seatedPlayers(tableId).map((p) => p.name),
    seats: seatedPlayers(tableId).map((p) => ({ id: p.id, name: p.name, human: !!p.human })),
    status,
    gamesPlayed,
    maxGames: t.max_games,
    seriesComplete,
    closed: t.closed === 1,
    currentGameId: gameId,
    config: JSON.parse(t.config) as Partial<GameConfig>,
  };
}

export function listTables() {
  return (db().prepare("SELECT id FROM tables ORDER BY created DESC").all() as { id: string }[]).map((r) => tableSummary(r.id));
}

export function assertOpen(tableId: string) {
  if (tableRow(tableId).closed) throw new TableError("table_closed", "This table has been closed by the organizer. Stop playing; the experiment is over.");
}

/** Hard stop from the organizer (webapp). All mutating MCP calls are refused afterwards. */
export function closeTable(tableId: string) {
  tableRow(tableId);
  db().prepare("UPDATE tables SET closed = 1 WHERE id = ?").run(tableId);
  rt().bus.emit("table:" + tableId);
  return tableSummary(tableId);
}

/** Organizer action (webapp): rename a table. */
export function renameTable(tableId: string, name: string) {
  tableRow(tableId);
  name = name.trim();
  if (!name || name.length > 60) throw new TableError("bad_name", "Table name must be 1-60 characters.");
  db().prepare("UPDATE tables SET name = ? WHERE id = ?").run(name, tableId);
  rt().bus.emit("table:" + tableId);
  return tableSummary(tableId);
}

// ---------- games ----------
function loadGame(gameId: number): GameState {
  const cached = rt().games.get(gameId);
  if (cached) return cached;
  const row = db().prepare("SELECT * FROM games WHERE id = ?").get(gameId) as
    | { config: string; players: string }
    | undefined;
  if (!row) throw new TableError("no_such_game", `Game ${gameId} not found.`);
  let state = newGame(JSON.parse(row.players) as PlayerInfo[], JSON.parse(row.config));
  const actions = db().prepare("SELECT action FROM events WHERE game_id = ? ORDER BY seq").all(gameId) as { action: string }[];
  for (const a of actions) {
    const act = JSON.parse(a.action) as { player: string; action: Action };
    const r = applyAction(state, act.player, act.action);
    if (!r.ok) throw new Error(`Corrupt event log for game ${gameId}: ${r.error.message}`);
    state = r.state;
  }
  rt().games.set(gameId, state);
  return state;
}

export function getGameState(gameId: number): GameState {
  return loadGame(gameId);
}

function startNewGame(tableId: string): number {
  const t = tableRow(tableId);
  const players = seatedPlayers(tableId);
  if (players.length < 2 || players.length > 5) {
    throw new TableError("bad_player_count", "A game needs 2-5 seated players.");
  }
  const number = ((latestGameRow(tableId)?.number) ?? 0) + 1;
  const cfg: Partial<GameConfig> = JSON.parse(t.config);
  cfg.seed = t.seed ? `${t.seed}-${number}` : rid(6);
  const state = newGame(players, cfg);
  const info = db()
    .prepare("INSERT INTO games (table_id, number, config, players, created) VALUES (?,?,?,?,?)")
    .run(tableId, number, JSON.stringify(state.config), JSON.stringify(players), Date.now());
  const id = Number(info.lastInsertRowid);
  rt().games.set(id, state);
  rt().bus.emit("table:" + tableId);
  return id;
}

export function startGame(player: Player, tableId: string) {
  assertOpen(tableId);
  requireSeated(player, tableId);
  if (latestGameRow(tableId)) throw new TableError("already_started", "Game already started. Use next_game after it ends.");
  startNewGame(tableId);
  return tableSummary(tableId);
}

export function nextGame(player: Player, tableId: string) {
  assertOpen(tableId);
  requireSeated(player, tableId);
  const last = latestGameRow(tableId);
  if (!last) throw new TableError("not_started", "Use start_game first.");
  if (loadGame(last.id).status !== "ended") throw new TableError("game_in_progress", "The current game is not over.");
  const max = tableRow(tableId).max_games;
  if (max !== null && last.number >= max) {
    throw new TableError("series_complete", `The series of ${max} games is complete. Do not start another game; you may still use post_retro/get_retro.`);
  }
  startNewGame(tableId);
  return tableSummary(tableId);
}

function requireSeated(player: Player, tableId: string) {
  tableRow(tableId);
  if (!seatedPlayers(tableId).some((p) => p.id === player.id)) {
    throw new TableError("not_seated", "You are not seated at this table.");
  }
}

function currentGame(player: Player, tableId: string): { id: number; state: GameState } {
  requireSeated(player, tableId);
  const last = latestGameRow(tableId);
  if (!last) throw new TableError("not_started", "The game has not started yet.");
  return { id: last.id, state: loadGame(last.id) };
}

export function act(player: Player, tableId: string, action: Action) {
  assertOpen(tableId);
  const { id, state } = currentGame(player, tableId);
  const r = applyAction(state, player.id, action);
  if (!r.ok) throw new TableError(r.error.code, r.error.message);
  db().prepare("INSERT INTO events (game_id, seq, action, ts) VALUES (?,?,?,?)").run(
    id, r.event.id, JSON.stringify({ player: player.id, action }), Date.now(),
  );
  rt().games.set(id, r.state);
  rt().bus.emit("table:" + tableId);
  return { event: publicEvent(r.state, player.id, r.event.id), view: stateFor(r.state, player.id) };
}

function publicEvent(state: GameState, viewer: Viewer, eventId: number) {
  return projectState(state, viewer).log[eventId];
}

/** State without the (potentially long) log. */
function stateFor(state: GameState, viewer: Viewer) {
  const { log, ...rest } = projectState(state, viewer);
  return { ...rest, lastEventId: log.length - 1 };
}

export function getState(player: Player, tableId: string) {
  const { state } = currentGame(player, tableId);
  return stateFor(state, player.id);
}

export function getHistory(player: Player, tableId: string, sinceEventId = -1) {
  const { state } = currentGame(player, tableId);
  return projectState(state, player.id).log.filter((e) => e.id > sinceEventId);
}

export async function waitForTurn(player: Player, tableId: string, timeoutSec = 50) {
  const timeoutMs = Math.min(Math.max(timeoutSec, 1), 120) * 1000;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (tableRow(tableId).closed) {
      return {
        yourTurn: false, gameOver: true, timedOut: false, tableClosed: true, seriesComplete: true,
        message: "The table was closed by the organizer. Stop playing now.",
        newEvents: [], state: null,
      };
    }
    const { id, state } = currentGame(player, tableId);
    const mine = state.status === "playing" && state.players[state.current].id === player.id;
    if (mine || state.status === "ended" || Date.now() >= deadline) {
      const key = `${id}:${player.id}`;
      const since = rt().cursors.get(key) ?? -1;
      const view = projectState(state, player.id);
      rt().cursors.set(key, view.log.length - 1);
      const { log, ...rest } = view;
      const sum = tableSummary(tableId);
      const over = state.status === "ended";
      return {
        yourTurn: mine,
        gameOver: over,
        timedOut: !mine && !over,
        tableClosed: false,
        seriesComplete: sum.seriesComplete,
        gameNumber: sum.gamesPlayed,
        maxGames: sum.maxGames,
        message: sum.seriesComplete ? "Series complete: no more games. You may post_retro, then stop." : undefined,
        newEvents: log.filter((e) => e.id > since),
        state: { ...rest, lastEventId: log.length - 1 },
      };
    }
    await new Promise<void>((resolve) => {
      const ev = "table:" + tableId;
      const done = () => { clearTimeout(timer); rt().bus.off(ev, done); resolve(); };
      const timer = setTimeout(done, Math.max(deadline - Date.now(), 0));
      rt().bus.on(ev, done);
    });
  }
}

// ---------- retrospective chat ----------
export function postRetro(player: Player, tableId: string, message: string) {
  assertOpen(tableId);
  const { id, state } = currentGame(player, tableId);
  if (state.status !== "ended") {
    throw new TableError("retro_closed", "Retrospective chat is only open after a game has ended. During play, only hints may communicate.");
  }
  message = message.trim();
  if (!message || message.length > 4000) throw new TableError("bad_message", "Message must be 1-4000 characters.");
  db().prepare("INSERT INTO retro (table_id, game_id, player_id, message, ts) VALUES (?,?,?,?,?)").run(tableId, id, player.id, message, Date.now());
  rt().bus.emit("table:" + tableId);
  return { ok: true };
}

export function getRetro(player: Player, tableId: string, sinceId = 0) {
  requireSeated(player, tableId);
  return retroMessages(tableId, sinceId);
}

export function retroMessages(tableId: string, sinceId = 0) {
  return db()
    .prepare("SELECT r.id, r.game_id AS gameId, p.name AS player, r.message, r.ts FROM retro r JOIN players p ON p.id = r.player_id WHERE r.table_id = ? AND r.id > ? ORDER BY r.id")
    .all(tableId, sinceId);
}

// ---------- observer ----------
export function observerView(tableId: string, gameId?: number) {
  const t = tableRow(tableId);
  const gid = gameId ?? latestGameRow(tableId)?.id;
  if (gid === undefined) return { table: tableSummary(tableId), view: null };
  return { table: tableSummary(t.id), gameId: gid, view: projectState(loadGame(gid), "observer") };
}

// ---------- webapp / analysis (read-only, observer side) ----------
interface GameRow { id: number; table_id: string; number: number; config: string; players: string; created: number }

function gameRow(gameId: number): GameRow {
  const r = db().prepare("SELECT * FROM games WHERE id = ?").get(gameId) as GameRow | undefined;
  if (!r) throw new TableError("no_such_game", `Game ${gameId} not found.`);
  return r;
}

export function gameStats(gameId: number) {
  const row = gameRow(gameId);
  const s = loadGame(gameId);
  const count = (t: string) => s.log.filter((e) => e.type === t).length;
  return {
    gameId,
    tableId: row.table_id,
    number: row.number,
    players: s.players.length,
    status: s.status,
    endReason: s.endReason,
    score: score(s),
    rawScore: Object.values(s.piles).reduce((a, b) => a + b, 0),
    strikes: s.strikes,
    turns: s.turn,
    hints: count("hint"),
    plays: count("play"),
    discards: count("discard"),
    hintsLeft: s.hints,
    created: row.created,
  };
}

export function gamesOf(tableId: string) {
  tableRow(tableId);
  return (db().prepare("SELECT id FROM games WHERE table_id = ? ORDER BY number").all(tableId) as { id: number }[]).map((r) => gameStats(r.id));
}

export function allGameStats() {
  return (db().prepare("SELECT id FROM games ORDER BY id").all() as { id: number }[]).map((r) => gameStats(r.id));
}

/** View of a game as `viewer`, optionally rewound to `step` events. Includes the full log. */
export function replayView(gameId: number, viewer: Viewer, step?: number) {
  const row = gameRow(gameId);
  const actions = db().prepare("SELECT action FROM events WHERE game_id = ? ORDER BY seq").all(gameId) as { action: string }[];
  const total = actions.length;
  const k = step === undefined ? total : Math.max(0, Math.min(step, total));
  let state: GameState;
  if (k === total) state = loadGame(gameId);
  else {
    state = newGame(JSON.parse(row.players) as PlayerInfo[], JSON.parse(row.config));
    for (let i = 0; i < k; i++) {
      const a = JSON.parse(actions[i].action) as { player: string; action: Action };
      const r = applyAction(state, a.player, a.action);
      if (!r.ok) throw new Error("corrupt log");
      state = r.state;
    }
  }
  return { gameId, total, step: k, players: state.players, view: projectState(state, viewer) };
}

export function exportGame(gameId: number) {
  const row = gameRow(gameId);
  const state = loadGame(gameId);
  return {
    gameId,
    tableId: row.table_id,
    number: row.number,
    config: JSON.parse(row.config),
    players: state.players,
    stats: gameStats(gameId),
    events: state.log, // includes reasoning: observer/analysis only
    retro: retroMessages(row.table_id).filter((m) => (m as { gameId: number }).gameId === gameId),
  };
}
