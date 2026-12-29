import { expect, test, type Page } from "@playwright/test";
const outreach = "/mexica-new-year/outreach";
const url = outreach + "/segments";
const api = "/api/v1/mny/outreach/segments";
const first = "aaaaaaaa-1111-4111-8111-000000000000";
const second = "bbbbbbbb-1111-4111-8111-000000000000";
const contacts = [
  {
    id: first,
    year: 2027,
    name: "Sample Crafts",
    email: "crafts@example.org",
    phone: "408-555-0100",
  },
  {
    id: second,
    year: 2027,
    name: "Test Vendor",
    email: "vendor@example.org",
    phone: null,
  },
];
async function setup(page: Page, initial = outreach) {
  const segments = [
    { id: "paid", name: "Paid in full", member_ids: [first] },
    { id: "unpaid", name: "Accepted · unpaid", member_ids: [] },
    { id: "review", name: "Needs review", member_ids: [first, second] },
  ].map((s) => ({
    ...s,
    created_at: "2026-12-29T18:00:00Z",
    automatic: true,
    excluded_ids: [] as string[],
  }));
  await page.route("**/api/v1/mny/outreach**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() === "GET")
      return route.fulfill({
        json:
          pathname === api
            ? { segments, contacts }
            : { items: [], total: 0, limit: 100, offset: 0 },
      });
    if (request.method() === "POST" && pathname === api) {
      const { name, member_ids } = request.postDataJSON();
      if (segments.some((s) => s.name === name))
        return route.fulfill({ status: 409 });
      segments.push({
        ...segments[0],
        id: "custom",
        name,
        member_ids,
        automatic: false,
        excluded_ids: [],
      });
      return route.fulfill({ status: 201, json: { id: "custom" } });
    }
    expect(request.method()).toBe("PUT");
    const [, id] = pathname.slice(api.length).split("/");
    expect(pathname).toBe(api + "/" + id + "/members");
    const s = segments.find((segment) => segment.id === id)!;
    const { included, member_ids } = request.postDataJSON();
    s.member_ids = included
      ? [...s.member_ids, ...member_ids]
      : s.member_ids.filter((v) => !member_ids.includes(v));
    if (s.automatic) s.excluded_ids = included ? [] : member_ids;
    await route.fulfill({ status: 204 });
  });
  await page.goto(
    "/tests/live-fixture.html?path=" + encodeURIComponent(initial),
  );
}
test("segment directory opens members, excludes and restores without changing other lists", async ({
  page,
}) => {
  await setup(page);
  await page.getByRole("button", { name: "Segments", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Segments", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveText([
    "Segment",
    "Created",
    "Included",
  ]);
  await expect(
    page.getByText(
      /Sample draft|2027 vendor segments|Refresh|crafts@example.org/,
    ),
  ).toHaveCount(0);
  const paid = page.getByRole("row", { name: /Paid in full/ });
  await expect(paid.getByRole("cell")).toHaveText([
    "Paid in full",
    "Dec 29, 2026",
    "1",
  ]);
  await paid.getByText("Dec 29, 2026").click();
  await expect(page).toHaveURL(new RegExp(url + "/paid$"));
  await expect(
    page.getByRole("link", { name: "Sample Crafts" }),
  ).toHaveAttribute("href", "/mexica-new-year/applications/" + first);
  await expect(page.getByRole("columnheader")).toHaveText([
    "",
    "Vendor",
    "Email",
    "Phone",
    "Year",
  ]);
  await expect(page.getByText("408-555-0100")).toBeVisible();
  await page
    .getByRole("checkbox", { name: "Select vendor Sample Crafts" })
    .check();
  await page.getByRole("button", { name: "Remove from segment" }).click();
  await expect(page.getByText("No vendors in this segment.")).toBeVisible();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(paid.getByRole("cell").last()).toHaveText("0");
  await page.getByRole("button", { name: "Needs review" }).click();
  await expect(page.getByText("crafts@example.org")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Paid in full" }).click();
  await page.getByRole("button", { name: "Filter segment vendors" }).click();
  await page.getByRole("menuitemradio", { name: "Excluded (1)" }).click();
  await page
    .getByRole("checkbox", { name: "Select vendor Sample Crafts" })
    .check();
  await page.getByRole("button", { name: "Restore" }).click();
  await page.getByRole("button", { name: "Filter segment vendors" }).click();
  await page.getByRole("menuitemradio", { name: "All" }).click();
  await expect(page.getByText("crafts@example.org")).toBeVisible();
});
test("create and edit a vendor segment on mobile and recover from duplicate names", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, url);
  await expect(page.getByRole("table")).toBeVisible();
  expect(
    await page
      .getByRole("table")
      .evaluate((el) => el.scrollWidth <= el.parentElement!.clientWidth),
  ).toBe(true);
  await page.getByRole("button", { name: "New segment" }).click();
  const name = page.getByRole("textbox", { name: "Segment name" });
  await name.fill("Paid in full");
  await page.getByRole("searchbox").fill("crafts");
  await page
    .getByRole("checkbox", { name: "Select vendor Sample Crafts" })
    .check();
  await page.getByRole("button", { name: "Create segment (1)" }).click();
  await expect(page.getByRole("alert")).toContainText("already exists");
  await name.fill("Artists");
  await page.getByRole("button", { name: "Create segment (1)" }).click();
  await expect(
    page.getByRole("heading", { name: "Artists (1)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filter segment vendors" }).click();
  await page.getByRole("menuitemradio", { name: "Add vendors" }).click();
  await page
    .getByRole("checkbox", { name: "Select vendor Test Vendor" })
    .check();
  await page.getByRole("button", { name: "Add to segment" }).click();
  await page.getByRole("button", { name: "Filter segment vendors" }).click();
  await page.getByRole("menuitemradio", { name: "All" }).click();
  await expect(
    page.getByRole("link", { name: "Test Vendor", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("checkbox", { name: "Select vendor Sample Crafts" })
    .check();
  await page.getByRole("button", { name: "Remove from segment" }).click();
  await expect(
    page.getByRole("heading", { name: "Artists (1)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(
    page
      .getByRole("row", { name: /Artists/ })
      .getByRole("cell")
      .last(),
  ).toHaveText("1");
});

test("selecting a page removes multiple contacts from only that segment", async ({
  page,
}) => {
  await setup(page, url + "/review");
  const all = page.getByRole("checkbox", {
    name: "Select all vendors on this page",
  });
  await expect(
    page.getByRole("button", { name: "Filter segment vendors" }),
  ).toHaveText("All");
  await page.getByRole("searchbox").fill("408-555");
  await expect(
    page.getByRole("link", { name: "Test Vendor", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("searchbox").clear();
  await page
    .getByRole("checkbox", { name: "Select vendor Sample Crafts" })
    .check();
  await expect(all).toHaveJSProperty("indeterminate", true);
  await all.check();
  await expect(page.getByText("2 selected")).toBeVisible();
  const update = page.waitForRequest(
    (r) => r.method() === "PUT" && r.url().endsWith("/review/members"),
  );
  await page.getByRole("button", { name: "Remove from segment" }).click();
  expect((await update).postDataJSON()).toEqual({
    included: false,
    member_ids: [first, second],
  });
  await expect(page.getByText("No vendors in this segment.")).toBeVisible();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(
    page
      .getByRole("row", { name: /Paid in full/ })
      .getByRole("cell")
      .last(),
  ).toHaveText("1");
});
