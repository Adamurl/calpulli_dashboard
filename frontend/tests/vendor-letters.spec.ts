import { expect, test } from "@playwright/test";

test("current letters lead the list without the two superseded invitation drafts", async ({
  page,
}) => {
  const workflows = [
    ["payment", "Payment confirmation"],
    ["returning_spot", "Returning vendor spot preference"],
    ["application_invitation", "Invitation to apply"],
    ["booth_reminder", "Booth payment reminder"],
  ].map(([key, name]) => ({
    key,
    name,
    fields: [],
    required: [],
    revision: 0,
    updated_at: null,
    signature: null,
    subject: name,
    body_html: "<p>Hello</p>",
  }));
  const timestamp = "2026-12-15T12:00:00Z";
  const staff = "11111111-1111-4111-8111-111111111111";
  const items = [
    ["Invitation to apply", "Join us for Mexica New Year"],
    ["Application reminder", "A reminder for {vendor_name}"],
    ["Application reminder", "School vendor follow-up"],
  ].map(([name, subject], index) => ({
    id: "22222222-2222-4222-8222-22222222222" + index,
    name,
    subject,
    audience: "Eligible past vendors",
    fields: [],
    revision: 2,
    body_html: "<p>Hello</p>",
    created_at: timestamp,
    updated_at: timestamp,
    created_by: staff,
    updated_by: staff,
  }));
  await page.route("**/api/v1/mny/vendor-templates", (route) =>
    route.fulfill({ json: workflows }),
  );
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({
      json: { items, limit: 100, total: items.length, offset: 0 },
    }),
  );
  await page.goto(
    "/tests/live-fixture.html?letter-preview&path=/mexica-new-year/outreach",
  );
  await expect(page.locator("tbody .table-link")).toHaveText([
    "Booth payment reminder",
    "Invitation to apply",
    "Returning vendor spot preference",
    "Application reminder",
    "Payment confirmation",
  ]);
  await page
    .getByRole("button", { name: "Application reminder", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(items[2].id + "$"));
});
