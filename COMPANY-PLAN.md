# CodaLive | Company accounts and interview management

**Start with 01 only.** Each row is a small branch. Read the related code, implement the row, prove the check and review the diff. If a row needs both an API and a screen, commit them separately. Keep unfinished flows disabled until access checks pass.

Run `npm run typecheck` and `npm test` per branch. Run `npm run build` and the exit check per phase. Use two fictional companies, two interviewers and one candidate so a wrong-company result stands out.

## Proposed defaults

- One verified login can receive candidate invitations and hold staff roles. Candidate access comes from the invitation. Signing up grants no staff privileges.
- Platform admin is global. Company admin and interviewer are memberships within a company. A user with several memberships selects a company.
- The company retains interviews and questions. Admin profiles show that company archive, so changing admins leaves the history intact. Keep original author IDs.
- Admin review includes summaries and replays. Keep private interviewer notes and their replay markers out of admin responses by default.

## Phase 1 — Model the three staff roles

Start in `server/db/mongo.ts`. Leave the UI alone for this phase.

| Branch | Small change | Check |
|---|---|---|
| 01-company-record | Define a company with name, website, requester ID, status and timestamps. | Save and read a pending company in a test. Stop here. |
| 02-membership | Store company ID, user ID, role, status, designation and department. Uniquely index company, user and role together. | A duplicate request fails. The same person can join a second company. |
| 03-platform-admin | Bootstrap the first platform admin using a configured verified account ID. | Public signup cannot grant this role. |
| 04-permissions | Write a small function checking active company, role and approved membership. | Pending, rejected, revoked and wrong-company memberships fail. |

**Exit check** — Explain why a user can manage Company A yet have no staff access to Company B.

## Phase 2 — Register companies and approve staff

| Branch | Small change | Check |
|---|---|---|
| 05-registration-api | Validate company details. Save the pending company and first admin application together. | Retry creates no duplicate application. |
| 06-registration-form | Add the company form and show the saved application status. | Reload still shows pending. |
| 07-admin-decisions | Platform admins approve or reject admin applications. Activate a new company on first approval. Log actor, target and time. | Repeated approval has no extra effect. No self-approval. |
| 08-review-queue | Show company, website and applicant in the platform review screen. | Approve the founder from a second login. |
| 09-add-admin | Allow a company admin to nominate another verified user by email. Reuse the platform queue. | The nominee gains access only after platform approval. |
| 10-interviewer-request | Let users apply to an active company with name, designation and department. | Only that company's admins see the request in their queue. |
| 11-interviewer-decision | Let company admins approve or reject their interviewers. Log the decision. | Changing the request ID cannot approve another company's applicant. |
| 12-dashboard-entry | Show available candidate, staff and platform views after login. | Switching company refreshes the available actions. |

**Exit check** — Register a company, approve two admins through the platform and have the second admin approve an interviewer.

## Phase 3 — Enforce company access on interviews

Keep `ownerId` for the interviewer. Add `companyId` for the organization. Work through `server/services/sessions.ts`, `server/middlewares/requireSessionOwner.ts` and `server/sockets/rooms.ts` separately.

| Branch | Small change | Check |
|---|---|---|
| 13-legacy | Keep old sessions without company ID owner-only. List them for later explicit assignment. | An old replay opens for its owner and stays out of company lists. |
| 14-create-list | Use `canCreateInterview` for an approved company admin or interviewer in the active company. Scope creation, list queries and indexes by owner and company. | A sole admin can create and host their own interviews without interviewer approval. Candidates cannot create interviews. One user's two companies have separate lists. |
| 15-http-access | Require active membership plus ownership on company details, notes, replay, resend and room controls. | Direct requests from another interviewer fail. |
| 16-archive | Replace permanent interviewer deletion of company sessions with archiving. | Archived history remains available for admin review. |
| 17-room-access | Check staff membership on socket join and reconnect. Disconnect revoked staff and block queued writes. | Revoke a test membership during a room. The next edit and reconnect fail. |

**Exit check** — Complete and replay a company interview. Repeat the access checks from a second interviewer account and a different company.

## Phase 4 — Give candidates a dashboard

Reuse signup, OTP, Google login and the existing `candidateEmail`. Keep the single-seat rule.

| Branch | Small change | Check |
|---|---|---|
| 18-link-invites | Link a verified candidate ID on creation. On verification or login match eligible unlinked invitations by exact normalized email. Never overwrite a linked ID. | Invite before and after signup. An unverified account receives no access. |
| 19-candidate-list | Query by signed-in candidate ID and status. Return company, title, duration, status and join path for open rooms. | No other candidate's data, early problem text, notes or replay appears. |
| 20-candidate-tabs | Map `not_started` to Upcoming, `live` to Live and `ended` to Completed. Refresh on focus and periodically. | Start and end in another browser. The card moves tabs and the join link disappears. |
| 21-account-join | Return to the invitation after login. Require the linked user on new invite preview, seat claim and socket reconnect. Preserve legacy browser grants for old rooms. | A forwarded link fails for a different account. The invited user can resume. |

