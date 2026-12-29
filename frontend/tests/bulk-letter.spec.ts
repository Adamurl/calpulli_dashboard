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
      segment === "unpaid"
        ? ["Guide.pdf", "Pricing.pdf"]
        : segment === "paid"
          ? ["Guide.pdf"]
          : [],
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

test("staff scroll the full batch, preview any email, cancel or confirm once and open progress", async ({
  page,
}) => {
  const controls = await setup(page);
  const send = page.getByRole("button", { name: "Send", exact: true });
  await send.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("First group · 78 recipients")).toBeVisible();
  const list = dialog.getByRole("group", { name: "Recipients" });
  expect(
    await list.evaluate((el) => el.scrollHeight > el.clientHeight),
  ).toBeTruthy();
  await list.getByRole("button").last().click();
  await expect(dialog.getByText("Welcome to the festival, 77.")).toBeVisible();
  await expect(dialog.getByText("Guide.pdf")).toBeVisible();
  await expect(dialog.getByText("Pricing.pdf")).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "Confirm send to 78" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(controls.requests).toHaveLength(0);
  await send.click();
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
  const confirm = dialog.getByRole("button", { name: "Confirm send to 78" });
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
  await expect(page.getByRole("dialog").getByText("Guide.pdf")).toBeVisible();
  controls.interrupted = true;
  await page.goto("/tests/live-fixture.html?letter-preview&path=" + jobPath);
  await expect(page.getByRole("alert")).toContainText("stopped processing");
  expect(controls.processes).toBe(1);
  controls.interrupted = false;
  await page.getByRole("button", { name: "Resume batch" }).click();
  await expect.poll(() => controls.processes).toBe(2);
  expect(controls.requests).toHaveLength(0);
});
