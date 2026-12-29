import { test, expect, type Page } from "@playwright/test";

async function setup(page: Page, key = "booth_reminder") {
  const invitation = key === "application_invitation";
  const year = invitation ? 2026 : 2027;
  const contacts = ["Sample Arts", "Sample Craft"].map((name, index) => ({
    id: "44444444-4444-4444-8444-44444444444" + index,
    year,
    name,
    phone: null,
    email: "vendor" + index + "@example.org",
  }));
  const ids = contacts.map((contact) => contact.id);
  const automatic = {
    id: invitation ? "apply" : "unpaid",
    name: invitation ? "Invite to apply" : "Accepted · unpaid",
    automatic: true,
    created_at: "2026-12-29T00:00:00Z",
    excluded_ids: [] as string[],
    member_ids: ids,
  };
  const segments = [
    automatic,
    {
      ...automatic,
      id: "custom",
      name: "First wave",
      automatic: false,
      member_ids: [ids[0]],
    },
  ];
  if (invitation) {
    const reviewed = {
      ...contacts[0],
      id: "44444444-4444-4444-8444-444444444443",
      name: "Reviewed Studio",
      email: "reviewed@example.org",
    };
    contacts.push(reviewed);
    segments.push({
      ...automatic,
      id: "invite-reviewed-sample",
      name: "Reviewed invitations",
      automatic: false,
      member_ids: [reviewed.id],
    });
  } else
    segments.push({
      ...automatic,
      id: "paid",
      name: "Paid in full",
      member_ids: [],
    });
  const paths: string[] = [];
  await page.route("**/api/v1/mny/outreach/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith("/templates"))
      return route.fulfill({
        json: { items: [], limit: 100, offset: 0, total: 0 },
      });
    paths.push(req.method() + " " + url.pathname + url.search);
    if (req.method() === "POST") {
      const data = req.postDataJSON();
      segments.push({
        ...automatic,
        automatic: false,
        id: "new-list",
        name: data.name,
        member_ids: data.member_ids,
      });
      return route.fulfill({ json: { id: "new-list" }, status: 201 });
    }
    if (req.method() === "PUT") {
      const group = segments.find((s) =>
        url.pathname.endsWith("/" + s.id + "/members"),
      )!;
      const { member_ids, included } = req.postDataJSON();
      group.member_ids = included
        ? [...group.member_ids, ...member_ids]
        : group.member_ids.filter((id) => !member_ids.includes(id));
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: { segments, contacts } });
  });
  const record = {
    key,
    name: "Sample letter",
    subject: "Welcome",
    body_html: "<p>Hello</p>",
    revision: 0,
    signature: null,
    updated_at: null,
    fields: ["vendor_name"],
    required: [],
  };
  await page.route("**/api/v1/mny/vendor-templates**", (route) => {
    const url = new URL(route.request().url());
    const group = segments.find(
      (item) => item.id === url.searchParams.get("segment_id"),
    );
    if (url.pathname.endsWith("/recipients"))
      return route.fulfill({
        json: contacts.filter((item) => group?.member_ids.includes(item.id)),
      });
    if (url.pathname.endsWith("/draft"))
      return route.fulfill({
        json: {
          ...record,
          body_html: "<p>Reviewed for " + group?.name + "</p>",
        },
      });
    return route.fulfill({
      json: url.pathname.endsWith("vendor-templates") ? [record] : record,
    });
  });
  await page.goto(
    "/tests/live-fixture.html?letter-preview&path=/mexica-new-year/outreach/templates/" +
      key,
  );
  return paths;
}

