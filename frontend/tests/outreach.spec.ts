import { mockDocumentLibrary } from "./documentFixture";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const root = "/mexica-new-year/outreach";
const templateId = "55555555-5555-4555-8555-555555555555";
const vendorId = "22222222-2222-4222-8222-222222222222";
const staffId = "11111111-1111-4111-8111-111111111111";
const entry = (path = root) =>
  `/tests/live-fixture.html?path=${encodeURIComponent(path)}`;
const stamp = "2026-12-03T12:00:00Z";
function savedRecord() {
  return {
    id: templateId,
    name: "Invitation to apply",
    audience: "Eligible past vendors",
    subject: "Hello {vendor_name}",
    body_html: "<p>Hello {contact_name},</p><p>Welcome back.</p>",
    fields: ["contact_name", "vendor_name"],
    revision: 1,
    created_at: stamp,
    updated_at: stamp,
    created_by: staffId,
    updated_by: staffId,
  };
}
async function mockApi(
  page: Page,
  options: {
    empty?: boolean;
    conflict?: boolean;
    fail?: boolean;
    mock?: boolean;
  } = {},
) {
  const templates = options.empty ? [] : [savedRecord()];
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  let conflict = !!options.conflict;
  await page.route("**/api/v1/mny/outreach**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1/mny/outreach", "");
    const body =
      request.method() === "GET"
        ? {}
        : (request.postDataJSON() as Record<string, unknown>);
    if (request.method() !== "GET") writes.push({ path, body });
    if (path === "/jobs")
      return route.fulfill({ json: { items: [], total: 0 } });
    if (path === "/templates" && request.method() === "GET") {
      await route.fulfill(
        options.fail
          ? { status: 503, json: {} }
          : {
              json: {
                items: templates,
                total: templates.length,
                limit: 100,
                offset: 0,
              },
            },
      );
    } else if (path === "/templates" && request.method() === "POST") {
      const record = { ...savedRecord(), ...body };
      templates.push(record as ReturnType<typeof savedRecord>);
      await route.fulfill({ status: 201, json: record });
    } else if (
      path === `/templates/${templateId}` &&
      request.method() === "GET"
    ) {
      await route.fulfill({ json: templates[0] });
    } else if (
      path === `/templates/${templateId}` &&
      request.method() === "PUT"
    ) {
      if (conflict) {
        await route.fulfill({ status: 409, json: {} });
        return;
      }
      const current = templates[0];
      const record = {
        ...current,
        ...body,
        revision: current.revision + 1,
        updated_at: "2026-12-03T13:00:00Z",
      };
      templates[0] = record as ReturnType<typeof savedRecord>;
      await route.fulfill({ json: record });
    } else if (path === "/render") {
      const subject = String(body.subject).replaceAll(
        "{vendor_name}",
        "Fictional Crafts",
      );
      const html = String(body.body_html)
        .replaceAll("{contact_name}", "Avery")
        .replaceAll("{vendor_name}", "Fictional Crafts");
      await route.fulfill(
        html.includes("{money_owed}")
          ? { status: 422, json: {} }
          : {
              json: {
                subject,
                body_html: html,
                body_text: html.replace(/<[^>]*>/g, ""),
              },
            },
      );
    } else if (path.endsWith("/test")) {
      await route.fulfill({
        json: {
          status: options.mock ? "mock" : "test_sent",
          recipient: body.recipient || "staff@example.invalid",
        },
      });
    } else if (!path) {
      await route.fulfill({
        json: {
          event_year: 2027,
          total: 1,
          candidates: [
            {
              id: vendorId,
              business_name: "Fictional Crafts",
              contact_name: "Avery",
              email: "avery@example.invalid",
              previous_event_year: 2026,
              status: "ready",
            },
          ],
          capabilities: {
            delivery_mode: options.mock
              ? "Mock delivery"
              : "Live Gmail delivery",
            can_send: !options.mock,
            can_test: true,
            test_recipient: "staff@example.invalid",
            can_choose_test_recipient: true,
          },
        },
      });
    } else await route.fulfill({ status: 404, json: {} });
  });
  return {
    templates,
    writes,
    allowSave: () => {
      conflict = false;
    },
  };
}
const templateWrites = (writes: { path: string }[]) =>
  writes.filter((write) => /^\/templates(?:\/[^/]+)?$/.test(write.path));
async function openTemplate(page: Page) {
  await page.goto(entry());
  await page
    .getByRole("button", { name: "Invitation to apply", exact: true })
    .click();
  await expect(page.getByLabel("Subject", { exact: true })).toBeVisible();
}

