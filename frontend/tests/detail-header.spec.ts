import { expect, test } from "@playwright/test";

test("vendor detail header offers navigation and editing", async ({ page }) => {
  await page.route("**/mny/vendors/*/events?*", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 50, offset: 0 } }),
  );
  await page.goto("/tests/live-fixture.html?path=%2Fmexica-new-year%2Fvendors");
  await page.getByRole("link", { name: "Fixture Artisan" }).click();
  const header = page.locator(".topbar");
  await expect(
    header.getByRole("heading", { name: "Vendor details" }),
  ).toBeVisible();
  await expect(
    header.getByRole("button", { name: "Search workspace" }),
  ).toHaveCount(0);
  await expect(
    header.getByRole("button", { name: "Previous vendor" }),
  ).toBeDisabled();
  await expect(
    header.getByRole("button", { name: "Next vendor" }),
  ).toBeVisible();
  await header.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("dialog", { name: "Edit vendor" })).toBeVisible();
  await page
    .getByRole("dialog", { name: "Edit vendor" })
    .getByRole("button", { name: "Cancel" })
    .click();
  await header.getByRole("button", { name: "Go back" }).click();
  await expect(
    page.getByRole("textbox", { name: "Search vendors" }),
  ).toBeVisible();
});
