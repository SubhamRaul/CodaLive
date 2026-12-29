# CodaLive | Engineering decisions

## 1. Who can see what?

One Node process serves Next.js, Express and Socket.IO on one origin. This keeps cookies and room events together. Express checks login and ownership before the controller runs. Socket.IO independently verifies membership on connection. The server derives the edit author from that connection.

An interviewer signs in with a salted scrypt password or a server-verified Google ID token. A normalized email connects both paths to the same user. For a third-party mailbox, linking requires an extra OTP. A conditional database update consumes each OTP once, within ten minutes and five attempts.

The first candidate claims the single seat with a conditional write. Preview sets a browser grant before the join request so a lost response is recoverable. The invitation cookie covers its own HTTP path. A second, room-specific cookie reaches `/socket.io`. The original browser can return for final code. Private notes travel only through owner HTTP routes.

### HTTP contract

All paths below start with `/api`. Zod validates input. Application responses use `{ data }` or `{ error: { code, message, fields? } }`. Health checks return `{ status }`. An unrelated interview returns the same 404 as a missing one.

| Access | Routes |
| --- | --- |
| Public | GET `/health`, `/ready` |
| Account | POST `/auth/signup`, `/auth/verify`, `/auth/resend`, `/auth/login`, `/auth/google`, `/auth/logout`. GET `/auth/me` requires login. |
| Invite | GET `/invites/:token`, POST `/invites/:token/join` |
| Signed in | GET and POST `/sessions`. List filters include status, email, creation bounds, page and limit. |
| Owner | GET and DELETE `/sessions/:id`. POST suffixes `/start`, `/end`, `/resend`. GET and POST `/notes` and GET `/replay` under the same session path. |

### MongoDB records and indexes

Each collection has the default unique `_id`. The [database setup](server/db/mongo.ts) creates the following additional indexes.

| Collection | Contents and reason for each index |
| --- | --- |
| `users` | Password hash, verification dates and Google subject. Unique email prevents duplicates. Sparse unique Google ID allows password-only accounts. |
| `otpChallenges` | Hash, attempts, expiry and consumption time. User plus descending expiry groups challenges. TTL on expiry cleans up old codes asynchronously. |
| `sessions` | Owner, prompt, language, timing, one embedded seat and final text. Unique invite digest finds a room. Status plus deadline finds overdue rooms. Owner plus descending creation and ID supports stable pages. A second version adds status after owner. |
| `edits` | Session reference, author when available, elapsed time, text change and Yjs bytes. Unique session/sequence orders edits. Unique session/update ID prevents duplicate retries. |
| `notes` | Owner and session references, text and timestamps. Session/elapsed time/ID orders ties. Unique session/request ID makes retries safe. |

## 2. How does a keystroke become a replay frame?

**Live editing.** Monaco handles input. A small adapter binds it to Y.Text, which merges concurrent changes. Socket.IO carries updates and acknowledgements. The server validates each update on a temporary document, records it in MongoDB and then forwards it to peers. Marking incoming updates with their socket origin prevents echo loops.

**Time and recovery.** The `/room` namespace uses `room:state`, `room:start`, `room:end`, `editor:sync` and `editor:update`. A per-room queue serializes saves and ending. Each write checks the server deadline even when the expiry sweep runs late. Reconnecting clients lock the editor, retry unconfirmed bytes and fetch the authoritative document. Both end paths save the actual editor text and lock further writes.

**Replay.** Binary updates restore Yjs identities after a restart. A second representation makes seeking understandable. For each accepted edit, strip the common prefix and suffix and save the remaining replacement in UTF-16 units. To change `Hello World` into `Hello Java`, keep six units, remove five and insert `Java`.

The [custom reducer](shared/replay.ts) applies replacements in sequence through the requested millisecond. Equal timestamps keep sequence order. Seeking backward starts over. Notes appear through the same time. The server checks sequence, timing and text bounds, then compares the last frame against the independently saved code. A mismatch returns 409.

### Cuts and known limits

- One server instance owns the queue and cache. Horizontal scaling would require shared coordination.
- Offline typing stays locked to avoid accepting changes after expiry. A full reload loses unsaved note drafts. Browser storage restrictions can also prevent edit retries after reload.

