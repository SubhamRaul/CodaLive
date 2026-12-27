import { chromium, expect as baseExpect } from "@playwright/test";
import { randomUUID, randomBytes, createHash } from "node:crypto";

const expect = baseExpect.configure({ timeout: 20000 });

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
    const owner = await browser.newPage();
    const guest = await browser.newPage();
    owner.setDefaultTimeout(60000);
    guest.setDefaultTimeout(60000);
    await owner
      .context()
      .addCookies([
        { name: "session", value: ownerCookie.slice("session=".length), url },
      ]);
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
          server.send(message);
        });
        server.onMessage((message) => {
          if (typeof message === "string" && message.includes("editor:update"))
            received++;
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
    await owner.getByRole("button", { name: "Start interview" }).click();
    for (const page of [owner, guest])
      await page.getByText("Synced", { exact: true }).waitFor();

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
    owner.once("dialog", (dialog) => dialog.accept());
    await owner.getByRole("button", { name: "End interview" }).click();
    for (const page of [owner, guest])
      await page.locator(".code-surface").waitFor({ state: "detached" });

    const ended = await db.collection("sessions").findOne({ _id: id });
    expect(ended.finalCode).toBe("print(42)");
    const history = await db
      .collection("edits")
      .find({ sessionId: id })
      .sort({ sequence: 1 })
      .toArray();
    expect(history.length).toBe(sent);
    let replay = "";
    for (const edit of history) {
      replay =
        replay.slice(0, edit.offset) +
        edit.insertedText +
        replay.slice(edit.offset + edit.deleteCount);
    }
    expect(replay).toBe(ended.finalCode);
    console.log("Two-tab recording matched final code");

    await owner.goto(url + "/?interview=new");
    await expect(owner.getByLabel("Programming language")).toHaveValue("");
    await owner.getByLabel("Interview title").fill("Open language test");
    await owner.getByLabel("Candidate email").fill("guest@example.com");
    await owner.getByLabel("Problem statement").fill("Use any language");
    await owner
      .getByRole("button", { name: "Create interview and send invite" })
      .click();
    const link = await owner.getByLabel("Candidate invite link").inputValue();
    await guest.goto(link);
    await guest.getByLabel("Your name").fill("Alex");
    await guest.getByRole("button", { name: "Join interview" }).click();
    await guest.getByText("Waiting for the interviewer to start.").waitFor();
    await owner.getByRole("button", { name: "Start interview" }).click();
    for (const page of [owner, guest])
      await page.getByText("Synced", { exact: true }).waitFor();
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
    await expect(owner.locator(".language-picker")).toHaveCount(0);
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
  } finally {
    await browser.close();
  }
}
