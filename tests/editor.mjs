import { testAccountScreen } from "./accountScreen.mjs";
import { testReplayScreen } from "./replayScreen.mjs";
import { io } from "socket.io-client";
import { once } from "node:events";
import * as Y from "yjs";
import { chromium, expect as baseExpect } from "@playwright/test";
import { randomUUID, randomBytes, createHash } from "node:crypto";

const expect = baseExpect.configure({ timeout: 20000 });

// Use the browser's actual room credentials to check the server independently of Monaco.
async function checkLocked(page, url, id, role) {
  const cookies = await page.context().cookies(url + "/socket.io/");
  const cookie = cookies.map((item) => item.name + "=" + item.value).join("; ");
  const socket = io(url + "/room", {
    auth: { id, role },
    extraHeaders: { cookie },
    transports: ["websocket"],
    forceNew: true,
  });
  const doc = new Y.Doc();
  try {
    const [state] = await once(socket, "room:state", {
      signal: AbortSignal.timeout(5000),
    });
    expect(state.status).toBe("ended");
    doc.getText("code").insert(0, "late edit by " + role);
    const update = Y.encodeStateAsUpdate(doc);
    expect(
      await socket.timeout(5000).emitWithAck("editor:update", update),
    ).toBe(false);
    expect(await socket.timeout(5000).emitWithAck("editor:sync")).toBeNull();
  } finally {
    socket.close();
    doc.destroy();
  }
}

