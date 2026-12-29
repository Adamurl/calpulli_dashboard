import { expect, test } from "@playwright/test";

const entry =
  "/tests/live-fixture.html?path=/mexica-new-year/emails&vendor-emails";
const email = {
  id: "11111111-1111-4111-8111-111111111111",
  vendor_id: "22222222-2222-4222-8222-222222222222",
  vendor_name: "Fictional Crafts",
  event_year: 2027,
  occurred_at: "2026-12-01T12:00:00Z",
  category: "spot_selection",
  details: {
    subject: "Choose your spot",
    recipient: "crafts@example.invalid",
    body_text: "Your selection window is open.",
  },
};

test("staff can page, search, filter and read a sent vendor email", async ({
  page,
}) => {
  const records = Array.from({ length: 26 }, (_, i) => ({
    ...email,
    id: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    event_year: i === 25 ? 2026 : 2027,
    category: i === 25 ? "outreach" : "spot_selection",
    details: {
      ...email.details,
      subject: i === 25 ? "Invitation to apply" : `Choose your spot #${i + 1}`,
    },
  }));
  await page.route("**/api/v1/mny/emails**", async (route) => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    const params = new URL(request.url()).searchParams;
    const limit = Number(params.get("limit"));
    const offset = Number(params.get("offset"));
    const items = records.filter(
      (record) =>
        (!params.has("category") ||
          params.get("category") === record.category) &&
        (!params.has("event_year") ||
          params.get("event_year") === String(record.event_year)) &&
        record.details.subject.includes(params.get("q") ?? ""),
    );
    await route.fulfill({
      json: {
        items: items.slice(offset, offset + limit),
        total: items.length,
        limit,
        offset,
      },
    });
  });
  await page.goto(entry);
  await expect(
    page.getByRole("heading", { name: "Emails", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(
    page.getByRole("cell", { name: "Outreach", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filter by category" }).click();
  await page.getByRole("menuitemradio", { name: "Spot selection" }).click();
  await expect(page.getByText("25 emails")).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Search vendor emails" })
    .fill("  spot #21 ");
  await expect(page.getByText("1 email", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Choose your spot #21" }).click();
  const dialog = page.getByRole("dialog", { name: "Sent email" });
  await expect(dialog).toContainText("crafts@example.invalid");
  await expect(dialog).toContainText("Your selection window is open.");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Filter by event year" }).click();
  await page.getByRole("menuitemradio", { name: "2026" }).click();
  await expect(page.getByText("No emails match these filters.")).toBeVisible();
});

test("retry recovers a failed email list and opens a saved rich preview", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/v1/mny/emails**", async (route) => {
    if (fail) return route.fulfill({ status: 503, json: {} });
    const details = {
      ...email.details,
      preview: {
        body_html: "<strong>Saved HTML body</strong>",
        signature: null,
        attachment_names: ["Guide.pdf"],
      },
    };
    await route.fulfill({
      json: { items: [{ ...email, details }], total: 1, limit: 25, offset: 0 },
    });
  });
  await page.goto(entry);
  await expect(page.getByRole("alert")).toContainText("Please try again.");
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await page.getByRole("button", { name: "Choose your spot" }).click();
  const dialog = page.getByRole("dialog", { name: "Sent email" });
  await expect(dialog).toContainText("Saved HTML body");
  await expect(dialog).toContainText("Guide.pdf");
});
