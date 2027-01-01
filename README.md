# CodaLive

Two people share a code editor. Only the interviewer can start the clock, take private notes and replay the interview. A candidate needs just an invitation and a name.

[Open CodaLive](https://codalive.onrender.com) | [Source](https://github.com/SubhamRaul/CodaLive) | [Engineering decisions](DECISIONS.md) | [Stuck log](STUCK-LOG.md) | [Replay walkthrough](REPLAY.md)

Use a separate test account for review and share its credentials privately. Use invented interview data.

## Run locally

You can run CodaLive without Docker. You'll need Git, Node.js 22.14 or newer, and npm. MongoDB stores interview data, and Mailpit catches signup codes and invitations in a local inbox. You don't need a Google account or an email provider.

### 1. Install the project

If you already have the repository, open its root folder in a terminal and run only `npm ci`.

```sh
git clone https://github.com/SubhamRaul/CodaLive.git
cd CodaLive
npm ci
```

### 2. Start MongoDB and Mailpit without Docker

1. Install [MongoDB Community Server](https://www.mongodb.com/docs/manual/administration/install-community/) for your operating system. Start the MongoDB service on the default port `27017`. On Windows, select **Install MongoD as a Service** during setup and check that **MongoDB** is running in the Services app.
2. Download and extract the [Mailpit binary](https://mailpit.axllent.org/docs/install/) for your operating system. Open a terminal in the extracted folder and run the command below. Keep this terminal open while using CodaLive.

   **Windows PowerShell**

   ```powershell
   .\mailpit.exe --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025
   ```

   **macOS or Linux**

   ```sh
   ./mailpit --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025
   ```

3. Open [the Mailpit inbox](http://127.0.0.1:8025) to check that it's running. Return to the project terminal for step 3.

<details>
<summary>Optional Docker alternative for step 2</summary>

If you prefer Docker, run these commands instead of installing MongoDB and Mailpit directly.

```sh
docker run -d --name codalive-db -p 127.0.0.1:27017:27017 -v codalive-data:/data/db mongo:8
docker run -d --name codalive-mail -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```

Restart stopped containers with `docker start codalive-db codalive-mail`.

</details>

### 3. Configure the app

Generate a secret once for your local installation.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Create `.env` next to `package.json` with the settings below. Replace `REPLACE_ME` with the generated string. If you use an existing MongoDB instance, set `MONGODB_URI` to its connection string. Keep `.env` out of Git.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/codalive
AUTH_SECRET=REPLACE_ME
APP_URL=http://localhost:3000
PORT=3000
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_FROM=interviews@example.test
```

### 4. Start CodaLive

```sh
npm run dev
```

Open [CodaLive](http://localhost:3000). If [the readiness check](http://localhost:3000/api/ready) fails, check that MongoDB is running and that `MONGODB_URI` matches your database.

On later runs, make sure MongoDB is running, start Mailpit again if you closed it, and run `npm run dev` from the project root.

### Optional platform admin

Sign up and verify the intended account first. In MongoDB, find its document in `users`, confirm `emailVerified` is true and copy its `_id` into `PLATFORM_ADMIN_USER_ID` in the server's `.env`. Restart the server. While signed in, open `/api/auth/me` and check that `isPlatformAdmin` is true.

Only the configured verified account has this role. Clear the setting and restart to remove access, including for existing sessions.

## Try a complete interview

1. **Interviewer** - Create an account with `alex@example.test` and a password of 12 to 128 characters. Copy the six-digit code from [Mailpit](http://localhost:8025). Codes expire after ten minutes and allow five attempts.
2. **Create** - Choose **New interview**. Use `sam@example.test`, a short duration and a problem such as "Return the first repeated number in an array." Choose a language or leave it open. Copy the candidate link from the summary or Mailpit.
3. **Candidate** - Open the link in a private window, enter a name and wait. Keep that window open. Its cookie identifies the candidate on refresh.
4. **Live** - Start from the interviewer window. Type in both editors. Save a private note, refresh the candidate window and check that the code and countdown recover. End manually or wait for expiry.
5. **Review** - Compare both locked editors. In the interviewer window, choose **Watch replay** and jump between the blue typing markers and amber notes. The dashboard also supports status, candidate email and creation date filters.

## Test

| Command | What it exercises |
| --- | --- |
| `npm run typecheck` | Strict TypeScript checks |
| `npm test` | OTP rules, ownership, deadlines, notes, recording and replay. The first run may download a MongoDB binary. |
| `npm run build` then `npm run test:editor` | Production server, temporary MongoDB and two isolated browser contexts. Install Chrome first. The test uses port 36471 and disables outgoing mail. |
| `npm run test:hosted` | Public health, database readiness, homepage, login boundary and WebSocket probe at the URL in [hosted.mjs](tests/hosted.mjs) |

Stop the development server before building. Both commands write to `.next`. The production entry point is `npm start`, which runs the custom Express server.

## Deploy a fresh copy

1. **Database** - Create an Atlas cluster and a database user with read/write access to `codalive`. Allow the web service's outbound addresses in Atlas network access. Put the database name before the connection string's query parameters. Store the URI as `MONGODB_URI`. The app creates indexes on startup.
2. **Web service** - Connect the repository to a Render Node web service. Select `main`, repository root, one instance, Node 22.14+ and health check `/api/ready`. Build with `npm ci --include=dev && npm run build` and start with `npm start`. Let the host supply `PORT`. Serve Next.js, Express and Socket.IO on this one HTTPS origin.
3. **Runtime settings** - Set `NODE_ENV=production` and a fresh random `AUTH_SECRET` of at least 32 characters. Preserve it across redeploys so session cookies and invitation links remain valid. Set `APP_URL` to the public HTTPS origin without a path, or use the automatic `RENDER_EXTERNAL_URL` fallback.
4. **Email** - Configure one verified sender. For Brevo SMTP or another relay, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM`. Use the relay's SMTP credentials. If outbound SMTP is blocked, configure `RESEND_API_KEY` and `RESEND_FROM` for HTTPS delivery. This pair takes precedence. See [.env.example](.env.example).
5. **Google** - Create a Google OAuth web client. Register the exact public origin and `http://localhost:3000` as authorized JavaScript origins. Set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` before building and keep it available at runtime for token verification. Rebuild after changing it.
6. **Verify** - Open `/api/health` and `/api/ready`. Both should return HTTP 200. Update the test URL in `tests/hosted.mjs` for a new host. Repeat the interview on separate networks. Redeploy with the same database and secret, reopen the ended interview and compare its last replay frame with the saved code.

If an invitation fails, the interview remains on the dashboard. Copy its link or retry delivery. For a missing signup code, check the sender configuration and use **Resend code**. A local Mailpit inbox cannot deliver to a remote candidate.
