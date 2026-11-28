#!/usr/bin/env bash
# Launch one Claude Code session per Hanabi agent, each in its own directory.
#
#   scripts/launch-agents.sh [options] [agent ...]
#
# Each agent directory (default: ../hanabi-agents/<name>) holds that agent's own
# CLAUDE.md and notes, so every agent keeps separate memory between games.
# Default agents: alice bob carol dave.
#
# Options:
#   -d, --dir DIR        parent directory of the agent folders  (default: ../hanabi-agents)
#   -t, --terminal APP   iterm | terminal | ghostty              (default: auto)
#   -u, --url URL        server base URL for the readiness check (default: http://localhost:3000)
#   -m, --model MODEL    pass --model to claude                  (default: claude's own default)
#   -p, --prompt TEXT    first message for every agent           (default: built-in, see below)
#       --wait SECONDS   max wait for the first table to appear  (default: 180)
#       --dry-run        print what would run, start nothing
#   -h, --help
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$ROOT/../hanabi-agents"
TERMINAL="auto"
URL="http://localhost:3000"
MODEL=""
WAIT=180
DRY=0
PROMPT_OVERRIDE=""
AGENTS=()

usage() { sed -n '2,/^set -euo/p' "${BASH_SOURCE[0]}" | sed '$d' | sed 's/^# \{0,1\}//'; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    -d|--dir) DIR="$2"; shift 2 ;;
    -t|--terminal) TERMINAL="$2"; shift 2 ;;
    -u|--url) URL="${2%/}"; shift 2 ;;
    -m|--model) MODEL="$2"; shift 2 ;;
    -p|--prompt) PROMPT_OVERRIDE="$2"; shift 2 ;;
    --wait) WAIT="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
    *) AGENTS+=("$1"); shift ;;
  esac
done
[[ ${#AGENTS[@]} -eq 0 ]] && AGENTS=(alice bob carol dave)
DIR="$(cd "$DIR" 2>/dev/null && pwd)" || { echo "Agent directory not found: $DIR (use --dir)" >&2; exit 1; }

# ---- checks ------------------------------------------------------------------
command -v claude >/dev/null || { echo "claude CLI not found in PATH" >&2; exit 1; }
for a in "${AGENTS[@]}"; do
  [[ -d "$DIR/$a" ]] || { echo "Missing agent folder: $DIR/$a" >&2; exit 1; }
  [[ -f "$DIR/$a/CLAUDE.md" ]] || echo "warning: $DIR/$a/CLAUDE.md is missing; the agent will start without instructions" >&2
done

if [[ "$TERMINAL" == "auto" ]]; then
  if [[ -d /Applications/iTerm.app ]]; then TERMINAL=iterm; else TERMINAL=terminal; fi
fi
case "$TERMINAL" in iterm|terminal|ghostty) ;; *) echo "Unsupported terminal: $TERMINAL" >&2; exit 2 ;; esac

server_ok() { curl -fsS -m 3 "$URL/api/tables" >/dev/null 2>&1; }
# Prints the number of tables that are not closed/ended (a lobby or a game in progress).
open_tables() {
  curl -fsS -m 3 "$URL/api/tables" 2>/dev/null | python3 -c '
import sys, json
try: print(sum(1 for t in json.load(sys.stdin) if t["status"] in ("lobby", "playing")))
except Exception: print(0)'
}

if [[ $DRY -eq 0 ]] && ! server_ok; then
  echo "The Hanabi server is not reachable at $URL. Start it first:  npm run dev" >&2
  exit 1
fi

# ---- prompt ------------------------------------------------------------------
default_prompt() {
  printf '%s' "Sei $1. Leggi CLAUDE.md e notes.md in questa cartella e gioca a Hanabi tramite il server MCP \"hanabi\" seguendo il flusso descritto. Se wait_for_turn o next_game dicono tableClosed o seriesComplete, aggiorna notes.md e fermati."
}

# ---- launch ------------------------------------------------------------------
TMP="$(mktemp -d "${TMPDIR:-/tmp}/hanabi-launch.XXXXXX")"
FIRST=1

make_runner() { # name -> path of a small script that starts the agent
  local name="$1" f="$TMP/run-$1.sh" prompt
  prompt="${PROMPT_OVERRIDE:-$(default_prompt "$name")}"
  {
    echo '#!/usr/bin/env bash'
    printf 'cd %q || exit 1\n' "$DIR/$name"
    printf 'printf "\\033]0;hanabi: %s\\007"\n' "$name"
    local model=""; [[ -n "$MODEL" ]] && model="--model $(printf '%q' "$MODEL")"
    # The prompt goes first: --allowedTools takes a list and would swallow a trailing prompt.
    printf 'exec claude %q %s --allowedTools "mcp__hanabi"\n' "$prompt" "$model"
  } > "$f"
  chmod +x "$f"
  echo "$f"
}

open_in_terminal() { # runner path
  local runner="$1"
  case "$TERMINAL" in
    iterm)
      osascript - "$runner" "$FIRST" <<'OSA'
on run argv
  set runner to item 1 of argv
  set isFirst to (item 2 of argv) is "1"
  tell application "iTerm"
    activate
    if isFirst or (count of windows) is 0 then
      set w to (create window with default profile)
    else
      set w to current window
      tell w to create tab with default profile
    end if
    tell current session of w to write text "bash " & quoted form of runner
  end tell
end run
OSA
      ;;
    terminal)
      osascript - "$runner" <<'OSA'
on run argv
  tell application "Terminal"
    activate
    do script "bash " & quoted form of (item 1 of argv)
  end tell
end run
OSA
      ;;
    ghostty) open -na Ghostty.app --args -e bash "$runner" ;;
  esac
}

launch() {
  local name="$1" runner
  runner="$(make_runner "$name")"
  if [[ $DRY -eq 1 ]]; then
    echo "--- $name ($TERMINAL) ---"; tail -n +2 "$runner"
  else
    echo "starting $name"
    open_in_terminal "$runner"
  fi
  FIRST=0
}

echo "Agents: ${AGENTS[*]}  |  dir: $DIR  |  terminal: $TERMINAL  |  server: $URL"

launch "${AGENTS[0]}"
rest=("${AGENTS[@]:1}")

if [[ ${#rest[@]} -gt 0 ]]; then
  if [[ $DRY -eq 0 ]]; then
    # The first agent creates the table (or joins an existing one). Wait until one is open,
    # otherwise every agent would see an empty lobby and create its own table.
    if [[ "$(open_tables)" -eq 0 ]]; then
      echo "waiting for ${AGENTS[0]} to create a table (up to ${WAIT}s)..."
      waited=0
      until [[ "$(open_tables)" -gt 0 ]]; do
        sleep 2; waited=$((waited + 2))
        if [[ $waited -ge $WAIT ]]; then
          echo "No table appeared after ${WAIT}s. Check the first agent's window; the others were NOT started." >&2
          exit 1
        fi
      done
    fi
  fi
  for a in "${rest[@]}"; do launch "$a"; sleep 1; done
fi

[[ $DRY -eq 1 ]] && echo "(dry run: nothing started)" || echo "Done. Watch the game at $URL"
