import { expect, test } from "@playwright/test";

test("introduces Rio publicly without private requests or microphone access", async ({ page }) => {
  const privateRequests: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) privateRequests.push(request.url());
  });
  await page.addInitScript(() => {
    const media = { requests: 0 };
    Object.defineProperty(window, "rioPublicMedia", { value: media });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        media.requests++;
        throw new Error("The public homepage cannot capture audio.");
      },
    });
  });
  const response = await page.goto("/");
  expect(response?.headers()["permissions-policy"]).toContain("microphone=()");
  await expect(page.getByRole("heading", { name: /Let your.*ideas flow/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute(
    "href",
    "/app",
  );
  await expect(page.getByRole("link", { name: "Let’s talk", exact: true })).toHaveAttribute(
    "href",
    "/app",
  );
  await expect(page.getByRole("link", { name: "Step into Rio", exact: true })).toHaveAttribute(
    "href",
    "/app",
  );
  await expect(page.getByRole("button", { name: "Settings", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Meet Rio", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /A conversation, with possibility/ }),
  ).toBeInViewport();
  await page.getByRole("heading", { name: /Make yourself at home/ }).scrollIntoViewIfNeeded();
  await expect(page.getByText("Credentials are encrypted.", { exact: false })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page
        .locator(".landing img")
        .evaluateAll((images) =>
          images.every(
            (image) =>
              image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
          ),
        ),
    )
    .toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => Reflect.get(window, "rioPublicMedia").requests)).toBe(0);
  expect(privateRequests).toEqual([]);
  expect(errors).toEqual([]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await page
      .locator(".landing-hero-art img")
      .evaluate((image) => getComputedStyle(image).animationName),
  ).toBe("none");
});

test("enters the private app through sign-in and returns to the public homepage", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (path === "/api/gateways") return route.fulfill({ json: { gateways: [] } });
    if (path === "/api/conversations") return route.fulfill({ json: { conversations: [] } });
    if (path === "/api/voice/settings") return route.fulfill({ json: { settings: null } });
    if (path === "/api/voice/sessions/current") return route.fulfill({ json: { session: null } });
    return route.fulfill({ status: 500 });
  });
  await page.goto("/");
  expect(calls).toEqual([]);
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Let it flow." })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your agents.", exact: true })).toBeVisible();
  expect(calls).toContain("/api/gateways");
  expect(calls).toContain("/api/voice/settings");
  await page.getByRole("button", { name: "Close settings", exact: true }).click();
  await page.getByRole("link", { name: "About Rio", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: /Let your.*ideas flow/ })).toBeVisible();
});
