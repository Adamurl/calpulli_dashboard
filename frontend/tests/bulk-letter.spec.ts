import { expect, test, type Page } from "@playwright/test";

const jobId = "11111111-1111-4111-8111-111111111111";
const base = "/mexica-new-year/outreach";
const jobPath = base + "/bulk-send-history/" + jobId;
const stamp = "2026-12-29T16:00:00Z";
const recipients = Array.from({ length: 78 }, (_, i) => ({
  id: "22222222-2222-4222-8222-" + String(i).padStart(12, "0"),
  name: "Vendor " + i,
  email: "vendor" + i + "@example.org",
  subject: "Booth for vendor " + i,
  body_html: "<p>Welcome to the festival, " + i + ".</p>",
}));

async function setup(page: Page, key = "booth_reminder") {
  const segment =
    key === "booth_reminder"
      ? "unpaid"
      : key === "returning_spot"
        ? "paid"
        : "apply";
  const template = {
    key,
    name: "Vendor letter",
    required: [],
    fields: ["contact_name"],
    subject: "Welcome",
    body_html: "<p>Hello</p>",
    revision: 0,
    signature: null,
    updated_at: null,
  };
  const preview = {
    recipients,
    signature: null,
    can_send: true,
    revision: 0,
    fingerprint: "f".repeat(64),
    attachment_names:
      segment === "unpaid" ? ["Vendor Pricing & Payment Guide.pdf"] : [],
  };
  const requests: unknown[] = [];
  const controls = {
    preview,
    requests,
    processes: 0,
    reject: false,
    interrupted: false,
  };
  await page.route("**/api/v1/mny/outreach/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/templates"))
      return route.fulfill({
        json: { items: [], limit: 100, offset: 0, total: 0 },
      });
    if (url.pathname.endsWith("/segments"))
      return route.fulfill({
        json: {
          contacts: [],
          segments: [
            {
              id: segment,
              name: "First group",
              automatic: true,
              created_at: stamp,
              member_ids: recipients.map(({ id }) => id),
              excluded_ids: [],
            },
            {
              id: "custom-one",
              name: "One recipient",
              automatic: false,
              created_at: stamp,
              member_ids: [recipients[0].id],
              excluded_ids: [],
            },
          ],
        },
      });
    if (url.pathname.endsWith("/jobs/" + jobId + "/process")) {
      expect(route.request().method()).toBe("POST");
      controls.processes += 1;
      if (controls.interrupted) return route.fulfill({ status: 401 });
      return route.fulfill({
        json: { processed: true, pending: controls.processes < 2 },
      });
    }
    if (url.pathname.endsWith("/jobs/" + jobId + "/history"))
      return route.fulfill({
        json: {
          job: {
            id: jobId,
            template_id: null,
            template_revision: 0,
            template_name: template.name,
            event_year: 2027,
            approved_at: stamp,
            last_sent_at: null,
            intended_count: 78,
            counts: {
              queued: 78,
              claimed: 0,
              sent: 0,
              uncertain: 0,
              failed: 0,
            },
          },
          items: recipients.map(({ id, name, email }) => ({
            id,
            recipient: email,
            vendor_name: name,
            status: "queued",
            attempts: 0,
            error_code: null,
            updated_at: stamp,
            message_id: id,
            subject: null,
            body_text: null,
          })),
        },
      });
    return route.fulfill({ status: 404 });
  });
  await page.route("**/api/v1/mny/vendor-templates**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith("/bulk-preview")) {
      expect(url.searchParams.get("segment_id")).toEqual(segment);
      return route.fulfill({ json: preview });
    }
    if (url.pathname.endsWith("/bulk-send")) {
      requests.push(req.postDataJSON());
      if (controls.reject) return route.fulfill({ status: 409 });
      return route.fulfill({
        json: { id: jobId, intended_count: preview.recipients.length },
        status: 201,
      });
    }
    return route.fulfill({
      json: url.pathname.endsWith(key)
        ? {
            ...template,
            attachments: preview.attachment_names.map((name) => ({
              name,
              content_type: "application/pdf",
              content_base64: "JVBERi0x",
            })),
          }
        : [template],
    });
  });
  await page.goto(
    "/tests/live-fixture.html?letter-preview&path=" +
      base +
      "/templates/" +
      key,
  );
  return controls;
}

