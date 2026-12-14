import { expect, test } from "@playwright/test";

test("preview walks through verification and spot confirmation without sending requests", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/mny/booking/"))
      calls.push(request.url());
  });
  await page.goto("/vendor-spots/preview");
  await expect(page.getByText("Preview only.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /send verification code/i }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: /verify and continue/i }).click();
  await expect(
    page.getByRole("heading", { name: "Check your details" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Details are correct" }).click();
  await page.getByRole("button", { name: "Spot 1", exact: true }).click();
  await page.getByRole("button", { name: "Spot 2", exact: true }).click();
  await page.getByRole("button", { name: /hold selected spots/i }).click();
  await expect(page.getByText(/your hold expires in/i)).toBeVisible();
  await page.getByRole("button", { name: /confirm reservation/i }).click();
  await expect(page.getByText("Reservation confirmed")).toBeVisible();
  expect(calls).toEqual([]);
});

test("re-verification restores an existing hold and a reserved spot with missing label", async ({
  page,
}) => {
  await page.route("**/api/v1/mny/booking/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/invitation"))
      return route.fulfill({ json: { masked_email: "e***@example.com" } });
    if (path.endsWith("/verify"))
      return route.fulfill({ json: { session_token: "test-session" } });
    if (path.endsWith("/spots"))
      return route.fulfill({
        json: {
          vendor_name: "Example",
          event_year: 2027,
          authorized_count: 2,
          spots: [
            {
              id: "a",
              label: null,
              status: "mine_reserved",
              hold_expires_at: null,
            },
            {
              id: "b",
              label: "B",
              status: "mine_held",
              hold_expires_at: new Date(Date.now() + 120000).toISOString(),
            },
          ],
        },
      });
    return route.fulfill({ json: { status: "sent" } });
  });
  await page.goto("/vendor-spots#example-secret");
  await expect(page.getByText("e***@example.com")).toBeVisible();
  await page.getByRole("button", { name: /send verification code/i }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: /verify and continue/i }).click();
  await expect(page.getByText("Example", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Details are correct" }).click();
  await expect(page.getByText("Spots a")).toBeVisible();
  await expect(page.getByRole("button", { name: "Spot B" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByRole("button", { name: /confirm reservation/i }),
  ).toBeVisible();
});

test("preview can open each screen directly without sending requests", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/mny/booking/"))
      calls.push(request.url());
  });
  await page.goto("/vendor-spots/preview");
  const nav = page.getByRole("navigation", { name: "Preview screens" });
  for (const [button, heading] of [
    ["Code", "Check your email"],
    ["Details", "Check your details"],
    ["Spots", "Choose your spots"],
    ["Confirmation", "Spots confirmed"],
    ["Email", "Choose your vendor spots"],
  ]) {
    await nav.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
  expect(calls).toEqual([]);
});

test("test workspace labels reservations as fictional", async ({ page }) => {
  await page.route("**/api/v1/mny/booking/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/invitation"))
      return route.fulfill({ json: { masked_email: "t***@example.org" } });
    if (path.endsWith("/verify"))
      return route.fulfill({ json: { session_token: "fictional" } });
    if (path.endsWith("/spots"))
      return route.fulfill({
        json: {
          vendor_name: "Test vendor",
          event_year: 9999,
          authorized_count: 1,
          spots: [
            {
              id: "TEST:1",
              label: "Test 1",
              status: "available",
              hold_expires_at: null,
            },
          ],
        },
      });
    return route.fulfill({ json: { status: "sent" } });
  });
  await page.goto("/vendor-spots#fictional-token");
  await page.getByRole("button", { name: /send verification code/i }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: /verify and continue/i }).click();
  await expect(page.getByText(/spots are fictional/i)).toBeVisible();
  await expect(page.getByText("Test workspace", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Details are correct" }).click();
  await expect(page.getByRole("button", { name: "Spot Test 1" })).toBeVisible();
});
