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
#   -t, --terminal APP   iterm | terminal | ghostty              (default: auto = ghostty if installed)
#                        Ghostty puts all agents in ONE window, split into a 2x2 grid of panes.
#   -u, --url URL        server base URL for the readiness check (default: http://localhost:3000)
#   -m, --model MODEL    pass --model to claude                  (default: claude-haiku-5-5)
#   -p, --prompt TEXT    first message for every agent           (default: built-in, see below)
#       --wait SECONDS   max wait for the first table to appear  (default: 180)
#       --dry-run        print what would run, start nothing
#   -h, --help
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$ROOT/../hanabi-agents"
TERMINAL="auto"
URL="http://localhost:3000"
MODEL="claude-haiku-5-5"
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
CLAUDE_BIN="$(command -v claude)" || { echo "claude CLI not found in PATH" >&2; exit 1; }
for a in "${AGENTS[@]}"; do
  [[ -d "$DIR/$a" ]] || { echo "Missing agent folder: $DIR/$a" >&2; exit 1; }
  [[ -f "$DIR/$a/CLAUDE.md" ]] || echo "warning: $DIR/$a/CLAUDE.md is missing; the agent will start without instructions" >&2
done

if [[ "$TERMINAL" == "auto" ]]; then
  if [[ -d /Applications/Ghostty.app ]]; then TERMINAL=ghostty
  elif [[ -d /Applications/iTerm.app ]]; then TERMINAL=iterm
  else TERMINAL=terminal; fi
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
SLOT=0

make_runner() { # name -> path of a small script that starts the agent
  local name="$1" f="$TMP/run-$1.sh" prompt
  prompt="${PROMPT_OVERRIDE:-$(default_prompt "$name")}"
  {
    echo '#!/usr/bin/env bash'
    # Terminals started via AppleScript/open don't inherit this shell's PATH, so pass it on.
    printf 'export PATH=%q\n' "$PATH"
    printf 'cd %q || exit 1\n' "$DIR/$name"
    printf 'printf "\\033]0;hanabi: %s\\007"\n' "$name"
    local model=""; [[ -n "$MODEL" ]] && model="--model $(printf '%q' "$MODEL")"
    # The prompt goes first: --allowedTools takes a list and would swallow a trailing prompt.
    printf 'exec %q %q %s --allowedTools "mcp__hanabi"\n' "$CLAUDE_BIN" "$prompt" "$model"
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
    ghostty)
      # One window, 2x2 grid: slot 1 = new window, 2 = split right of 1, 3 = split down of 1,
      # 4 = split down of 2. Further agents open as extra tabs. Terminal ids are kept in $TMP
      # because every agent is launched by a separate osascript call.
      osascript - "$runner" "$SLOT" "$TMP" <<'OSA'
on run argv
  set runner to item 1 of argv
  set slot to (item 2 of argv) as integer
  set tmp to item 3 of argv
  tell application "Ghostty"
    activate
    set cfg to new surface configuration from {command:"bash " & quoted form of runner}
    if slot is 1 then
      set w to new window with configuration cfg
      set t to first terminal of w
    else if slot > 4 then
      set t to focused terminal of (new tab with configuration cfg)
    else
      if slot is 2 then
        set src to 1
        set dir to right
      else if slot is 3 then
        set src to 1
        set dir to down
      else
        set src to 2
        set dir to down
      end if
      set srcId to do shell script "cat " & quoted form of (tmp & "/slot-" & src)
      set t to split (first terminal whose id is srcId) direction dir with configuration cfg
    end if
    set tid to (get id of t) as text
    do shell script "printf %s " & quoted form of tid & " > " & quoted form of (tmp & "/slot-" & slot)
  end tell
end run
OSA
      ;;
  esac
}

launch() {
  local name="$1" runner
  SLOT=$((SLOT + 1))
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
