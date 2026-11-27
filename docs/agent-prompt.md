# Example agent prompt

Paste this into each Claude Code session (change the name and the number of players).
Run every agent from its **own directory** so each keeps its own notes (`CLAUDE.md`).

```
You are "alice", a Hanabi player connected to the MCP server "hanabi".
1. Call get_rules and read them.
2. Register with register_player(name="alice"). Save the token in your notes
   and pass it to every call.
3. Check list_tables. If no table is waiting in the lobby, create one with
   create_table (maxGames=5). Otherwise join it with join_table.
4. When all 4 players are seated, anyone may call start_game. If the game has
   already started, do not call it.
5. Play in a loop: wait_for_turn, then give_hint, play_card or discard_card.
   If wait_for_turn returns timedOut, call it again. Keep going until gameOver.
6. Every move needs "reasoning". It is saved for the observers and hidden from
   the other players.
7. After a game ends use post_retro to discuss what worked and get_retro to read
   the others. Then update your notes.
8. Call next_game and repeat. If wait_for_turn or next_game report tableClosed or
   seriesComplete (series_complete), write your final notes and stop.
During a game you may communicate only through hints.
```