test("only explicit Save writes templates, Cancel restores baseline, and deep links reload saved data", async ({
  page,
}) => {
  const api = await mockApi(page);
  await openTemplate(page);
  const subject = page.getByLabel("Subject", { exact: true });
  await subject.fill("Draft subject");
  const bar = page.getByRole("region", { name: "Unsaved changes" });
  await expect(bar).toBeVisible();
  expect((await bar.boundingBox())!.y).toBeLessThan(70);

  expect(templateWrites(api.writes)).toHaveLength(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(subject).toHaveValue("Hello {vendor_name}");
  await subject.fill("Saved subject");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText("Template saved.")).toHaveCount(0);
  expect(templateWrites(api.writes)).toHaveLength(1);
  expect(templateWrites(api.writes)[0].body.revision).toBe(1);
  await page.goto(entry(`${root}/templates/${templateId}`));
  await expect(subject).toHaveValue("Saved subject");
  await subject.fill("Temporary");
  await subject.fill("Saved subject");
  await expect(
    page.getByRole("region", { name: "Unsaved changes", exact: true }),
  ).toHaveCount(0);
  expect(templateWrites(api.writes)).toHaveLength(1);
});

test("stale saves preserve the draft and confirmation bar", async ({
  page,
}) => {
  const api = await mockApi(page, { conflict: true });
  await openTemplate(page);
  await page.getByLabel("Subject", { exact: true }).fill("My retained draft");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Your draft is preserved",
  );
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "My retained draft",
  );
  await expect(
    page.getByRole("region", { name: "Unsaved changes", exact: true }),
  ).toBeVisible();
  api.allowSave();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes", exact: true }),
  ).toHaveCount(0);
});

test("New template stays local until Save and empty/error lists never show samples", async ({
  page,
}) => {
  const api = await mockApi(page, { empty: true });
  await page.goto(entry());
  await expect(
    page.getByRole("button", { name: "Application approval", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".header-export")
      .getByRole("button", { name: "New template" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New template", exact: true }).click();
  expect(templateWrites(api.writes)).toHaveLength(0);
  await page.getByLabel("Subject", { exact: true }).fill("New invitation");
  await page
    .getByRole("textbox", { name: "Body", exact: true })
    .fill("Hello there");
  expect(templateWrites(api.writes)).toHaveLength(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(templateId));
  expect(templateWrites(api.writes)).toHaveLength(1);
  expect(templateWrites(api.writes)[0].path).toBe("/templates");
});

test("failed template loads show an error without sample fallback", async ({
  page,
}) => {
  await mockApi(page, { fail: true });
  await page.goto(entry());
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Invitation to apply", exact: true }),
  ).toHaveCount(0);
});

test("unsaved browser and sidebar navigation respects discard decisions", async ({
  page,
}) => {
  await mockApi(page);
  await openTemplate(page);
  await page.getByLabel("Subject", { exact: true }).fill("Keep draft");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.goBack();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Keep draft",
  );
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Keep draft",
  );
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Keep draft",
  );
  page.once("dialog", (dialog) => dialog.accept());
  await page.goBack();
  await expect(page.getByLabel("Search templates")).toBeVisible();
  await page.goForward();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Hello {vendor_name}",
  );
});

