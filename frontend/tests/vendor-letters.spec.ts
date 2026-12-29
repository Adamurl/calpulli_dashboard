import { expect, test } from "@playwright/test";

test("staff review a sample first and explicitly select and confirm a real recipient", async ({
  page,
}) => {
  const key = "application_invitation";
  const template = {
    key,
    name: "Invitation to apply",
    fields: ["application_link"],
    required: ["application_link"],
    revision: 0,
    updated_at: null,
    signature: null,
    subject: "Join us in 2027",
    body_html: "<p>{application_link}</p>",
    attachments: [
      {
        name: "Guide.pdf",
        content_type: "application/pdf",
        content_base64: "JVBERi0x",
      },
    ],
  };
  const recipient = {
    name: "Example",
    email: "studio@example.org",
    year: 2026,
    id: "44444444-4444-4444-8444-444444444444",
  };
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], limit: 100, total: 0, offset: 0 } }),
  );
  await page.route("**/api/v1/mny/vendor-templates**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith("/sample")
      ? {
          subject: template.subject,
          body_html: '<p>Sample message</p><a href="/vendor-map">Map</a>',
        }
      : path.endsWith("/draft")
        ? { ...template, body_html: "<p>Hi Example</p>" }
        : path.endsWith("/recipients")
          ? [recipient]
          : path.endsWith(key)
            ? template
            : [template];
    return route.fulfill({ json });
  });
  await page.goto(
    "/tests/live-fixture.html?letter-preview&path=/mexica-new-year/outreach",
  );
  await page.getByRole("button", { name: template.name }).click();
  await page.getByRole("button", { name: "Preview email" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Sample message")).toBeVisible();
  await expect(dialog.getByText("Guide.pdf")).toBeVisible();
  const send = dialog.getByRole("button", { name: "Send to this vendor" });
  await expect(send).toHaveCount(0);
  await dialog.getByRole("combobox").selectOption(recipient.id);
  await expect(dialog.getByText("Hi Example")).toBeVisible();
  await expect(send).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await send.click();
  await expect(dialog.getByRole("status")).toContainText(
    "Email sent to studio@example.org",
  );
  await expect(send).toHaveCount(0);
});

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
