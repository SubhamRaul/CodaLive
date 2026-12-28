import { randomUUID } from "node:crypto";
import { expect as baseExpect } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 20000 });

// Fixed timestamps let us check the exact code and notes at each slider position.
export async function testReplayScreen(db, url, ownerId, owner) {
  const id = randomUUID();
  const startedAt = new Date(Date.now() - 60000);
  await db.collection("sessions").insertOne({
    _id: id,
    ownerId,
    title: "Timeline example",
    language: "javascript",
    durationMinutes: 1,
    problemStatement: "Test the replay",
    inviteHash: randomUUID(),
    status: "ended",
    createdAt: startedAt,
    startedAt,
    endedAt: new Date(startedAt.getTime() + 60000),
    finalCode: "JavaScript",
  });
  const edits = [
    { elapsedMs: 1000, offset: 0, deleteCount: 0, insertedText: "Hello World" },
    { elapsedMs: 2000, offset: 6, deleteCount: 5, insertedText: "Java" },
    { elapsedMs: 2000, offset: 10, deleteCount: 0, insertedText: "Script" },
    { elapsedMs: 4000, offset: 0, deleteCount: 6, insertedText: "" },
  ];
  await db.collection("edits").insertMany(
    edits.map((edit, index) => ({
      ...edit,
      sessionId: id,
      sequence: index + 1,
      updateId: randomUUID(),
    })),
  );
  for (const elapsedMs of [1500, 4000]) {
    await db.collection("notes").insertOne({
      sessionId: id,
      ownerId,
      elapsedMs,
      requestId: randomUUID(),
      createdAt: new Date(startedAt.getTime() + elapsedMs),
      text: "Note at " + elapsedMs,
    });
  }

  await owner.bringToFront();
  await owner.goto(url + "/?status=ended");
  const row = owner
    .locator(".interview-row")
    .filter({ hasText: "Timeline example" });
  const endpoint = "/api/sessions/" + id + "/replay";
  let requests = 0;
  owner.on("request", (request) => {
    if (request.url().endsWith(endpoint)) requests++;
  });

  await row.getByRole("link", { name: "Replay" }).click();
  const slider = owner.getByRole("slider", { name: "Replay position" });
  const notes = owner.locator(".private-notes li");
  const play = owner.getByRole("button", { name: "Play", exact: true });
  const pause = owner.getByRole("button", { name: "Pause" });
  const again = owner.getByRole("button", { name: "Play again" });
  await owner.locator(".monaco-editor").waitFor();
  const locked = await owner.evaluate(() => {
    const { editor } = window.monaco;
    return editor.getEditors()[0].getOption(editor.EditorOption.readOnly);
  });
  expect(locked).toBe(true);

  async function checkFrame(position, expectedCode, noteCount) {
    await slider.fill(String(position));
    await expect
      .poll(() =>
        owner.evaluate(() => window.monaco.editor.getModels()[0].getValue()),
      )
      .toBe(expectedCode);
    await expect(notes).toHaveCount(noteCount);
  }

  await checkFrame(1000, "Hello World", 0);
  await checkFrame(1500, "Hello World", 1);
  await expect(notes.first()).toContainText("Note at 1500");
  await checkFrame(2000, "Hello JavaScript", 1);
  await checkFrame(60000, "JavaScript", 2);
  await expect(again).toBeVisible();
  await notes.first().getByRole("button").click();
  await expect(slider).toHaveValue("1500");
  await expect(notes).toHaveCount(1);
  await checkFrame(0, "", 0);

  await play.click();
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(0);
  await pause.click();
  const pausedAt = await slider.inputValue();
  await owner.waitForTimeout(300);
  await expect(slider).toHaveValue(pausedAt);

  await play.click();
  await slider.fill("59800");
  await expect(again).toBeVisible();
  await expect(slider).toHaveValue("60000");
  await again.click();
  await pause.click();
  expect(Number(await slider.inputValue())).toBeLessThan(60000);
  expect(requests).toBe(1);

  await owner.getByRole("link", { name: "View summary" }).click();
  await expect(owner.getByText("Interview completed")).toBeVisible();
  await owner.route("**" + endpoint, (route) => route.abort(), { times: 1 });
  await owner.getByRole("link", { name: "Watch replay" }).click();
  await owner.getByRole("button", { name: "Retry" }).click();
  await expect(slider).toHaveValue("0");
  await owner.getByRole("link", { name: "Back to interviews" }).click();
  await expect(owner).toHaveURL(url + "/?status=ended");
  console.log(
    "Replay frames, notes, playback controls, retry and navigation passed",
  );
}
