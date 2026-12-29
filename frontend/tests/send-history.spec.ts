import { expect, test } from "@playwright/test";

const id = "55555555-5555-4555-8555-555555555555";
const root = "/mexica-new-year/outreach";
const historyPath = root + "/bulk-send-history";
const jobs = "**/api/v1/mny/outreach/jobs";
const job = {
  id,
  template_name: "Postcard invitation",
  event_year: 2027,
  template_revision: 3,
  approved_at: "2026-12-25T12:00:00Z",
  last_sent_at: "2026-12-25T12:06:00Z",
  intended_count: 5,
  counts: { sent: 1, failed: 1, uncertain: 1, queued: 1, claimed: 1 },
};
const items = ["sent", "failed", "uncertain", "queued", "claimed"].map(
  (status, index) => ({
    id: id.slice(0, -1) + index,
    status,
    vendor_name: "Shop " + index,
    recipient: status + "@example.org",
    updated_at: job.approved_at,
    attempts: status === "queued" ? 0 : 1,
    error_code:
      status === "failed"
        ? "provider_rejected"
        : status === "uncertain"
          ? "claim_expired"
          : null,
    message_id: "<message" + index + "@example.org>",
    subject: status === "queued" ? null : "Invitation for Shop " + index,
    body_text: status === "queued" ? null : "Hello Shop " + index + " <script>",
  }),
);
test("review recent batches and inspect unsuccessful recipients", async ({
  page,
}) => {
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 100, offset: 0 } }),
  );
  await page.route(jobs + "?**", (route) =>
    route.fulfill({
      json: {
        items: [job],
        total: 1,
        has_pending: true,
        totals: { recipients: 5, sent: 1, failed: 1, uncertain: 1, pending: 2 },
      },
    }),
  );
  await page.route(jobs + "/" + id + "/history", (route) =>
    route.fulfill({ json: { job, items } }),
  );
  await page.goto("/tests/live-fixture.html?path=" + root);
  const stats = page.getByRole("region", { name: "Recent bulk sends" });
  await expect(stats.locator(".trend-metric-value")).toHaveText([
    "5",
    "1",
    "1",
    "1",
    "2",
  ]);
  await stats.getByText("Bulk send history").click();
  await expect(page).toHaveURL(new RegExp(historyPath + "$"));
  await expect(
    page.getByRole("heading", { level: 1, name: "Bulk send history" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh" })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: /4:06 AM/ })).toBeVisible();
  await expect(page.getByText("2027 · Revision 3")).toBeVisible();
  await page.getByRole("button", { name: job.template_name }).click();
  await expect(
    page.getByRole("table", { name: "Bulk send recipients" }).getByRole("row"),
  ).toHaveCount(6);
  await page.getByRole("button", { name: "Filter by outcome" }).click();
  await page.getByRole("menuitemradio", { name: "All except sent" }).click();
  await expect(page.getByText("sent@example.org")).toHaveCount(0);
  await page.getByText("failed@example.org").click();
  const dialog = page.getByRole("dialog", { name: "Email details" });
  await expect(dialog).toContainText("Invitation for Shop 1");
  await expect(dialog).toContainText("Hello Shop 1 <script>");
  await expect(dialog).toContainText("No more retries are scheduled");
  await page.keyboard.press("Escape");
  await page.getByText("queued@example.org").click();
  await expect(dialog).toContainText("No email attempt");
  await page.keyboard.press("Escape");
  await page
    .getByRole("searchbox", { name: "Search recipients" })
    .fill("Shop 2");
  await page.getByText("uncertain@example.org").click();
  await expect(dialog).toContainText("<message2@example.org>");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(
    page.getByRole("heading", { name: "Bulk send history" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(stats).toBeVisible();
});
test("history deep link recovers from failure without reporting zero sends", async ({
  page,
}) => {
  let fail = true;
  await page.route(jobs + "?**", (route) =>
    route.fulfill(
      fail
        ? { status: 503, json: {} }
        : {
            json: {
              items: [],
              total: 0,
              has_pending: false,
              totals: {
                recipients: 0,
                sent: 0,
                failed: 0,
                uncertain: 0,
                pending: 0,
              },
            },
          },
    ),
  );
  await page.goto("/tests/live-fixture.html?path=" + root + "/sends");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(historyPath + "$"));
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No bulk sends yet.")).toBeVisible();
});

test("mobile batch detail refreshes pending outcomes and opens the saved email", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  let finished = false;
  let loads = 0;
  await page.route(jobs + "/" + id + "/history", (route) => {
    loads++;
    return route.fulfill({
      json: {
        job: {
          ...job,
          last_sent_at: finished ? job.last_sent_at : null,
          intended_count: 1,
          counts: {
            sent: finished ? 1 : 0,
            queued: finished ? 0 : 1,
            failed: 0,
            claimed: 0,
            uncertain: 0,
          },
        },
        items: [items[finished ? 0 : 3]],
      },
    });
  });
  await page.goto("/tests/live-fixture.html?path=" + historyPath + "/" + id);
  await expect(page.getByText("queued@example.org")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  finished = true;
  await page.clock.fastForward(11000);
  await page.getByText("sent@example.org").click();
  await expect(page.getByRole("dialog")).toContainText("Sent message");
  await expect(page.getByRole("dialog")).toContainText("Invitation for Shop 0");
  await page.clock.fastForward(11000);
  expect(loads).toBe(2);
});

test("sample batches use the shared controls and keep filters on return", async ({
  page,
}) => {
  const network: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/"))
      network.push(request.url());
  });
  await page.goto("/tests/bulk-send-preview.html");
  const preview = page.frameLocator("iframe");
  const table = preview.getByRole("table", { name: "Bulk sends" });
  await expect(table.getByRole("row")).toHaveCount(8);
  const template = table.getByRole("columnheader", { name: "Template name" });
  const sent = table.getByRole("columnheader", { name: "Sent", exact: true });
  expect((await template.boundingBox())!.width).toBeGreaterThan(
    (await sent.boundingBox())!.width * 2,
  );
  await preview
    .getByRole("button", { name: "Filter batches by outcome" })
    .click();
  await preview.getByRole("menuitemradio", { name: "With failures" }).click();
  await expect(table.getByRole("row")).toHaveCount(4);
  const input = preview.getByRole("searchbox", { name: "Search bulk sends" });
  await input.fill("returning");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(preview.locator(".trend-metric-value")).toHaveText([
    "44",
    "38",
    "2",
    "1",
    "3",
  ]);
  await table.getByText("Invitation to returning vendors").click();
  await expect(
    preview.getByRole("heading", { name: "Bulk send details" }),
  ).toBeVisible();
  await preview.getByText("agave@example.org").click();
  await expect(preview.getByRole("dialog")).toContainText(
    "Hello Agave Paper Studio",
  );
  await preview.getByRole("button", { name: "Close dialog" }).click();
  await preview.getByRole("button", { name: "Go back" }).click();
  await expect(input).toHaveValue("returning");
  await expect(table.getByRole("row")).toHaveCount(2);
  await preview.getByRole("button", { name: "Columns" }).click();
  await preview.getByRole("button", { name: "Show Approved column" }).click();
  await expect(
    table.getByRole("columnheader", { name: "Approved" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await preview.getByRole("button", { name: "Go back" }).click();
  await expect(
    preview.getByRole("button", { name: "Application approval", exact: true }),
  ).toBeVisible();
  await expect(preview.getByRole("alert")).toHaveCount(0);
  expect(network).toEqual([]);
});

test("live outcome filters pick up new failures and recover a shrinking last page", async ({
  page,
}) => {
  await page.clock.install();
  let failures = 0;
  let pending = 26;
  await page.route(jobs + "?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get("offset"));
    const outcome = params.get("outcome");
    const failedCount = outcome === "pending" ? 0 : failures;
    const queued = outcome === "failed" ? 0 : pending;
    const total = failedCount + queued;
    const rows = Array.from({ length: total }, (_, i) => ({
      ...job,
      id: id.slice(0, -2) + String(i).padStart(2, "0"),
      template_name: "Invitation " + (i + 1),
      intended_count: 1,
      last_sent_at: null,
      counts: {
        sent: 0,
        failed: Number(i < failedCount),
        queued: Number(i >= failedCount),
        claimed: 0,
        uncertain: 0,
      },
    }));
    return route.fulfill({
      json: {
        items: rows.slice(offset, offset + 25),
        total,
        has_pending: pending > 0,
        totals: {
          recipients: total,
          sent: 0,
          failed: failedCount,
          uncertain: 0,
          pending: queued,
        },
      },
    });
  });
  await page.goto("/tests/live-fixture.html?path=" + historyPath);
  const filter = page.getByRole("button", {
    name: "Filter batches by outcome",
  });
  await filter.click();
  await page.getByRole("menuitemradio", { name: "With failures" }).click();
  await expect(page.getByText("No matching batches.")).toBeVisible();
  failures = 1;
  await page.clock.fastForward(11000);
  await expect(
    page.getByRole("button", { name: "Invitation 1", exact: true }),
  ).toBeVisible();
  await filter.click();
  await page.getByRole("menuitemradio", { name: "With pending sends" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Invitation 26")).toBeVisible();
  pending = 25;
  await page.clock.fastForward(11000);
  await expect(page.getByText("Page 1 of 1")).toBeVisible();
  await expect(page.getByText("Invitation 25")).toBeVisible();
});