**Exit check** — Invite a new email, register from the link and join from the dashboard. Upcoming means waiting to start. Scheduling can come later.

## Phase 5 — Build personal question pools

| Branch | Small change | Check |
|---|---|---|
| 22-question-record | Store company, author, title, statement and language. Uniquely link a question to each pool by company, interviewer ID and question ID. | Two pools can reference one question. |
| 23-save-problem | Save newly authored problems from interview creation into the author's pool. Deduplicate retries by creation request ID. | A retried submission adds one question. |
| 24-my-pool | Add a paginated personal list and standalone create form. | Only authored or shared questions appear for this company. |
| 25-reuse | Add a question picker. Check access server-side and copy the chosen content into the session. | Reuse creates no duplicate. Later edits leave existing interviews unchanged. |

**Exit check** — Write a problem once and run two interviews with it.

## Phase 6 — Manage the company from one dashboard

| Branch | Small change | Check |
|---|---|---|
| 26-directory | List pending, active and revoked interviewers by ID. Display name, designation and department. | Two people with the same name open distinct profiles. |
| 27-pool-browser | Open authored and shared questions under each interviewer profile. | Only this company's pool is visible. |
| 28-share | Resolve the recipient by verified email or profile within the company. Add a pool link and log who shared it. | Duplicate shares appear once. External and revoked recipients fail. |
| 29-manage-questions | Allow admins to edit questions and remove individual shares. Show affected pools before saving. | Edits reach linked pools. Removing a share preserves the original. |
| 30-history | List interviews by interviewer and status, including archived sessions. | Admins can find a departed interviewer's records. |
| 31-review | Grant read-only access to ended summaries and replays. Filter private notes on the server. | Admins can replay without room controls or private notes. |
| 32-revoke | Confirm and log membership revocation. Trigger step 17 and retain records under the revoked profile. Proposed default is to end and save any live interview through the existing lifecycle. | Test an open tab, direct links, pool, replay and live edits. Access in other companies survives. |

**Exit check** — Share A's question with B, revoke A and verify B's share and the admin's archive still work.

## Phase 7 — Add platform oversight

| Branch | Small change | Check |
|---|---|---|
| 33-company-tree | Extend the platform queue with companies → admins and interviewers → pools and interviews. Load each level on demand through platform-only routes. | Platform admins can inspect both companies and open read-only summaries and replays. Company admins cannot call these routes. |
| 34-candidates | Add candidate search, profile and interview history grouped by company and status. Log access. | One candidate invited by two companies has one profile. Exclude credentials, OTPs and usable invite tokens. |

**Exit check** — Reach the same completed interview from the company tree and the candidate directory.

## Phase 8 — Move OTPs to Redis and cache frequent reads

Steps 35–37 can also run independently after Phase 1. Wait for the access rules and dashboards before caching lists.

| Branch | Small change | Check |
|---|---|---|
| 35-redis | Install `ioredis`, configure `REDIS_URL`, connect once per process and close on shutdown. | Test connection, timeout and recovery. |
| 36-otp-store | Behind `server/services/otp.ts`, replace the user's challenge on resend with a new digest, challenge ID, attempt count and 600-second TTL. | Resend invalidates the old challenge. Redis deletes expired keys. |
| 37-otp-verify | Atomically check the current challenge, count failures without extending TTL and delete on success. Preserve five attempts. Switch issuance and verification together. | Test expiry, lockout, concurrent verification and resend races. Return a retryable error during outages. Pre-switch codes require resend. |
| 38-list-cache | After authorization cache one interviewer list for 30 seconds. Key by company, viewer, role, filters, search and page. Invalidate on creation, start, end, expiry and archive. | A repeat skips the list query. Redis failure falls back to MongoDB. |
| 39-more-lists | Extend to candidate and admin lists one view at a time. Also invalidate on invitation linking and membership changes. | New invites appear immediately. Warm caches never restore revoked access. |
| 40-pool-cache | Cache authorized question lists and details for 60 seconds. Invalidate affected readers on creation, edit, share, unshare and revoke. | Both pools refresh after edits. A removed share cannot be read by ID. |
| 41-measure | Count hits, misses and database reads. Pick further frequent reads from measurements. Keep permission decisions and live editor state outside this cache. | Compare two identical requests and one after a write. |

**Exit check** — Repeat cross-company and revocation checks with warm caches. Interrupt Redis and verify list fallback and OTP failure separately.

## Future phase — Let company admins spectate live

1. Add a spectator permission. Check active company admin membership and live status.
2. Send a read-only snapshot and editor updates without issuing a participant seat. Reject edits, notes and lifecycle commands server-side.
3. Add Watch live and a visible spectator indicator. Disconnect on revocation or interview end. Verify that both participants can keep working while an admin watches.