for (const width of [390, 1440]) {
  test(`bulk review shows placeholders until recipients load at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/bulk-preview?*", async (route) => {
      await pending;
      await route.fallback();
    });
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const dialog = page.getByRole("dialog");
    try {
      await expect(
        dialog.locator(".bulk-recipients .skeleton").first(),
      ).toBeVisible();
      await expect(
        dialog.locator(".bulk-email .skeleton").first(),
      ).toBeVisible();
      await expect(dialog.getByRole("searchbox")).toBeDisabled();
      await expect(
        dialog.getByRole("button", { name: "Confirm send", exact: true }),
      ).toBeDisabled();
      await expect(dialog.getByText("No matching recipients")).toHaveCount(0);
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
    } finally {
      release();
    }
    await expect(dialog.getByRole("searchbox")).toBeEnabled();
    await expect(dialog.locator(".skeleton")).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "Confirm send to all 78" }),
    ).toBeDisabled();
  });
}

test("staff scroll the full batch, preview any email, cancel or confirm once and open progress", async ({
  page,
}) => {
  const controls = await setup(page);
  const send = page.getByRole("button", { name: "Send", exact: true });
  await send.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("First group · 78 recipients")).toHaveCount(0);
  const list = dialog.getByRole("table", { name: "Recipients" });
  await expect(list.getByRole("columnheader")).toHaveText([
    "Vendor name",
    "Email",
  ]);
  expect(
    await list.evaluate(
      (el) => el.parentElement!.scrollHeight > el.parentElement!.clientHeight,
    ),
  ).toBeTruthy();
  const search = dialog.getByRole("searchbox", { name: "Search recipients" });
  const bar = dialog.locator(".table-filter-bar");
  await expect(bar.getByRole("button")).toHaveCount(0);
  await expect(bar).toHaveCSS("height", "35px");
  await expect(search).toHaveCSS("border-top-width", "0px");
  await search.fill("no matches");
  await expect(list.getByText("No matching recipients")).toBeVisible();
  await search.fill("VENDOR 23");
  await expect(list.getByRole("button")).toHaveText("Vendor 23");
  await search.fill("vendor77@EXAMPLE");
  await expect(list.getByRole("button")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await search.clear();
  await list.getByText("vendor77@example.org").click();
  await expect(list.getByRole("row").last()).toHaveAttribute(
    "data-state",
    "selected",
  );
  await expect(dialog.getByText("Welcome to the festival, 77.")).toBeVisible();
  await expect(
    dialog.getByText("Vendor Pricing & Payment Guide.pdf"),
  ).toBeVisible();
  const confirm = dialog.getByRole("button", {
    name: "Confirm send to all 78",
  });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(controls.requests).toHaveLength(0);
  await send.click();
  await search.fill("vendor23@");
  await dialog.getByRole("checkbox").check();
  await confirm.click();
  await expect(dialog).toHaveAccessibleName("Bulk sending has started");
  await dialog.getByRole("button", { name: "View sending progress" }).click();
  await expect(page).toHaveURL(new RegExp(jobPath + "$"));
  await expect(
    page.getByRole("heading", { name: "Vendor letter" }),
  ).toBeVisible();
  expect(controls.requests).toEqual([
    {
      segment_id: "unpaid",
      revision: 0,
      fingerprint: controls.preview.fingerprint,
      approved: true,
      idempotency_key: expect.stringMatching(/^[a-f0-9-]{36}$/),
    },
  ]);
  await expect.poll(() => controls.processes).toBe(2);
});

test("mobile invitation requires saved changes, eligible recipients and a fresh live preview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const controls = await setup(page, "application_invitation");
  const send = page.getByRole("button", { name: "Send", exact: true });
  const subject = page.getByRole("textbox", { name: "Subject", exact: true });
  await subject.fill("New wording");
  await expect(send).toBeDisabled();
  await subject.fill("Welcome");
  const dialog = page.getByRole("dialog");
  controls.preview.recipients = [];
  await send.click();
  await expect(dialog.getByRole("alert")).toContainText("No eligible");
  await page.keyboard.press("Escape");
  controls.preview.recipients = recipients;
  controls.preview.can_send = false;
  await send.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Live sending is unavailable",
  );
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await page.keyboard.press("Escape");
  controls.preview.can_send = true;
  controls.preview.revision = 1;
  await send.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Reload before reviewing",
  );
  await page.keyboard.press("Escape");
  controls.preview.revision = 0;
  controls.reject = true;
  await send.click();
  await dialog.getByRole("checkbox").check();
  const confirm = dialog.getByRole("button", {
    name: "Confirm send to all 78",
  });
  await confirm.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Check bulk send history",
  );
  await expect(confirm).toBeDisabled();
  expect(controls.requests).toHaveLength(1);
  expect(controls.processes).toBe(0);
});

test("reopening a pending letter batch resumes work and stops on expired access", async ({
  page,
}) => {
  const controls = await setup(page, "returning_spot");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page
      .getByRole("dialog")
      .getByText("I verified payment dates, booth sizes and previous spots."),
  ).toBeVisible();
  controls.interrupted = true;
  await page.goto("/tests/live-fixture.html?letter-preview&path=" + jobPath);
  await expect(page.getByRole("alert")).toContainText("stopped processing");
  expect(controls.processes).toBe(1);
  controls.interrupted = false;
  await page.getByRole("button", { name: "Resume batch" }).click();
  await expect.poll(() => controls.processes).toBe(2);
  expect(controls.requests).toHaveLength(0);
});

test("custom one-person segment previews a test before sending without a bulk job", async ({
  page,
}) => {
  const state = await setup(page);
  const testButton = page.getByRole("button", { name: "Send test email" });
  const sent: unknown[] = [];
  await page.route("**/booth_reminder/test-preview?*", (route) => {
    expect(new URL(route.request().url()).searchParams.get("segment_id")).toBe(
      "custom-one",
    );
    return route.fulfill({
      json: {
        ...recipients[0],
        can_test: true,
        revision: 0,
        fingerprint: "c".repeat(64),
      },
    });
  });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/booth_reminder/test", async (route) => {
    await pending;
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: { status: "test_sent", recipient: recipients[0].email },
    });
  });
  await expect(testButton).toHaveCount(0);
  await page.getByRole("button", { name: "Select recipient segment" }).click();
  await page.getByText("One recipient", { exact: true }).click();
  await expect(
    page
      .locator(".outreach-header-actions")
      .getByRole("button", { name: "Send test email" }),
  ).toHaveClass("button");
  await testButton.click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("[TEST] Booth for vendor 0", { exact: false }),
  ).toBeVisible();
  await expect(
    dialog
      .getByText("Vendor Pricing & Payment Guide.pdf", { exact: false })
      .first(),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(sent).toEqual([]);
  await page.route("**/bulk-preview?segment_id=custom-one", (route) =>
    route.fulfill({
      json: { ...state.preview, recipients: [], can_send: false },
    }),
  );
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await dialog.getByRole("button", { name: "Preview test email" }).click();
  await expect(
    dialog.getByText("[TEST] Booth for vendor 0", { exact: false }),
  ).toBeVisible();
  expect(sent).toEqual([]);
  await dialog.getByRole("button", { name: "Send test", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Send test email" }),
  ).toHaveCount(0);
  await expect(
    page.locator(".workspace-toast-loading [data-slot=spinner]"),
  ).toBeVisible();
  await expect(testButton).toBeDisabled();
  release();
  await expect(page.locator(".workspace-toast-success")).toHaveText("Sent");
  await expect(testButton).toBeEnabled();
  expect(sent).toEqual([
    { segment_id: "custom-one", fingerprint: "c".repeat(64) },
  ]);
  expect(state.requests).toEqual([]);
});