test("a segment limits the preview, draft and confirmed recipient", async ({
  page,
}) => {
  await setup(page);
  const picker = page.getByRole("button", { name: "Select recipient segment" });
  await expect(picker).toContainText("Accepted · unpaid");
  await picker.click();
  await expect(
    page.getByRole("menuitemradio", { name: /Paid in full/ }),
  ).toHaveCount(0);
  await page.getByRole("menuitemradio", { name: /First wave/ }).click();
  await expect(picker).toContainText("First wave");
  await page.getByRole("button", { name: "Preview email" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/First wave · 1 eligible/)).toBeVisible();
  const select = dialog.getByRole("combobox");
  await expect(select.locator("option")).toHaveCount(2);
  await select.selectOption({ index: 1 });
  await expect(dialog.getByText("Reviewed for First wave")).toBeVisible();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Send to this vendor" }).click();
  await expect(dialog.getByText(/Email sent to/)).toBeVisible();
  const sent = await page.evaluate(() =>
    (
      window as unknown as {
        fixture: { calls: { path: string; body: string }[] };
      }
    ).fixture.calls
      .filter((c) => c.path.endsWith("/email"))
      .map((c) => JSON.parse(c.body)),
  );
  expect(sent).toMatchObject([
    { recipient: "vendor0@example.org", segment_id: "custom" },
  ]);
});
test("new, edit and view stay inside the template and preserve an unsaved draft", async ({
  page,
}) => {
  const paths = await setup(page, "application_invitation");
  const picker = page.getByRole("button", { name: "Select recipient segment" });
  const menu = page.getByRole("button", { name: "Segment actions" });
  const subject = page.getByLabel("Subject", { exact: true });
  await expect(picker).toContainText("Invite to apply");
  await subject.fill("Unsaved changes stay here");
  await menu.click();
  await page.getByRole("menuitem", { name: "New segment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Segment name").fill("Early invitations");
  await expect(dialog.getByText("Reviewed Studio")).toHaveCount(0);
  await dialog.getByLabel("Select vendor Sample Craft").check();
  await dialog.getByRole("button", { name: "Create segment (1)" }).click();
  await expect(picker).toContainText("Early invitations");
  await menu.click();
  await page.getByRole("menuitem", { name: "Edit segment" }).click();
  await expect(
    dialog.getByRole("link", { name: "Sample Craft" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Filter segment vendors" }).click();
  await page.getByRole("menuitemradio", { name: "Add vendors" }).click();
  await expect(dialog.getByText("Reviewed Studio")).toHaveCount(0);
  await dialog.getByLabel("Select vendor Sample Arts").check();
  await dialog.getByRole("button", { name: "Add to segment" }).click();
  await expect(dialog.getByText("Early invitations (2)")).toBeVisible();
  await dialog.getByRole("button", { name: "Use segment" }).click();
  await expect(picker).toContainText("2");
  await menu.click();
  await page.getByRole("menuitem", { name: "View segments" }).click();
  await dialog.getByRole("button", { name: "Reviewed invitations" }).click();
  await expect(
    dialog.getByRole("link", { name: "Reviewed Studio" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Use segment" }).click();
  await expect(picker).toContainText("Reviewed invitations");
  await menu.click();
  await page.getByRole("menuitem", { name: "View segments" }).click();
  await dialog.getByRole("button", { name: "First wave" }).click();
  await dialog.getByRole("button", { name: "Use segment" }).click();
  await expect(picker).toContainText("First wave");
  await expect(subject).toHaveValue("Unsaved changes stay here");
  expect(paths.every((path) => path.endsWith("?audience=invitation"))).toBe(
    true,
  );
});

test("segment actions and creation fit a narrow screen", async ({ page }) => {
  await setup(page, "application_invitation");
  const menu = page.getByRole("button", { name: "Segment actions" });
  await expect(menu).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await menu.scrollIntoViewIfNeeded();
  await menu.click();
  await page.getByRole("menuitem", { name: "New segment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Segment name").fill("Invitations");
  await dialog.getByLabel("Select vendor Sample Craft").check();
  const create = dialog.getByRole("button", { name: "Create segment (1)" });
  await expect(create).toBeInViewport({ ratio: 1 });
  await create.click();
  await expect(
    page.getByRole("button", { name: "Select recipient segment" }),
  ).toContainText("Invitations");
});
