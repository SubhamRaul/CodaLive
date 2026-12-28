import { expect } from "@playwright/test";

// Exercise the layout without sending a login request to Google.
export async function testAccountScreen(browser, url) {
  const page = await browser.newPage();
  try {
    await page.route("https://accounts.google.com/gsi/client", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.google = { accounts: { id: {
          initialize() {},
          renderButton(container, options) {
            const button = document.createElement("button");
            button.textContent = "Continue with Google";
            button.style.width = options.width + "px";
            container.appendChild(button);
          }
        } } };`,
      }),
    );
    await page.goto(url);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 840 });
      if (width === 390)
        await page.getByRole("button", { name: "Create account" }).click();
      const row = page.locator(".google-row");
      if (await row.getByText(/Google sign-in is unavailable/).count())
        continue;
      const google = row.getByRole("button");
      const field = await page
        .getByLabel("Email", { exact: true })
        .boundingBox();
      await expect(google).toBeVisible();
      await expect
        .poll(async () => {
          const button = await google.boundingBox();
          return (
            Math.abs(button.x - field.x) + Math.abs(button.width - field.width)
          );
        })
        .toBeLessThan(2);
    }
  } finally {
    await page.close();
  }
}
