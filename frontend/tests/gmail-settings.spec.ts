import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const entry = (path = "/settings") =>
  `/tests/live-fixture.html?path=${encodeURIComponent(path)}`;
const status = {
  connected: false,
  mailbox: "vendors@example.org",
  can_connect: true,
  missing_settings: [],
  email_provider: "gmail",
  test_mode: true,
  custom_test_recipients: true,
};

async function setupStatus(page: Page, data = status) {
  await page.route("**/api/gmail/status", (route) =>
    route.fulfill({ json: data }),
  );
}

test("Settings checks connection and preserves a browser binding cookie before Google navigation", async ({
  page,
}) => {
  let statusRelease = () => {};
  const waiting = new Promise<void>((resolve) => {
    statusRelease = resolve;
  });
  await page.route("**/api/gmail/status", async (route) => {
    await waiting;
    await route.fulfill({ json: status });
  });
  let connectCalls = 0;
  let connectRelease = () => {};
  const connecting = new Promise<void>((resolve) => {
    connectRelease = resolve;
  });
  await page.route("**/api/gmail/connect", async (route) => {
    connectCalls++;
    expect(route.request().method()).toBe("POST");
    expect(route.request().headers()["authorization"]).toBeTruthy();
    await connecting;
    await route.fulfill({
      json: {
        authorization_url:
          "https://accounts.google.com/o/oauth2/v2/auth?state=fictional",
      },
      headers: {
        "Set-Cookie":
          "calpulli_gmail_oauth=fictional-binding; HttpOnly; SameSite=Lax; Path=/api/gmail/callback",
      },
    });
  });
  await page.route("https://accounts.google.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<p>Fictional Google consent</p>",
    }),
  );
  await page.goto(entry());
  await expect(
    page.getByRole("status").filter({ hasText: "Checking Gmail connection" }),
  ).toBeAttached();
  expect(connectCalls).toBe(0);
  statusRelease();
  await expect(page.getByText("Not connected", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reset sample workspace" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Connect Gmail", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Opening Google" }),
  ).toBeDisabled();
  expect(connectCalls).toBe(1);
  connectRelease();
  await expect(page).toHaveURL(
    /^https:\/\/accounts.google.com\/o\/oauth2\/v2\/auth/,
  );
  const cookies = await page
    .context()
    .cookies("http://127.0.0.1:5173/api/gmail/callback");
  expect(
    cookies.find((cookie) => cookie.name === "calpulli_gmail_oauth")?.httpOnly,
  ).toBe(true);
});

test("Settings reports setup prerequisites without exposing secret entry fields", async ({
  page,
}) => {
  await setupStatus(page, {
    ...status,
    can_connect: false,
    missing_settings: ["GOOGLE_CLIENT_ID", "GMAIL_TOKEN_ENCRYPTION_KEY"],
  });
  await page.goto(entry());
  await expect(page.getByText("Setup needed", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Connect Gmail", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText("Google OAuth client ID", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".gmail-settings input")).toHaveCount(0);
});

test("Settings retries unavailable status and refreshes a connected mailbox", async ({
  page,
}) => {
  let failed = true;
  let connected = false;
  await page.route("**/api/gmail/status", (route) =>
    route.fulfill(
      failed ? { status: 503, json: {} } : { json: { ...status, connected } },
    ),
  );
  await page.goto(entry());
  await expect(page.getByRole("alert")).toContainText(
    "Unable to check the Gmail connection",
  );
  failed = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Not connected", { exact: true })).toBeVisible();
  connected = true;
  await page.getByRole("button", { name: "Refresh status" }).click();
  await expect(
    page.getByRole("button", { name: "Reconnect Gmail" }),
  ).toBeVisible();
  await expect(
    page.getByText("A saved connection does not verify inbox delivery.", {
      exact: false,
    }),
  ).toBeVisible();
});

test("Settings handles denied Gmail administration without a connect action", async ({
  page,
}) => {
  await page.route("**/api/gmail/status", (route) =>
    route.fulfill({ status: 403, json: {} }),
  );
  await page.goto(entry());
  await expect(
    page.getByRole("heading", { name: "Administrator access required" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Connect Gmail", exact: true }),
  ).toHaveCount(0);
});

test("Settings rejects an unexpected authorization destination and preserves retry", async ({
  page,
}) => {
  await setupStatus(page);
  await page.route("**/api/gmail/connect", (route) =>
    route.fulfill({
      json: {
        authorization_url:
          "https://accounts.google.com.evil.example/o/oauth2/v2/auth",
      },
    }),
  );
  await page.goto(entry());
  await page
    .getByRole("button", { name: "Connect Gmail", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Gmail connection could not start",
  );
  await expect(page).toHaveURL(/\/settings$/);
  await expect(
    page.getByRole("button", { name: "Connect Gmail", exact: true }),
  ).toBeEnabled();
});

test("Callback query is not proof of connection and settings fits a mobile screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupStatus(page);
  await page.goto(entry("/settings?gmail=connected"));
  await expect(page.getByText("Not connected", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Gmail connection saved.", { exact: false }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("Demo settings stays offline and retains sample reset", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/gmail/**", async (route) => {
    calls++;
    await route.abort();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo workspace" }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText("Demo only", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reset sample workspace" }),
  ).toBeVisible();
  expect(calls).toBe(0);
});

test("Settings offers sign-in when the staff session expires", async ({
  page,
}) => {
  await page.route("**/api/gmail/status", (route) =>
    route.fulfill({ status: 401, json: {} }),
  );
  await page.goto(entry());
  await expect(page.getByRole("alert")).toContainText(
    "Your session has expired",
  );
  await expect(
    page.getByRole("link", { name: "Sign in again" }),
  ).toHaveAttribute("href", "/login");
});