test("saved and unsaved tests share server rendering and mock is never reported sent", async ({
  page,
}) => {
  const api = await mockApi(page, { mock: true });
  await openTemplate(page);
  await page
    .getByRole("button", { name: "Send test email", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("saved revision 1");
  await expect(
    page.getByRole("group", { name: "Email preview" }),
  ).toContainText("Fictional Crafts");
  await page.getByRole("button", { name: "Send test", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "No email was delivered",
  );
  expect(
    api.writes.some((write) => write.path === `/templates/${templateId}/test`),
  ).toBeTruthy();
  await page.getByRole("button", { name: "Edit email", exact: true }).click();
  await page.getByLabel("Subject", { exact: true }).fill("Unsaved subject");

  await page
    .getByRole("button", { name: "Send test email", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("unsaved draft");
  await page.getByRole("button", { name: "Send test", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "No email was delivered",
  );
  expect(api.writes.find((write) => write.path === "/test")?.body.subject).toBe(
    "Unsaved subject",
  );
  expect(templateWrites(api.writes)).toHaveLength(0);
});

test("formatting and files persist on Save and removal can be cancelled", async ({
  page,
}) => {
  const api = await mockApi(page);
  await openTemplate(page);
  const message = page.getByRole("textbox", { name: "Body", exact: true });
  await message.fill("Formatted message");
  await message.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(message.locator("b, strong")).toContainText("Formatted message");
  await mockDocumentLibrary(page);
  const picker = page.getByRole("dialog", { name: "Select files" });
  await page.getByRole("button", { name: "Add attachments" }).click();
  await picker.getByLabel("Attachments", { exact: true }).setInputFiles({
    name: "local.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("fictional"),
  });
  await picker.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes", exact: true }),
  ).toHaveCount(0);
  expect(templateWrites(api.writes)).toHaveLength(1);
  expect(templateWrites(api.writes)[0].body.attachments).toEqual([
    {
      name: "local.txt",
      content_type: "text/plain",
      content_base64: Buffer.from("fictional").toString("base64"),
    },
  ]);
  await page.getByRole("button", { name: "Remove local.txt" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("local.txt", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add attachments" }).click();
  await picker.getByLabel("Attachments", { exact: true }).setInputFiles({
    name: "bad.exe",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("x"),
  });
  await expect(page.getByRole("alert")).toContainText("Choose a PDF");
});

test("draft tests stop before sending when the sample vendor lacks a field", async ({
  page,
}) => {
  const api = await mockApi(page);
  await openTemplate(page);
  await page
    .getByRole("textbox", { name: "Body", exact: true })
    .fill("Balance {money_owed}");
  await page
    .getByRole("button", { name: "Send test email", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Send test", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("No test was sent");
  expect(api.writes.map((item) => item.path)).toEqual(["/render"]);
});

test("vendor timeline merges attributed milestones and comments without duplicating application history", async ({
  page,
}) => {
  const vendor = "44444444-4444-4444-8444-444444444444";
  await page.route("**/api/v1/mny/vendors/*/events?*", async (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "88888888-8888-4888-8888-888888888888",
            vendor_id: vendor,
            event_year: 2027,
            occurred_at: stamp,
            actor_id: staffId,
            actor_kind: "staff",
            kind: "stage_changed",
            details: { before: "applied", after: "accepted" },
          },
          {
            id: "99999999-9999-4999-8999-999999999999",
            vendor_id: vendor,
            event_year: 2027,
            occurred_at: stamp,
            actor_id: null,
            actor_kind: "import",
            kind: "application_received",
            details: {},
          },
        ],
        total: 2,
        limit: 50,
        offset: 0,
      },
    }),
  );
  await page.goto(entry("/mexica-new-year/vendors"));
  await page.getByRole("link", { name: "Fixture Artisan" }).click();
  await expect(
    page.getByText("Application status changed", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("applied → accepted", { exact: false }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("article")
      .filter({ hasText: "Application status changed" })
      .getByText(/Fixture Staff/),
  ).toBeVisible();
  await expect(
    page.getByText("Application received", { exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByText("Application received · imported history", { exact: true }),
  ).toHaveCount(0);
});

test("a decision refreshes the latest milestones after loading earlier pages", async ({
  page,
}) => {
  const vendor = "33333333-3333-4333-8333-000000000000";
  let changed = false;
  const offsets: number[] = [];
  await page.route("**/api/v1/mny/vendors/*/events?*", async (route) => {
    const offset = Number(
      new URL(route.request().url()).searchParams.get("offset"),
    );
    offsets.push(offset);
    const items = Array.from({ length: offset === 0 ? 50 : 1 }, (_, index) => ({
      id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(offset + index).padStart(12, "0")}`,
      vendor_id: vendor,
      event_year: 2027,
      occurred_at: stamp,
      actor_id: staffId,
      actor_kind: "staff",
      kind:
        changed && offset === 0 && index === 0
          ? "stage_changed"
          : "email_queued",
      details:
        changed && index === 0 ? { before: "applied", after: "accepted" } : {},
    }));
    await route.fulfill({
      json: { items, total: changed ? 52 : 51, limit: 50, offset },
    });
  });
  await page.goto(entry(`/mexica-new-year/vendors/${vendor}`));
  await page
    .getByRole("button", { name: "Load earlier process events" })
    .click();
  await expect.poll(() => offsets.includes(50)).toBeTruthy();
  changed = true;
  await page
    .getByRole("region", { name: "Application review" })
    .getByRole("button", { name: "Accept", exact: true })
    .click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Application status changed", { exact: true }),
  ).toBeVisible();
  expect(offsets.at(-1)).toBe(0);
});

test("link selected text, validate URLs, reopen and remove a link without changing its label", async ({
  page,
}) => {
  const api = await mockApi(page);
  await openTemplate(page);
  const body = page.getByRole("textbox", { name: "Body", exact: true });
  const link = page.getByRole("button", { name: "Link", exact: true });
  const url = page.getByRole("textbox", { name: "Link URL" });
  const apply = page.getByRole("button", { name: "Apply", exact: true });
  await body.fill("See our guide");
  await body.press("End");
  await expect(link).toBeDisabled();
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  await link.click();
  await expect(url).toBeFocused();
  await url.fill("javascript:alert(1)");
  await apply.click();
  await expect(page.getByRole("alert")).toContainText("HTTP or HTTPS");
  await expect(body.locator("a")).toHaveCount(0);
  await url.fill("example.org/map?a=1&b=2");
  await apply.click();
  await expect(body.locator("a")).toHaveText("guide");
  await expect(body.locator("a")).toHaveAttribute(
    "href",
    "https://example.org/map?a=1&b=2",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes" }),
  ).toHaveCount(0);
  expect(api.templates[0].body_html).toContain(
    'See our <a href="https://example.org/map?a=1&amp;b=2">guide</a>',
  );
  await page.goto(entry(`${root}/templates/${templateId}`));
  await body.locator("a").click();
  await link.click();
  await expect(url).toHaveValue("https://example.org/map?a=1&b=2");
  await url.fill("https://example.org/rules");
  await url.press("Enter");
  await expect(body.locator("a")).toHaveAttribute(
    "href",
    "https://example.org/rules",
  );
  await body.locator("a").click();
  await link.click();
  await url.fill("");
  await apply.click();
  await expect(body.locator("a")).toHaveCount(0);
  await expect(body).toHaveText("See our guide");
});

test("small screens keep link, attachment and signature controls inside the white email toolbar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await mockApi(page);
  await openTemplate(page);
  const toolbar = page.locator(".outreach-body-card .outreach-toolbar");
  await expect(toolbar).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const body = page.getByRole("textbox", { name: "Body", exact: true });
  await body.fill("Example");
  const changes = page.getByRole("region", { name: "Unsaved changes" });
  await expect(changes).toBeVisible();
  expect((await changes.boundingBox())!.y).toBeLessThan(70);
  await page
    .getByRole("button", { name: "Send test email" })
    .click({ trial: true });
  await body.press("ControlOrMeta+a");
  const buttonLabels = await toolbar
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label")),
    );
  expect(buttonLabels.slice(buttonLabels.indexOf("Link"))).toEqual([
    "Link",
    "Add attachments",
    "Bulleted list",
    "Numbered list",
    "Decrease indent",
    "Increase indent",
    "Signature: No signature",
  ]);
  await toolbar.getByRole("button", { name: "Link", exact: true }).click();
  const url = page.getByRole("textbox", { name: "Link URL" });
  await expect(url).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Apply", exact: true }),
  ).toBeInViewport();
  await url.press("Escape");
  await expect(url).toHaveCount(0);
  await body.press("ControlOrMeta+a");
  await toolbar.getByRole("button", { name: "Link", exact: true }).click();
  await page.getByRole("button", { name: "Close link editor" }).click();
  await expect(url).toHaveCount(0);
  await expect(body.locator("a")).toHaveCount(0);
  for (const name of ["Add attachments", "Signature: No signature"])
    await expect(toolbar.getByRole("button", { name })).toBeVisible();
  expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
});

test("a new template keeps its chosen sample segment on first save", async ({
  page,
}) => {
  await mockApi(page, { empty: true, mock: true });
  await page.route("**/api/v1/mny/outreach/segments", (route) =>
    route.fulfill({
      json: {
        contacts: [
          {
            id: vendorId,
            year: 2027,
            name: "Sample pottery",
            email: "pottery@example.invalid",
            phone: null,
          },
        ],
        segments: [
          {
            id: "pottery",
            name: "Pottery vendors",
            automatic: false,
            created_at: stamp,
            member_ids: [vendorId],
            excluded_ids: [],
          },
        ],
      },
    }),
  );
  await page.goto(entry());
  await page.getByRole("button", { name: "New template", exact: true }).click();
  const picker = page.getByRole("button", { name: "Select recipient segment" });
  await picker.click();
  await page.getByRole("menuitemradio", { name: /Pottery vendors/ }).click();
  await page.getByLabel("Subject", { exact: true }).fill("Welcome");
  await page.getByRole("textbox", { name: "Body", exact: true }).fill("Hello");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(templateId));
  await expect(picker).toContainText("Pottery vendors");
  await page
    .getByRole("button", { name: "Send test email", exact: true })
    .click();
  await expect(page.getByLabel("Sample vendor")).toContainText(
    "Sample pottery",
  );
  await expect(page.getByLabel("Event year")).toBeDisabled();
});