// Called by smoke.mjs with its isolated database and production server.
export async function testEditor(db, url, ownerId, ownerCookie) {
  const id = randomUUID();
  const token = randomBytes(32).toString("base64url");
  await db.collection("sessions").insertOne({
    _id: id,
    ownerId,
    title: "Shared editor test",
    language: "python",
    durationMinutes: 5,
    status: "not_started",
    createdAt: new Date(),
    problemStatement: "Add two numbers",
    inviteHash: createHash("sha256").update(token).digest("hex"),
  });

  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
  });
  try {
    await testAccountScreen(browser, url);
    const owner = await browser.newPage();
    const guest = await browser.newPage();
    owner.setDefaultTimeout(60000);
    guest.setDefaultTimeout(60000);
    await owner
      .context()
      .addCookies([
        { name: "session", value: ownerCookie.slice("session=".length), url },
      ]);
    const marker = "PRIVATE-" + randomUUID();
    const guestResponses = [];
    const guestFrames = [];
    guest.on("response", (response) => {
      if (
        response.ok() &&
        (response.url().includes("/api/") ||
          response.request().resourceType() === "document")
      ) {
        // Navigation and the offline tests can interrupt response bodies.
        guestResponses.push(response.text().catch(() => null));
      }
    });
    let pauseSync = false;
    let releaseSync;
    let loseGuestAck = false;
    let dropGuestEdits = false;
    let held = false;
    const queue = [];
    let sent = 0;
    let received = 0;
    for (const page of [owner, guest]) {
      page.on("pageerror", (error) => console.error(error.message));
      await page.routeWebSocket(/socket\.io/, (socket) => {
        const server = socket.connectToServer();
        socket.onMessage((message) => {
          if (typeof message === "string" && message.includes("editor:update"))
            sent++;
          if (
            page === guest &&
            pauseSync &&
            typeof message === "string" &&
            message.includes("editor:sync")
          ) {
            releaseSync = () => server.send(message);
            return;
          }
          if (page === guest && dropGuestEdits) return;
          server.send(message);
        });
        server.onMessage((message) => {
          if (page === guest) guestFrames.push(message.toString());
          if (typeof message === "string" && message.includes("editor:update"))
            received++;
          if (page === guest && loseGuestAck) return;
          if (held) queue.push(() => socket.send(message));
          else socket.send(message);
        });
      });
    }

    await owner.goto(url + "/?interview=" + id);
    await guest.goto(url + "/join/" + token);
    await guest.getByLabel("Your name").fill("Alex");
    await guest.getByRole("button", { name: "Join interview" }).click();
    await guest.getByText("Waiting for the interviewer to start.").waitFor();
    const problemTab = owner.getByRole("tab", { name: "Problem" });
    const notesTab = owner.getByRole("tab", { name: /Private notes/ });
    await expect(problemTab).toHaveAttribute("aria-selected", "true");
    await expect(owner.locator("#problem-panel")).toContainText(
      "Add two numbers",
    );
    await notesTab.click();
    await expect(owner.getByLabel("New private note")).toHaveCount(0);
    await problemTab.click();
    await owner.getByRole("button", { name: "Start interview" }).click();
    for (const page of [owner, guest])
      await page.getByText("Synced", { exact: true }).waitFor();

    await expect(guest.getByText("Add two numbers")).toBeVisible();
    await expect(guest.locator(".room-tabs")).toHaveCount(0);
    await notesTab.click();
    const draft = owner.getByLabel("New private note");
    const savedNotes = owner.locator(".private-notes li");
    const notePath = "/api/sessions/" + id + "/notes";
    // Store the note on the server, then simulate losing its HTTP response.
    await owner.route(
      "**" + notePath,
      async (route) => {
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        await route.abort();
      },
      { times: 1 },
    );
    await draft.fill(marker);
    await problemTab.click();
    await expect(draft).toBeHidden();
    await problemTab.press("ArrowRight");
    await expect(draft).toHaveValue(marker);
    await owner.getByRole("button", { name: "Save note" }).click();
    const retry = owner.getByRole("button", { name: "Retry save" });
    await expect(retry).toBeVisible();
    await expect(draft).toHaveValue(marker);
    await retry.click();
    await expect(savedNotes).toHaveCount(1);
    await expect(savedNotes.first()).toContainText(marker);
    await expect(savedNotes.first().locator("time")).toHaveText(/^\d+:\d{2}$/);
    await expect(draft).toHaveValue("");
    await draft.fill("Second observation");
    await draft.press("Control+Enter");
    await expect(savedNotes).toHaveCount(2);
    expect(await db.collection("notes").countDocuments({ sessionId: id })).toBe(
      2,
    );
    await expect(guest.locator(".private-notes")).toHaveCount(0);
    expect(await guest.content()).not.toContain(marker);
    console.log("Lost note response, retry and keyboard save passed");

    function text(page) {
      return page.evaluate(() =>
        window.monaco.editor.getModels()[0].getValue(),
      );
    }
    function edit(page, start, end, value) {
      return page.evaluate(
        ([start, end, value]) => {
          const editor = window.monaco.editor.getEditors()[0];
          editor.executeEdits("test", [
            { range: new window.monaco.Range(1, start, 1, end), text: value },
          ]);
        },
        [start, end, value],
      );
    }
    async function concurrent(first, second, count) {
      // Neither tab can see the other's edit until both have submitted theirs.
      held = true;
      try {
        await Promise.all([first(), second()]);
        await expect.poll(() => sent).toBe(count);
      } finally {
        held = false;
        for (const send of queue.splice(0)) send();
      }
    }
    async function check(expected, count) {
      await expect
        .poll(() => Promise.all([text(owner), text(guest)]))
        .toEqual([expected, expected]);
      await expect.poll(() => received).toBe(count);
      expect(sent).toBe(count);
    }

    await concurrent(
      () => edit(owner, 1, 1, "A"),
      () => edit(guest, 1, 1, "B"),
      2,
    );
    await expect.poll(() => text(owner)).toMatch(/^(AB|BA)$/);
    await check(await text(owner), 2);
    console.log("Concurrent inserts passed");

    await edit(owner, 1, 3, "abcdefghij");
    await check("abcdefghij", 3);
    await concurrent(
      () => edit(owner, 3, 7, ""),
      () => edit(guest, 5, 9, ""),
      5,
    );
    await check("abij", 5);
    console.log("Overlapping deletes passed");

    const pasted = "def add(a, b):\n    return a + b  # \u2713";
    await guest.bringToFront();
    await guest.evaluate((value) => {
      const editor = window.monaco.editor.getEditors()[0];
      editor.focus();
      editor.setSelection(editor.getModel().getFullModelRange());
      const data = new DataTransfer();
      data.setData("text/plain", value);
      document.activeElement.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, pasted);
    await check(pasted, 6);
    await guest.reload();
    await guest.getByText("Synced", { exact: true }).waitFor();
    await check(pasted, 6);
    console.log("Paste and refresh passed. Six edits sent, six delivered.");
    await expect(guest.getByRole("combobox", { name: "Language" })).toHaveCount(
      0,
    );
    await edit(guest, 1, 1, "console.log(42)\n");
    for (const page of [guest, owner]) {
      await expect(page.locator(".language-warning")).toContainText(
        "selected Python",
      );
    }
    await guest.evaluate(() =>
      window.monaco.editor.getModels()[0].setValue("print(42)"),
    );
    for (const page of [guest, owner]) {
      await expect(page.locator(".language-warning")).toHaveCount(0);
    }
    await guest.getByText("Saved", { exact: true }).waitFor();
    await expect.poll(() => text(owner)).toBe("print(42)");
    async function readOnly(page) {
      return page.evaluate(() => {
        const { editor } = window.monaco;
        return editor.getEditors()[0].getOption(editor.EditorOption.readOnly);
      });
    }
    async function disconnect(page) {
      await page.context().setOffline(true);
      await page.getByText("Read only", { exact: true }).waitFor();
      expect(await readOnly(page)).toBe(true);
    }
    async function reconnect(page) {
      await page.context().setOffline(false);
      await page.getByText("Synced", { exact: true }).waitFor();
      expect(await readOnly(page)).toBe(false);
    }
    async function finalCode(page, expected) {
      await page.getByText("Interview completed").waitFor();
      await page.locator(".monaco-editor").waitFor();
      expect(await readOnly(page)).toBe(true);
      expect(await text(page)).toBe(expected);
    }

    const edits = db.collection("edits");

    async function verifyEnding(sessionId, expected, count) {
      await checkLocked(owner, url, sessionId, "owner");
      await checkLocked(guest, url, sessionId, "candidate");
      const ended = await db.collection("sessions").findOne({ _id: sessionId });
      expect(ended.status).toBe("ended");
      expect(ended.finalCode).toBe(expected);
      const history = await edits
        .find({ sessionId })
        .sort({ sequence: 1 })
        .toArray();
      expect(history.length).toBe(count);
      expect(history.some((edit) => edit.author === "candidate")).toBe(true);
      expect(history.some((edit) => edit.author === "owner")).toBe(true);
      let replay = "";
      for (const edit of history) {
        replay =
          replay.slice(0, edit.offset) +
          edit.insertedText +
          replay.slice(edit.offset + edit.deleteCount);
      }
      expect(replay).toBe(ended.finalCode);

      // Both manual end and expiry should unlock replay for the owner alone.
      await expect(guest.getByRole("link", { name: /replay/i })).toHaveCount(0);
      await expect(
        owner.getByRole("link", { name: "Watch replay" }),
      ).toBeVisible();
      const replayUrl = url + "/api/sessions/" + sessionId + "/replay";
      const response = await owner.request.get(replayUrl);
      expect(response.status()).toBe(200);
      const recording = (await response.json()).data;
      expect(recording.edits).toHaveLength(count);
      expect(recording.durationMs).toBe(ended.endedAt - ended.startedAt);
      expect((await guest.request.get(replayUrl)).status()).toBe(401);
      for (const page of [owner, guest]) {
        await page.reload();
        await finalCode(page, expected);
      }
      console.log(
        "Both roles locked, recorded edits and refreshed final code matched",
      );
    }
    const originalDeadline = (
      await db.collection("sessions").findOne({ _id: id })
    ).deadline;
    const before = await edits.countDocuments({ sessionId: id });
    // The edit reached MongoDB but the sender never saw the success reply.
    loseGuestAck = true;
    await edit(guest, 7, 9, "43");
    await expect.poll(() => text(owner)).toBe("print(43)");
    await guest.getByText("Saving...", { exact: true }).waitFor();
    const failedPoll = guest.waitForEvent("requestfailed", (req) =>
      req.url().includes("/api/invites/"),
    );
    await disconnect(guest);
    loseGuestAck = false;
    await edit(owner, 10, 10, " # saved");
    await owner.getByText("Saved", { exact: true }).waitFor();
    await failedPoll;
    expect(await text(guest)).toBe("print(43)");
    await reconnect(guest);
    expect(await text(guest)).toBe("print(43) # saved");
    expect(await edits.countDocuments({ sessionId: id })).toBe(before + 2);
    const remaining = await guest.getByText(/Time remaining/).innerText();
    const [minutes, seconds] = remaining.match(/\d+/g).map(Number);
    expect(
      Math.abs(
        minutes * 60 +
          seconds -
          (originalDeadline.getTime() - Date.now()) / 1000,
      ),
    ).toBeLessThan(3);
    console.log("Missed edits, deadline and lost acknowledgement recovered");

    // Drop an outgoing edit completely. Reload must retry the original Yjs bytes.
    dropGuestEdits = true;
    await edit(guest, 7, 9, "44");
    await guest.getByText("Saving...", { exact: true }).waitFor();
    dropGuestEdits = false;
    await guest.reload();
    await guest.getByText("Synced", { exact: true }).waitFor();
    await expect.poll(() => text(owner)).toBe("print(44) # saved");
    expect(await text(guest)).toBe("print(44) # saved");
    expect(await edits.countDocuments({ sessionId: id })).toBe(before + 3);

    // Even with a connected socket, typing must stay locked until the snapshot arrives.
    pauseSync = true;
    await guest.reload();
    await expect.poll(() => Boolean(releaseSync)).toBe(true);
    expect(await readOnly(guest)).toBe(true);
    pauseSync = false;
    releaseSync();
    await guest.getByText("Synced", { exact: true }).waitFor();
    expect(await readOnly(guest)).toBe(false);
    expect(await text(guest)).toBe("print(44) # saved");
    console.log("Editor remained locked until snapshot arrived");

    await disconnect(owner);
    await edit(guest, 7, 9, "45");
    await guest.getByText("Saved", { exact: true }).waitFor();
    await reconnect(owner);
    expect(await text(owner)).toBe("print(45) # saved");
    await owner.reload();
    await owner.getByText("Synced", { exact: true }).waitFor();
    expect(await text(owner)).toBe("print(45) # saved");
    await Promise.all([disconnect(owner), disconnect(guest)]);
    await Promise.all([reconnect(owner), reconnect(guest)]);
    expect(await text(guest)).toBe("print(45) # saved");
    expect(await text(owner)).toBe(await text(guest));
    await expect(savedNotes).toHaveCount(2);
    await expect(savedNotes.first()).toContainText(marker);
    console.log("Refresh and simultaneous reconnection passed");
    await expect(notesTab).toContainText("2");
    await notesTab.click();
    await draft.fill("Unsent observation");
    await owner.route("**" + notePath, (route) => route.abort(), { times: 1 });
    await owner.getByRole("button", { name: "Save note" }).click();
    await expect(retry).toBeVisible();

    dropGuestEdits = true;
    await edit(guest, 7, 9, "99");
    await guest.getByText("Saving...", { exact: true }).waitFor();
    await disconnect(guest);
    dropGuestEdits = false;
    owner.once("dialog", (dialog) => dialog.accept());
    await owner.getByRole("button", { name: "End interview" }).click();
    await finalCode(owner, "print(45) # saved");
    await expect(savedNotes).toHaveCount(2);
    await expect(savedNotes.first()).toContainText(marker);
    await expect(draft).toHaveCount(0);
    await expect(owner.getByLabel("Unconfirmed draft")).toHaveValue(
      "Unsent observation",
    );
    await guest.context().setOffline(false);
    await finalCode(guest, "print(45) # saved");
    await expect(guest.getByText(/Some edits were unconfirmed/)).toBeVisible();
    await guest.reload();
    await finalCode(guest, "print(45) # saved");

    const responses = (await Promise.all(guestResponses)).filter(Boolean);
    expect(responses.some((body) => body.includes("finalCode"))).toBe(true);
    expect(guestFrames.some((frame) => frame.includes("editor:update"))).toBe(
      true,
    );
    expect(responses.join("")).not.toContain(marker);
    expect(guestFrames.join("")).not.toContain(marker);
    expect(await guest.content()).not.toContain(marker);
    await expect(guest.locator(".private-notes")).toHaveCount(0);
    console.log(
      "Private note absent from candidate HTML, HTTP responses and socket frames",
    );

    await verifyEnding(id, "print(45) # saved", before + 4);

    await owner.goto(url + "/?interview=new");
    await expect(owner.getByLabel("Programming language")).toHaveValue("");
    await owner.getByLabel("Interview title").fill("Open language test");
    await owner.getByLabel("Candidate email").fill("guest@example.com");
    await owner.getByLabel("Problem statement").fill("Use any language");
    await owner
      .getByRole("button", { name: "Create interview and send invite" })
      .click();
    const removeButton = owner.getByRole("button", {
      name: "Delete interview",
    });
    await expect(removeButton).toHaveCount(0);
    await expect(owner.locator(".participants")).toContainText(
      "Waiting for candidate",
    );
    // Keep the real system clipboard untouched.
    await owner.evaluate(() => {
      navigator.clipboard.writeText = async (value) => {
        window.testInvite = value;
      };
    });
    await owner.getByRole("button", { name: "Copy link" }).click();
    await expect(owner.getByRole("button", { name: "Copied" })).toBeVisible();
    const link = await owner.evaluate(() => window.testInvite);
    await guest.goto(link);
    await guest.getByLabel("Your name").fill("Alex");
    await guest.getByRole("button", { name: "Join interview" }).click();
    await guest.getByText("Waiting for the interviewer to start.").waitFor();
    await owner.getByRole("button", { name: "Start interview" }).click();
    for (const page of [owner, guest])
      await page.getByText("Synced", { exact: true }).waitFor();
    await expect(owner.locator(".participants")).toContainText(
      "Alex (candidate)",
    );
    await expect(removeButton).toHaveCount(0);
    await expect(guest.locator(".room-invites")).toHaveCount(0);
    await owner.getByRole("button", { name: "Resend email" }).click();
    await expect(
      owner.getByText(/Could not send the invitation/),
    ).toBeVisible();
    await edit(guest, 1, 1, "console.log(42)\nprint(42)");
    await expect.poll(() => text(owner)).toBe("console.log(42)\nprint(42)");
    for (const page of [owner, guest]) {
      expect(
        await page.evaluate(() =>
          window.monaco.editor.getModels()[0].getLanguageId(),
        ),
      ).toBe("plaintext");
      await expect(page.locator(".language-warning")).toHaveCount(0);
    }
    const picker = guest.getByRole("combobox", { name: "Language" });
    const ownerPicker = owner.getByRole("combobox", { name: "Language" });
    await ownerPicker.selectOption("python");
    await expect(owner.locator(".language-warning")).toContainText(
      "You selected Python",
    );
    await expect(picker).toHaveValue("plaintext");
    await expect(guest.locator(".language-warning")).toHaveCount(0);
    await ownerPicker.selectOption("plaintext");
    await expect(owner.locator(".language-warning")).toHaveCount(0);
    for (const language of [
      "c",
      "cpp",
      "typescript",
      "javascript",
      "java",
      "python",
      "plaintext",
    ]) {
      await picker.selectOption(language);
      expect(
        await guest.evaluate(() =>
          window.monaco.editor.getModels()[0].getLanguageId(),
        ),
      ).toBe(language);
      expect(await text(guest)).toBe("console.log(42)\nprint(42)");
      await expect(guest.locator(".language-warning")).toHaveCount(
        language === "plaintext" ? 0 : 1,
      );
    }
    await picker.selectOption("python");
    await expect(guest.locator(".language-warning")).toContainText(
      "You selected Python",
    );
    await expect(owner.locator(".language-warning")).toHaveCount(0);
    await edit(guest, 1, 1, "// ");
    await expect.poll(() => text(owner)).toBe("// console.log(42)\nprint(42)");
    await expect(guest.locator(".language-warning")).toHaveCount(0);
    await edit(guest, 1, 1, "console.log(1);");
    await expect(guest.locator(".language-warning")).toContainText(
      "You selected Python",
    );
    await picker.selectOption("plaintext");
    await expect(guest.locator(".language-warning")).toHaveCount(0);
    console.log("Candidate language picker and warning checks passed");
    await disconnect(guest);
    await edit(owner, 1, 1, "# final\n");
    await owner.getByText("Saved", { exact: true }).waitFor();
    const final = await text(owner);
    const timedId = new URL(owner.url()).searchParams.get("interview");
    const count = await edits.countDocuments({ sessionId: timedId });
    expect(count).toBeGreaterThan(0);
    await db
      .collection("sessions")
      .updateOne(
        { _id: timedId, ownerId, status: "live" },
        { $set: { deadline: new Date() } },
      );
    await finalCode(owner, final);
    await guest.context().setOffline(false);
    await finalCode(guest, final);
    await verifyEnding(timedId, final, count);
    await expect(removeButton).toBeVisible();
    await expect(owner.locator(".room-invites")).toHaveCount(0);
    console.log("Read-only final code after offline expiry passed");
    await testReplayScreen(db, url, ownerId, owner);
  } finally {
    await browser.close();
  }
}
