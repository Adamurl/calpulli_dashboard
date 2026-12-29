import { expect, test } from "@playwright/test";

const index = "/mexica-new-year/applications";
const archive = "44444444-4444-4444-8444-444444444444";
const historical = `${index}/${archive}?event_year=2026`;

test.beforeEach(async ({ page }) => {
  await page.route("**/mny/vendors/*/events?*", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 50, offset: 0 } }),
  );
});

test("section editors save contact and online presence independently", async ({
  page,
}) => {
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  await page.getByRole("link", { name: "Fixture Artisan" }).click();
  await page
    .getByRole("button", { name: "Edit contact and business address" })
    .click();
  const contact = page.getByRole("dialog", {
    name: "Edit contact and business address",
  });
  await expect(
    contact.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await contact.getByLabel("Contact name").fill("New Contact");
  await contact.getByLabel("Phone").fill("555-0100");
  await contact.getByLabel("Business address").fill("123 Main Street");
  await expect(
    contact.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await contact.getByRole("button", { name: "Save", exact: true }).click();
  await expect(contact).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "New Contact", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("123 Main Street")).toBeVisible();

  await page.getByRole("button", { name: "Edit online presence" }).click();
  const online = page.getByRole("dialog", { name: "Edit online presence" });
  await expect(
    online.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await online.getByLabel("Website").fill("https://example.org");
  await online.getByLabel("Total followers").fill("6400");
  await online.getByRole("button", { name: "Save", exact: true }).click();
  await expect(online).toBeHidden();
  const presence = page.getByRole("region", { name: "Online Presence" });
  await expect(presence.getByText("6,400")).toBeVisible();
  await expect(
    presence.getByRole("link", { name: /Website:/ }),
  ).toHaveAttribute("href", "https://example.org/");
});

test("vendor type draft can be cancelled before saving", async ({ page }) => {
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  await page.getByRole("link", { name: "Fixture Artisan" }).click();
  await page.getByRole("button", { name: /^Vendor type:/ }).click();
  await page.getByRole("menuitemradio", { name: "Food", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Vendor type: Food" }),
  ).toBeVisible();
  const bar = page.getByRole("region", { name: "Unsaved changes" });
  await expect(bar).toHaveCSS("position", "fixed");
  await bar.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.getByRole("button", { name: "Vendor type: Craft" }),
  ).toBeVisible();
  const writes = await page.evaluate(() =>
    window.fixture.calls.filter((call) => call.method === "PATCH"),
  );
  expect(writes).toHaveLength(0);
});

test("payment changes require confirmation", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T12:00:00Z"));
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  await page.getByRole("link", { name: "Fixture Artisan" }).click();
  await page.getByRole("button", { name: /^Vendor type:/ }).click();
  await page.getByRole("menuitemradio", { name: "Food", exact: true }).click();
  await page
    .getByRole("region", { name: "Unsaved changes" })
    .getByRole("button", { name: "Save" })
    .click();
  const payment = page.getByRole("region", { name: "Payment" });
  const changes = page.getByRole("region", { name: "Unsaved changes" });
  const writes = () =>
    page.evaluate(
      () =>
        window.fixture.calls.filter((call) => call.method === "PATCH").length,
    );
  await page.getByRole("button", { name: "Mark as paid", exact: true }).click();
  await expect(changes).toContainText("Confirm payment");
  await changes.getByRole("button", { name: "Cancel" }).click();
  expect(await writes()).toBe(1);
  await page.getByRole("button", { name: "Payment options" }).click();
  await page.getByRole("menuitem", { name: "Partial payment" }).click();
  const editor = page.getByRole("dialog", { name: "Partial payment" });
  await editor.getByLabel("Total amount paid").fill("125.50");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(changes).toContainText("$125.50");
  expect(await writes()).toBe(1);
  await changes.getByRole("button", { name: "Save" }).click();
  await expect(payment.getByText("$125.50")).toBeVisible();
  await expect(payment.getByText("Partial payment")).toBeVisible();
  await page.getByRole("button", { name: "Mark as paid", exact: true }).click();
  await changes.getByRole("button", { name: "Save" }).click();
  await expect(payment.getByText("Partial payment")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Paid", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Payment actions" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Edit payment" }),
  ).toBeVisible();
});

test("vendor detail saves decisions and normalized types without sending letters", async ({
  page,
}) => {
  const id = "33333333-3333-4333-8333-000000000000";
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent(`${index}/${id}`)}`,
  );
  const review = page.getByRole("region", { name: "Application review" });
  const save = page
    .getByRole("region", { name: "Unsaved changes" })
    .getByRole("button", { name: "Save" });
  await review.getByRole("button", { name: "Accept", exact: true }).click();
  await save.click();
  await expect(review.getByRole("heading")).toHaveText(
    "Approval email pending",
  );
  await expect(
    review.getByRole("button", { name: "Send email" }),
  ).toBeVisible();
  await review
    .getByRole("button", { name: "More application actions" })
    .click();
  await page.getByRole("menuitem", { name: "Denied", exact: true }).click();
  await save.click();
  await expect(review.getByRole("heading")).toHaveText("Denied");
  await expect(
    review.getByRole("button", { name: "Update payment" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /^Vendor type:/ }).click();
  await page.getByRole("menuitemradio", { name: "Food", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Vendor type: Food", exact: true }),
  ).toBeVisible();
  const unsaved = page.getByRole("region", { name: "Unsaved changes" });
  await expect(unsaved).toBeVisible();
  await unsaved.getByRole("button", { name: "Save" }).click();
  await expect(unsaved).toBeHidden();
  await expect(page.getByText(/Preview only/)).toHaveCount(0);
  const writes = await page.evaluate(() =>
    window.fixture.calls.filter((call) => call.method !== "GET"),
  );
  expect(writes.map((call) => call.path)).toEqual([
    `/api/v1/mny/vendors/${id}/decision`,
    `/api/v1/mny/vendors/${id}/decision`,
    `/api/v1/mny/vendors/${id}`,
  ]);
  expect(JSON.parse(writes[2].body)).toMatchObject({
    category: "Food",
    expected_category: "Craft",
  });
  await expect(
    review.getByRole("button", { name: "Send email" }),
  ).toBeVisible();
});

test("Hold keeps the vendor category and can be replaced by an acceptance decision", async ({
  page,
}) => {
  const id = "33333333-3333-4333-8333-000000000000";
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent(`${index}/${id}`)}`,
  );
  const review = page.getByRole("region", { name: "Application review" });
  await review
    .getByRole("button", { name: "More application actions" })
    .click();
  await page.getByRole("menuitem", { name: "Hold", exact: true }).click();
  const save = page
    .getByRole("region", { name: "Unsaved changes" })
    .getByRole("button", { name: "Save" });
  await save.click();
  await expect(
    review.getByRole("heading", { name: "On hold", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Vendor type: Craft", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Application placed on hold. Follow up with this vendor later.",
    ),
  ).toBeVisible();
  await review
    .getByRole("button", { name: "More application actions" })
    .click();
  await expect(
    page.getByRole("menuitem", { name: "Hold", exact: true }),
  ).toBeDisabled();
  await expect(review.getByRole("button", { name: "Send email" })).toHaveCount(
    0,
  );
  await page.getByRole("menuitem", { name: "Accepted", exact: true }).click();
  await save.click();
  await expect(
    review.getByRole("heading", { name: "Approval email pending" }),
  ).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Send email" }),
  ).toBeVisible();
  const writes = await page.evaluate(() =>
    window.fixture.calls.filter((call) => call.method !== "GET"),
  );
  expect(writes).toHaveLength(2);
  expect(JSON.parse(writes[0].body)).toEqual({
    status: "hold",
    expected_stage: "applied",
  });
  expect(JSON.parse(writes[1].body)).toEqual({
    status: "accepted",
    expected_stage: "hold",
  });
});

