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
    candidateEmail: "alex+code@example.com",
    createdAt: new Date("2025-01-12T23:59:00Z"),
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
      author: index === 0 ? "owner" : "candidate",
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

  // Exercise each filter separately before combining them in the dashboard.
  async function list(filters) {
    const response = await owner.request.get(url + "/api/sessions", {
      params: filters,
    });
    expect(response.status()).toBe(200);
    return (await response.json()).data;
  }
  const match = await list({ email: "ALEX+code" });
  expect(match.items.map((item) => item.id)).toEqual([id]);
  expect((await list({ email: ".*" })).total).toBe(0);
  expect(
    (
      await list({
        createdFrom: "2025-01-12T23:59:00.000Z",
        createdBefore: "2025-01-13T00:00:00.000Z",
      })
    ).total,
  ).toBe(1);
  expect(
    (await list({ createdBefore: "2025-01-12T23:59:00.000Z" })).total,
  ).toBe(0);

  await owner.bringToFront();
  await owner.goto(url + "/?status=ended");
  const email = owner.getByLabel("Candidate email");
  const date = owner.getByLabel("Created on");
  const search = owner.getByRole("button", { name: "Search" });
  await email.fill("ALEX+CODE@");
  await date.fill("2025-01-15");
  await search.click();
  await expect(owner.getByText("No matching interviews")).toBeVisible();
  const localDay = await owner.evaluate(() => {
    const date = new Date("2025-01-12T23:59:00Z");
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  });
  await date.fill(localDay);
  await search.click();
  await expect(owner.locator(".interview-row")).toHaveCount(1);
  await expect(owner.locator(".interview-row .candidate-column")).toHaveText(
    "alex+code@example.com",
  );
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
  await owner.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(() =>
      owner
        .locator(".topbar")
        .evaluate((bar) => bar.getBoundingClientRect().top),
    )
    .toBe(0);
  await owner.evaluate(() => window.scrollTo(0, 0));
  const locked = await owner.evaluate(() => {
    const { editor } = window.monaco;
    return editor.getEditors()[0].getOption(editor.EditorOption.readOnly);
  });
  expect(locked).toBe(true);

  async function checkAllNotes() {
    await expect(notes.locator("p")).toHaveText([
      "Note at 1500",
      "Note at 4000",
    ]);
  }

  async function checkFrame(position, expectedCode) {
    await slider.fill(String(position));
    await expect
      .poll(() =>
        owner.evaluate(() => window.monaco.editor.getModels()[0].getValue()),
      )
      .toBe(expectedCode);
    await checkAllNotes();
  }

  await expect(owner.locator(".problem")).toHaveText("Test the replay");
  await expect(slider).toHaveValue("0");
  await checkAllNotes();
  await notes.last().getByRole("button").click();
  await expect(slider).toHaveValue("4000");
  const starts = owner.getByRole("button", {
    name: /Candidate started typing at/,
  });
  await expect(starts).toHaveCount(1);
  await starts.click();
  await expect(slider).toHaveValue("2000");
  const dots = owner.getByRole("button", { name: /Interviewer note at/ });
  await expect(dots).toHaveCount(2);
  await dots.last().click();
  await expect(slider).toHaveValue("4000");
  await checkAllNotes();
  await dots.first().click();
  await expect(slider).toHaveValue("1500");
  await checkAllNotes();
  await checkFrame(1000, "Hello World");
  await checkFrame(1500, "Hello World");
  await checkFrame(2000, "Hello JavaScript");
  await checkFrame(60000, "JavaScript");
  await expect(again).toBeVisible();
  await notes.first().getByRole("button").click();
  await expect(slider).toHaveValue("1500");
  await checkAllNotes();
  await owner
    .getByLabel("Jump to marker")
    .selectOption({ label: "Note 2 - 00:04" });
  await expect(slider).toHaveValue("4000");
  await checkFrame(0, "");

  await play.click();
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(0);
  await checkAllNotes();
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
  await checkAllNotes();
  expect(requests).toBe(1);

  await owner.getByRole("link", { name: "View summary" }).click();
  await expect(owner.getByText("Interview completed")).toBeVisible();
  await expect(owner.locator(".problem")).toHaveText("Test the replay");
  await owner.route("**" + endpoint, (route) => route.abort(), { times: 1 });
  await owner.getByRole("link", { name: "Watch replay" }).click();
  await owner.getByRole("button", { name: "Retry" }).click();
  await expect(slider).toHaveValue("0");
  await owner.getByRole("link", { name: "Back to interviews" }).click();
  await expect(email).toHaveValue("ALEX+CODE@");
  await expect(date).toHaveValue(localDay);
  await owner.getByRole("link", { name: "Clear filters" }).click();
  await expect(owner).toHaveURL(url + "/?status=ended");
  await row.getByRole("link", { name: "Replay" }).click();
  await expect(slider).toBeVisible();
  await owner.getByRole("link", { name: "CodaLive dashboard" }).click();
  await expect(owner).toHaveURL(url + "/");
  await expect(
    owner.getByRole("heading", { name: "Interviews" }),
  ).toBeVisible();
  console.log(
    "Replay frames, notes, playback controls, retry and navigation passed",
  );
}
