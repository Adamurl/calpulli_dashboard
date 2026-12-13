import { expect, test } from "@playwright/test";

test("staff authorizes verified spots before sending a selection email", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/vendors")}`,
  );
  await page.getByRole("link", { name: "Fixture Artisan" }).click();
  const access = page.getByRole("region", { name: "Spot selection access" });
  const email = access.getByRole("button", { name: "Send selection email" });
  await expect(email).toBeDisabled();
  await access
    .getByRole("checkbox", { name: "Zelle payment verified" })
    .check();
  await access.getByRole("spinbutton", { name: "Authorized spots" }).fill("2");
  await access.getByRole("button", { name: "Save access" }).click();
  await expect(access.getByRole("status")).toHaveText(
    "Spot selection access saved.",
  );
  await expect(email).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await email.click();
  await expect(access.getByRole("status")).toHaveText("Selection email sent.");
  const requests = await page.evaluate(() =>
    (
      window as unknown as {
        fixture: { calls: { path: string; method: string; body: string }[] };
      }
    ).fixture.calls.filter((call) => call.path.includes("/booking/staff/")),
  );
  expect(requests.find((call) => call.method === "PUT")?.body).toBe(
    JSON.stringify({ quantity: 2, paid: true }),
  );
  expect(requests.some((call) => call.path.endsWith("/invite"))).toBe(true);
  page.once("dialog", (dialog) => dialog.accept());
  await access.getByRole("button", { name: "Revoke selection access" }).click();
  await expect(access.getByRole("status")).toHaveText(
    "Selection access revoked. Existing assignments remain in place.",
  );
  const revoked = await page.evaluate(() =>
    (
      window as unknown as {
        fixture: { calls: { path: string; method: string }[] };
      }
    ).fixture.calls.some(
      (call) => call.path.endsWith("/revoke") && call.method === "POST",
    ),
  );
  expect(revoked).toBe(true);
});
