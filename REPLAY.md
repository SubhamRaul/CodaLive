# Interview replay

A frame is the code and the private notes visible at one moment in an interview.
The owner loads the recording once. The same TypeScript function can then
calculate any frame locally, including when the owner jumps backward.

## Request flow

```text
GET /api/sessions/:id/replay
  authenticate -> checkOwner -> showReplay
    getReplay -> inOrder -> load -> checkDeadline
      notes.list -> buildReplay -> readEdits
        hasValidHistory -> frameAt(durationMs) -> compare with finalCode
  return the verified recording to the owner
```

The session cookie identifies the owner. The route accepts a session UUID.
Success returns HTTP 200 with `{ data: Replay }` and `Cache-Control: private, no-store`.
The response contains the title, language, actual duration in milliseconds,
initial code, ordered text edits and timed notes. See [shared/replay.ts](shared/replay.ts)
for the exact fields. No socket event is needed.

| HTTP status | Meaning |
| --- | --- |
| 400 | Invalid session ID |
| 401 | No authenticated interviewer session, including candidate-only access |
| 404 | Missing interview or a different owner |
| 409 NOT_ENDED | The interview is waiting or live |
| 409 REPLAY_UNAVAILABLE | Missing timing or final code, invalid edit history, or a mismatched last frame |

## One example

The live editor starts empty. The saved edits below use JavaScript string
positions (UTF-16 units). A note is saved at 1,500 ms.

| Sequence | Elapsed ms | Offset | Delete count | Inserted text | Code after this edit |
| --- | --- | --- | --- | --- | --- |
| 1 | 1000 | 0 | 0 | Hello World | Hello World |
| 2 | 2000 | 6 | 5 | Java | Hello Java |
| 3 | 2000 | 10 | 0 | Script | Hello JavaScript |
| 4 | 4000 | 0 | 6 | (empty) | JavaScript |

1. `frameAt(replay, 2000)` starts with `initialCode` and calls `applyEdit` three times. Edits 2 and 3 share a timestamp, so their sequence determines the order. The resulting frame contains `Hello JavaScript` and the note.
2. `frameAt(replay, 1000)` starts again and applies only edit 1. The result contains `Hello World` and no notes.
3. `frameAt(replay, replay.durationMs)` applies all four edits. The server compares `JavaScript` with the actual code saved when the interview ended. A mismatch prevents serving the recording.

Each seek reads the saved edits from the beginning. This keeps backward jumps simple.

## Phase 13 player

From an ended interview, select **Replay** on the dashboard or **Watch replay** in the summary. The view uses `/?interview=<id>&view=replay`. The candidate page only shows the final code.

1. `Dashboard` chooses the view and keeps the dashboard filter and page in the navigation links.
2. `ReplayScreen` loads the recording using `useSessionData`. A failed request offers a retry.
3. `ReplayPlayer` starts paused at zero. `durationMs` is the length of the recording. `timeMs` is the current slider position.
4. `togglePlayback` pauses the clock or calls `playFrom`. At the end, **Play again** starts from zero.
5. `playFrom` remembers the position and the browser clock. Every 100 ms, `tick` adds the actual elapsed time to the starting position. Pausing or leaving the screen clears the timer.
6. `seek` jumps to the position selected with the slider or a visible note timestamp. While playing, it restarts the clock from that position. While paused, it stays paused.
7. `frameAt` returns the text for `ReadOnlyCode` and the notes recorded by that millisecond. Seeking needs no additional API request. A zero-duration interview shows its only frame with playback disabled.

## Timeline markers

The server records the authenticated author of each new edit. A blue dot marks a candidate's first text change, another change after at least five seconds of inactivity, or a change after the interviewer edited the code. Older edits with no recorded author have no typing marker.

Amber dots show the timestamps of private notes. Clicking either kind of dot calls `seek`. When dots overlap, use **Jump to marker** to select a particular timestamp. The notes panel continues to show only notes reached by the replay.

## Checks

Run `npm test` for the reducer, persistence and lifecycle tests. Run `npm run build` followed by `npm run test:editor` to check HTTP access, both end paths and damaged recordings in a disposable database. The same command checks known frames, timestamp navigation, play, pause, restart and recovery after a failed request.