test("vendor type menus exclude retired categories and category edits do not accept vendors", async ({
  page,
}) => {
  const id = "33333333-3333-4333-8333-000000000000";
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent(`${index}/${id}`)}`,
  );
  await page.getByRole("button", { name: /^Vendor type:/ }).click();
  for (const name of ["Food Hold", "Hold", "Other", "Small", "Craft"]) {
    await expect(
      page.getByRole("menuitemradio", { name, exact: true }),
    ).toHaveCount(0);
  }
  await page
    .getByRole("menuitemradio", { name: "Arts & Crafts", exact: true })
    .click();
  await page
    .getByRole("region", { name: "Unsaved changes" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Application review" })
      .getByRole("heading", { name: "Awaiting decision", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Email thread", exact: true }),
  ).toHaveCount(0);
});

test("the vendor table paginates and searches independently of year totals", async ({
  page,
}) => {
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  const stats = page.getByRole("region", { name: "2027 vendor statistics" });
  const table = page.getByRole("table");
  await expect(stats.getByText("21", { exact: true })).toBeVisible();
  await expect(stats.getByText("$0.00", { exact: true })).toBeVisible();
  await expect(stats.getByText("0", { exact: true })).toBeVisible();
  await expect(stats.getByText("-", { exact: true })).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Filter by application status" }),
  ).toHaveText("All");
  await expect(table.getByRole("checkbox")).toHaveCount(22);
  await expect(table.getByRole("columnheader").nth(1)).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  const status = table.getByRole("columnheader").last();
  await expect(status).toHaveText("Application status");
  await expect(status).toHaveCSS("text-align", "left");
  await expect(status.getByRole("button")).toHaveCount(0);
  await expect(
    table
      .getByRole("row")
      .filter({ hasText: "Fixture Artisan" })
      .getByRole("cell")
      .nth(6),
  ).toHaveText("-");
  await expect(
    page.getByRole("button", { name: "Rows per page", exact: true }),
  ).toContainText("25");
  await expect(table.getByRole("row")).toHaveCount(22);
  await expect(page.getByText("Page 1 of 1")).toBeVisible();
  await page.getByRole("textbox", { name: "Search vendors" }).fill("Fixture");
  await expect(table.getByRole("link")).toHaveText(["Fixture Artisan"]);
  await expect(stats.getByText("21", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Fixture Artisan" }).press("Enter");
  await expect(page.getByText("Handmade baskets")).toBeVisible();
  await expect(page.getByText("5,000", { exact: true })).toBeVisible();
  const payment = page.getByRole("region", { name: "Payment" });
  await expect(payment.locator(".vendor-payment-paid")).toContainText(
    "Unknown",
  );
  await page.goBack();
  await expect(
    page.getByRole("textbox", { name: "Search vendors" }),
  ).toHaveValue("Fixture");
  await page.getByRole("button", { name: "Event year, 2027" }).press("Enter");
  await expect(
    page.getByRole("menuitemradio", { name: /^20[0-9]{2}$/ }),
  ).toHaveCount(2);
  await expect(page.getByRole("menuitemradio", { name: "2027" })).toBeChecked();
  await page.getByRole("menuitemradio", { name: "2026" }).click();
  await expect(page).toHaveURL(`${index}?event_year=2026`);
  await expect(table.getByRole("row").last().getByRole("cell")).toHaveText([
    "",
    "-",
    "Archived Vendor",
    "Fixture Vendor Contact",
    "Craft",
    "2",
    "f14, 15",
    "-",
  ]);
  await expect(
    page
      .getByRole("region", { name: "2026 vendor statistics" })
      .getByText("$125.50"),
  ).toBeVisible();
});

test("an archived vendor keeps its year through login, refresh, and return to list", async ({
  page,
}) => {
  const html = await (
    await page.request.get("/tests/live-fixture.html")
  ).text();
  await page.route("**/mexica-new-year/applications/**", (route) =>
    route.request().isNavigationRequest()
      ? route.fulfill({ body: html, contentType: "text/html" })
      : route.continue(),
  );
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent(historical)}&signed-out`,
  );
  await expect(
    page.getByRole("heading", { name: "Welcome back." }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get("next")).toBe(historical);
  await page.evaluate(() => window.fixture.signInAgain());
  await expect(page).toHaveURL(historical);
  await expect(
    page.getByRole("heading", { name: "Archived Vendor" }),
  ).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(historical);
  await expect(page.getByText("A fictional note.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Payment" }).getByText("$125.50"),
  ).toHaveCount(1);
  await expect(
    page.getByRole("table", { name: "Assigned spots" }).getByRole("rowheader"),
  ).toHaveText(["f14", "15"]);
  await expect(page.getByText("Acceptance email sent")).toBeVisible();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(page).toHaveURL(`${index}?event_year=2026`);
  await expect(
    page.getByRole("link", { name: "Archived Vendor" }),
  ).toBeVisible();
});

test("a failed table can be retried without hiding the event totals", async ({
  page,
}) => {
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  const stats = page.getByRole("region", { name: "2027 vendor statistics" });
  await expect(stats.getByText("21", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Fixture Artisan" }),
  ).toBeVisible();
  await page.evaluate(() =>
    Object.assign(window.fixture, { vendorFailure: true }),
  );
  await page.getByRole("textbox", { name: "Search vendors" }).fill("Fixture");
  await expect(page.getByRole("alert")).toContainText(
    "Unable to verify workspace access or load data",
  );
  await expect(stats.getByText("21", { exact: true })).toBeVisible();
  await page.evaluate(() =>
    Object.assign(window.fixture, { vendorFailure: false }),
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("link", { name: "Fixture Artisan" }),
  ).toBeVisible();
});

test("a vendor profile keeps edits and notes when browsing neighboring records", async ({
  page,
}) => {
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  await page.getByRole("link", { name: "Fixture Artisan" }).click();
  await expect(
    page.locator(".vendor-detail").getByText("Applied", { exact: true }),
  ).toBeVisible();
  const payment = page.getByRole("region", { name: "Payment" });
  const overview = page.getByRole("region", { name: "Business overview" });
  await expect(payment.getByText("Subtotal", { exact: true })).toBeVisible();
  await expect(payment.getByText("Paid", { exact: true })).toBeVisible();
  await expect(payment.getByText("1 booth", { exact: true })).toBeVisible();
  await expect(overview.getByText("Fixture community")).toBeVisible();
  await expect(overview.getByText("Handmade baskets")).toBeVisible();
  const onlinePresence = page.getByRole("region", { name: "Online Presence" });
  await expect(
    onlinePresence.getByRole("link", { name: /Instagram:/ }),
  ).toBeVisible();
  await expect(
    onlinePresence.getByRole("link", { name: /Facebook:/ }),
  ).toBeVisible();
  await expect(
    onlinePresence.getByRole("link", { name: /Website:/ }),
  ).toBeVisible();
  await expect(overview.getByText("Instagram")).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Mexica New Year tools" }),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Presentation tools" }),
  ).toBeHidden();
  await expect(page.getByText("Application received")).toBeVisible();
  await expect(
    onlinePresence.getByRole("link", { name: "Instagram: @fixture.art" }),
  ).toHaveAttribute("href", "https://www.instagram.com/fixture.art/");
  const actions = page.locator(".detail-actions").getByRole("button");
  await expect(actions.nth(0)).toHaveAccessibleName("Email vendor");
  await expect(actions.nth(1)).toHaveAccessibleName("Edit");
  await expect(actions.nth(2)).toHaveAccessibleName("Previous vendor");
  await expect(actions.nth(3)).toHaveAccessibleName("Next vendor");
  await expect(
    page.getByRole("button", { name: "Previous vendor" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit vendor" });
  await editor.getByLabel("Business name").fill("Fixture Artist");
  await editor.getByLabel("Requested space").fill("10 x 20");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Fixture Artist/ }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Internal note" })
    .fill("Confirm the booth size.");
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await page.getByRole("button", { name: "Next vendor" }).click();
  await expect(
    page.getByRole("heading", { name: /Sample Vendor 1 Applied/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Previous vendor" }).click();
  await expect(page.getByText("Confirm the booth size.")).toBeVisible();
  await expect(page.getByText("10 x 20")).toBeVisible();
  await expect(payment.getByText("1 booth", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Assigned spots" }).getByRole("row"),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(
    page.getByRole("link", { name: "Fixture Artist" }),
  ).toBeVisible();
});

test("application status shows only the furthest milestone", async ({
  page,
}) => {
  const table = page.getByRole("table", { name: "Vendor applications" });
  const row = table.getByRole("row").filter({
    has: page.getByRole("link", { name: "Sample Vendor 2", exact: true }),
  });
  for (const [flag, expected] of [
    ["", "Accepted"],
    ["paid-pair", "Paid"],
    ["spot-map-test", "Spot selected"],
  ]) {
    await page.goto(
      `/tests/live-fixture.html?path=${encodeURIComponent(index)}&${flag}`,
    );
    await expect(row.getByRole("cell").last().locator(".badge")).toHaveText([
      expected,
    ]);
    const filter = page.getByRole("button", {
      name: "Filter by application status",
    });
    await filter.click();
    await page
      .getByRole("menuitemradio", { name: expected, exact: true })
      .click();
    await expect(filter).toHaveText(expected);
    await expect(table.getByRole("link")).toHaveText(["Sample Vendor 2"]);
    await filter.click();
    await page
      .getByRole("menuitemradio", {
        name: expected === "Accepted" ? "Hold" : "Accepted",
        exact: true,
      })
      .click();
    await expect(table.getByRole("link")).toHaveCount(0);
  }
  await expect(
    table.getByRole("columnheader", { name: "Paid before deadline" }),
  ).toHaveCount(0);
});

test("vendor stage filters and sorting cover the complete year", async ({
  page,
}) => {
  page.setDefaultTimeout(3000);
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  const table = page.getByRole("table", { name: "Vendor applications" });
  const stage = page.getByRole("button", {
    name: "Filter by application status",
  });
  await stage.click();
  await page.getByRole("menuitemradio", { name: "Accepted" }).click();
  await expect(table.getByRole("link")).toHaveText(["Sample Vendor 2"]);
  await stage.click();
  await page.getByRole("menuitemradio", { name: "Denied" }).click();
  await expect(table.getByRole("link")).toHaveText(["Sample Vendor 3"]);
  await stage.click();
  await page.getByRole("menuitemradio", { name: "All", exact: true }).click();
  await page
    .getByRole("button", { name: "Rows per page", exact: true })
    .click();
  await page.getByRole("menuitemradio", { name: "5", exact: true }).click();
  await expect(table.getByRole("link")).toHaveCount(5);
  await expect(page.getByText("Page 1 of 5")).toBeVisible();
  await page.getByRole("button", { name: "Sort by vendor" }).press("Enter");
  await page.getByRole("button", { name: "Sort by vendor" }).press("Enter");
  await expect(table.getByRole("link").first()).toHaveText("Sample Vendor 20");
  await page.getByRole("button", { name: "Columns", exact: true }).click();
  await page
    .getByRole("button", { name: "Show Paid before deadline column" })
    .click();
  await page
    .getByRole("button", { name: "Reorder Application status" })
    .press("ArrowUp");
  await expect(table.getByRole("columnheader").last()).toHaveText(
    "Paid before deadline",
  );
  await page.getByRole("button", { name: "Show Vendor type column" }).click();
  await expect(
    table.getByRole("columnheader", { name: "Vendor type" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Sort by, Vendor" }).click();
  await page
    .getByRole("menuitemradio", { name: "Application status", exact: true })
    .click();
  await page.getByRole("menuitemradio", { name: "Denied to applied" }).click();
  await expect(table.getByRole("link").first()).toHaveText("Sample Vendor 3");
});

test("the select-all checkbox clears the vendor selection", async ({
  page,
}) => {
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  const selectAll = page.getByRole("checkbox", {
    name: "Select all vendors on this page",
  });
  const checkboxSize = await selectAll.boundingBox();
  const firstRow = page
    .getByRole("table", { name: "Vendor applications" })
    .getByRole("row")
    .nth(1);
  const cellPositions = await firstRow.getByRole("cell").evaluateAll((cells) =>
    cells.map((cell) => ({
      x: cell.getBoundingClientRect().x,
      width: cell.getBoundingClientRect().width,
    })),
  );
  await selectAll.check();
  expect(await selectAll.boundingBox()).toEqual(checkboxSize);
  expect(
    await firstRow.getByRole("cell").evaluateAll((cells) =>
      cells.map((cell) => ({
        x: cell.getBoundingClientRect().x,
        width: cell.getBoundingClientRect().width,
      })),
    ),
  ).toEqual(cellPositions);
  await expect(page.getByText("21 selected", { exact: true })).toBeVisible();
  await selectAll.uncheck();
  await expect(selectAll).not.toBeChecked();
  await expect(page.getByText("21 selected", { exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Bulk edit" })).toBeHidden();
});

test("selected vendors can be edited together", async ({ page }) => {
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  await page
    .getByRole("checkbox", { name: "Select vendor Fixture Artisan" })
    .check();
  await page
    .getByRole("checkbox", {
      name: "Select vendor Sample Vendor 1",
      exact: true,
    })
    .check();
  await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Bulk edit" }).click();
  await expect(page).toHaveURL(/\/applications\/bulk-edit\?/);
  const editor = page.getByRole("region", { name: "Bulk edit 2 vendors" });
  await expect(
    page.getByText("Set application status for all selected"),
  ).toHaveCount(0);
  for (const name of ["Fixture Artisan", "Sample Vendor 1"]) {
    await editor
      .getByRole("button", {
        name: `Application status for ${name}`,
        exact: true,
      })
      .click();
    await page
      .getByRole("menuitemradio", { name: "Accepted", exact: true })
      .click();
  }
  await editor
    .getByRole("button", {
      name: "Vendor category for Fixture Artisan",
      exact: true,
    })
    .click();
  await page
    .getByRole("menuitemradio", { name: "Arts & Crafts", exact: true })
    .click();
  await editor.getByLabel("Requested spots for Fixture Artisan").fill("2");
  const bar = page.getByRole("region", { name: "Unsaved changes" });
  await expect(bar).toBeVisible();
  const changed = editor
    .getByLabel("Requested spots for Fixture Artisan")
    .locator("..");
  await expect(changed.locator(".vendor-cell-before")).toHaveText("1");
  await editor.getByLabel("Vendor category for Fixture Artisan").focus();
  const cell = editor
    .getByLabel("Vendor category for Fixture Artisan")
    .locator("xpath=..")
    .locator("xpath=..");
  await expect(cell).toHaveCSS("outline-color", "rgb(75, 128, 255)");
  await expect(cell).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await bar.getByRole("button", { name: "Save", exact: true }).click();
  await expect(bar).toBeHidden();
  await expect(page.getByText("Saved changes to 2 vendors.")).toBeVisible();
  await editor.getByRole("button", { name: "Back to vendors" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Fixture Artisan" }),
  ).toContainText("Arts & Crafts");
  await page
    .getByRole("button", { name: "Filter by application status" })
    .click();
  await page.getByRole("menuitemradio", { name: "Accepted" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Fixture Artisan" }),
  ).toContainText("Accepted");
});

test("bulk edits survive failed saves and Discard restores the saved values", async ({
  page,
}) => {
  const id = "33333333-3333-4333-8333-000000000000";
  const path = `${index}/bulk-edit?event_year=2027&ids=${id}`;
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(path)}`);
  const editor = page.getByRole("region", { name: "Bulk edit 1 vendors" });
  const type = editor.getByLabel("Vendor category for Fixture Artisan");
  await type.click();
  await page.getByRole("menuitemradio", { name: "Food", exact: true }).click();
  await page.evaluate(() => {
    window.fixture.bulkFailure = true;
  });
  const bar = page.getByRole("region", { name: "Unsaved changes" });
  await bar.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor.getByRole("alert")).toHaveText(
    "Unable to verify workspace access or load data. Please try again.",
  );
  await expect(type).toContainText("Food");
  await bar.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(type).toContainText("Craft");
  await expect(bar).toBeHidden();
  await expect(editor.getByRole("alert")).toHaveCount(0);
});

test("bulk editor warns before leaving and browser Back discards edits", async ({
  page,
}) => {
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  await page
    .getByRole("checkbox", { name: "Select vendor Fixture Artisan" })
    .check();
  await page.getByRole("button", { name: "Bulk edit", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Vendor category for Fixture Artisan",
      exact: true,
    })
    .click();
  await page.getByRole("menuitemradio", { name: "Food", exact: true }).click();
  await page.getByRole("button", { name: "Back to vendors" }).click();
  const leave = page.getByRole("alert");
  await expect(leave).toContainText("You have unsaved changes");
  await leave.getByRole("button", { name: "Keep editing" }).click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/bulk-edit/);
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.goBack();
  await expect(page).toHaveURL(/bulk-edit/);
  await expect(
    page.getByLabel("Vendor category for Fixture Artisan"),
  ).toContainText("Food");
  await page.getByRole("button", { name: "Back to vendors" }).click();
  await page.getByRole("button", { name: "Discard and leave" }).click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes" }),
  ).toBeHidden();
});

test("bulk editing starts with icon navigation and edits text without old-value arrows", async ({
  page,
}) => {
  const id = "33333333-3333-4333-8333-000000000000";
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent(`${index}/bulk-edit?event_year=2027&ids=${id}`)}`,
  );
  await expect(page.locator(".app-shell")).toHaveClass(/sidebar-hidden/);
  await expect(page.locator(".topbar")).toHaveCount(0);
  const editor = page.getByRole("region", { name: "Bulk edit 1 vendors" });
  await editor
    .getByRole("textbox", {
      name: "Business name for Fixture Artisan",
      exact: true,
    })
    .fill("Renamed business");
  await editor
    .getByRole("textbox", {
      name: "Contact name for Renamed business",
      exact: true,
    })
    .fill("New contact");
  await expect(editor.locator(".vendor-cell-before")).toHaveCount(0);
  await editor
    .getByRole("spinbutton", {
      name: "Total followers for Renamed business",
      exact: true,
    })
    .fill("6000");
  await expect(editor.locator(".vendor-cell-before")).toHaveText(["5,000"]);
  await page
    .getByRole("region", { name: "Unsaved changes" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(page.getByText("Saved changes to 1 vendor.")).toBeVisible();
  const calls = await page.evaluate(() =>
    window.fixture.calls.filter(
      (call) => call.path.endsWith("/bulk-edit") && call.method === "POST",
    ),
  );
  expect(JSON.parse(calls.at(-1).body).items[0]).toMatchObject({
    business_name: "Renamed business",
    expected_business_name: "Fixture Artisan",
    contact_name: "New contact",
    expected_contact_name: "Fixture Vendor Contact",
    follower_count: 6000,
    expected_follower_count: 5000,
  });
});

test("pagination stays at the window bottom and its borderless size menu opens upward", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/tests/live-fixture.html?path=${encodeURIComponent(index)}`);
  const trigger = page.getByRole("button", {
    name: "Rows per page",
    exact: true,
  });
  await expect(trigger).toContainText("25");
  await expect(trigger).toBeEnabled();
  const pagination = page.locator(".data-pagination");
  const footer = await pagination.boundingBox();
  expect(footer.y + footer.height).toBeGreaterThan(880);
  expect(footer.y + footer.height).toBeLessThanOrEqual(900);
  await expect(trigger).toHaveCSS("border-top-width", "0px");
  await trigger.hover();
  await expect(trigger).toHaveCSS("background-color", "rgb(245, 245, 245)");
  await trigger.click();
  const menu = page.getByRole("menu", { name: "Rows per page", exact: true });
  await expect(menu).toBeVisible();
  const menuBox = await menu.boundingBox();
  const triggerBox = await trigger.boundingBox();
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(triggerBox.y);
  await menu.getByRole("menuitemradio", { name: "5", exact: true }).click();
  await expect(
    page.getByRole("table", { name: "Vendor applications" }).getByRole("row"),
  ).toHaveCount(6);
  const nextFooter = await pagination.boundingBox();
  expect(nextFooter.y + nextFooter.height).toBeCloseTo(889, 0);
});
