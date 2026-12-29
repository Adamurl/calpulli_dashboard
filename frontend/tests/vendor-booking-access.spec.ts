import { mockDocumentLibrary } from "./documentFixture";
import { expect, test, type Page } from "@playwright/test";

async function mockVendorActivity(page: Page) {
  await page.route("**/mny/vendors/*/events?*", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 50, offset: 0 } }),
  );
}

async function openVendor(page: Page) {
  await mockVendorActivity(page);
  await page.goto(
    `/tests/live-fixture.html?accepted-archive&path=${encodeURIComponent("/mexica-new-year/applications?event_year=2026")}`,
  );
  await page.getByRole("link", { name: "Archived Vendor" }).click();
}

test("an imported approval advances the review card to payment without resending", async ({
  page,
}) => {
  await mockVendorActivity(page);
  await page.goto(
    "/tests/live-fixture.html?imported-approval&path=/mexica-new-year/applications/33333333-3333-4333-8333-000000000002",
  );
  const review = page.getByRole("region", { name: "Application review" });
  await expect(review.getByRole("heading")).toHaveText("Payment needs review");
  await expect(review.getByRole("button", { name: "Send email" })).toHaveCount(
    0,
  );
  await review.getByRole("button", { name: "Update payment" }).click();
  await expect(page.getByLabel("Total amount paid")).toBeVisible();
  const writes = await page.evaluate(() =>
    window.fixture.calls.filter((call) => call.method !== "GET"),
  );
  expect(writes).toHaveLength(0);
});

test("a settled imported approval goes directly to spot selection", async ({
  page,
}) => {
  await mockVendorActivity(page);
  await page.goto(
    "/tests/live-fixture.html?imported-approval&waived-fee&path=/mexica-new-year/applications/33333333-3333-4333-8333-000000000002",
  );
  const review = page.getByRole("region", { name: "Application review" });
  await expect(review.getByRole("heading")).toHaveText(
    "Ready for spot selection",
  );
  await expect(
    review.getByRole("button", { name: "Send selection email" }),
  ).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Update payment" }),
  ).toHaveCount(0);
});

test("staff can authorize spots and send in one action", async ({ page }) => {
  await openVendor(page);
  await page.getByRole("button", { name: "Send selection email" }).click();
  const access = page.getByRole("dialog", { name: "Send selection email" });
  const email = access.getByRole("button", { name: "Send email", exact: true });
  const count = access.getByLabel("Spot count");
  const logo = access.getByRole("img", { name: "Calpulli Tonalehqueh" });
  await expect(
    access.getByText("Email | vendors@aztecadancers.com"),
  ).toBeVisible();
  await expect(access.getByText("Website | aztecadancers.com")).toBeVisible();
  await expect(logo).toHaveJSProperty("naturalWidth", 600);
  await expect(access.getByText("MNY Vendor Coordination Team")).toBeVisible();
  await expect(access.getByText("Adriana Villa")).toHaveCount(0);
  await expect(
    access.getByRole("link", { name: "vendors@aztecadancers.com" }),
  ).toBeVisible();
  await expect(access.getByRole("button", { name: /Signature:/ })).toHaveCount(
    0,
  );
  await expect(access.getByRole("checkbox")).toHaveCount(0);
  await expect(email).toBeEnabled();
  const minus = access.getByRole("button", { name: "Decrease spots" });
  const plus = access.getByRole("button", { name: "Increase spots" });
  await expect(count).toHaveText("2");
  await minus.click();
  await expect(count).toHaveText("1");
  await expect(minus).toBeDisabled();
  await plus.click();
  await expect(count).toHaveText("2");
  await expect(email).toBeEnabled();
  await expect(email).toHaveCSS("background-image", "none");
  await expect(email).toHaveCSS("box-shadow", "none");
  const dialog = await page.getByRole("dialog").boundingBox();
  const action = await email.boundingBox();
  expect(dialog!.x + dialog!.width - action!.x - action!.width).toBeLessThan(
    30,
  );
  expect(dialog!.y + dialog!.height - action!.y - action!.height).toBeLessThan(
    30,
  );
  await page.evaluate(() =>
    Object.assign(window.fixture, { inviteDelay: 800 }),
  );
  await email.click();
  await expect(access).toHaveCount(0);
  await expect(page.locator(".workspace-toast-loading")).toContainText(
    "Sending",
  );
  await expect(page.locator(".workspace-toast-success")).toContainText("Sent");
  await expect(page.getByText("Selection email sent.")).toHaveCount(0);
  const requests = await page.evaluate(() =>
    (
      window as unknown as {
        fixture: { calls: { path: string; method: string; body: string }[] };
      }
    ).fixture.calls.filter((call) => call.path.includes("/booking/staff/")),
  );
  expect(requests.find((call) => call.method === "PUT")?.body).toBe(
    JSON.stringify({ quantity: 2, paid: true }),
  );
  expect(requests.map((call) => call.method)).toEqual(["GET", "PUT", "POST"]);
  expect(requests.at(-1)?.path).toContain("/invite");
  expect(JSON.parse(requests.at(-1)!.body).template_revision).toBe(0);
  await page.getByRole("button", { name: "More selection actions" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("menuitem", { name: "Revoke selection access" }).click();
  await expect(page.getByRole("status").last()).toHaveText(
    "Selection access revoked. Existing assignments remain in place.",
  );
  const revoked = await page.evaluate(() =>
    (
      window as unknown as {
        fixture: { calls: { path: string; method: string }[] };
      }
    ).fixture.calls.some(
      (call) => call.path.endsWith("/revoke") && call.method === "POST",
    ),
  );
  expect(revoked).toBe(true);
});

test("staff can save authorized spots separately without sending", async ({
  page,
}) => {
  await openVendor(page);
  await page.getByRole("button", { name: "More selection actions" }).click();
  await page.getByRole("menuitem", { name: "Authorized spots" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Email preview")).toHaveCount(0);
  await expect(dialog.getByLabel("Spot count")).toHaveText("2");
  await dialog.getByRole("button", { name: "Increase spots" }).click();
  await dialog.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByText("Spot selection access saved.")).toBeVisible();
  await page.getByRole("button", { name: "Send selection email" }).click();
  await expect(dialog.getByLabel("Spot count")).toHaveText("3");
  const calls = await page.evaluate(() =>
    (
      window as unknown as {
        fixture: { calls: { path: string; method: string }[] };
      }
    ).fixture.calls.filter((call) => call.path.includes("/booking/staff/")),
  );
  expect(calls.map((call) => call.method)).toEqual(["GET", "PUT", "GET"]);
});

test("vendor mail sends a link, one-off signature and attachments without approval", async ({
  page,
}) => {
  await openVendor(page);
  await page.getByRole("button", { name: "Email vendor" }).click();
  await expect(
    page.getByRole("heading", { name: "Email preview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit email", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Email vendor" });
  await expect(dialog.getByLabel("Subject")).toHaveValue(
    "Mexica New Year 2026",
  );
  await expect(dialog.getByRole("textbox", { name: "Body" })).toHaveText(
    "Hello Example,",
  );
  const body = dialog.getByRole("textbox", { name: "Body", exact: true });
  await body.fill("View details");
  await body.press("ControlOrMeta+a");
  await dialog.getByRole("button", { name: "Link", exact: true }).click();
  await dialog
    .getByRole("textbox", { name: "Link URL" })
    .fill("https://example.org/details");
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(body.locator("a")).toHaveText("View details");
  await dialog.getByRole("button", { name: "Signature: Calpulli" }).click();
  await page.getByRole("menuitem", { name: "No signature" }).click();
  await expect(
    dialog.getByRole("button", { name: "Signature: No signature" }),
  ).toBeVisible();
  await expect(body.locator("a")).toHaveText("View details");
  await mockDocumentLibrary(page);
  const picker = page.getByRole("dialog", { name: "Select files" });
  await dialog.getByRole("button", { name: "Add attachments" }).click();
  await picker.getByLabel("Attachments", { exact: true }).setInputFiles({
    name: "guide.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await picker.getByRole("button", { name: "Done" }).click();
  await expect(dialog.getByText("guide.pdf", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Send email" }).click();
  await expect(dialog).toHaveCount(0);
  const sent = await page.evaluate(() =>
    window.fixture.calls.filter((call) => call.path.endsWith("/email")),
  );
  expect(JSON.parse(sent[0].body)).toMatchObject({
    purpose: "individual",
    template_key: "individual",
    signature: null,
    body_html: expect.stringContaining(
      '<a href="https://example.org/details">View details</a>',
    ),
    attachments: [
      {
        name: "guide.pdf",
        content_type: "application/pdf",
        content_base64: Buffer.from("%PDF-1.4").toString("base64"),
      },
    ],
    template_revision: 0,
  });
});

test("MNY owns all seven vendor templates and saves required fields, files and signatures", async ({
  page,
}) => {
  await page.goto("/tests/live-fixture.html?path=/presentations/templates");
  await expect(
    page.getByRole("region", { name: "Vendor email templates" }),
  ).toHaveCount(0);
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 100, offset: 0 } }),
  );
  await page.goto("/tests/live-fixture.html?path=/mexica-new-year/outreach");
  await expect(page.locator("tbody .table-link")).toHaveCount(7);
  await expect(
    page.getByRole("button", { name: "Payment confirmation", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Application on hold")).toHaveCount(0);
  const open = () =>
    page.getByRole("button", { name: "Spot selection invitation" }).click();
  await open();
  const subject = page.getByLabel("Subject", { exact: true });
  await subject.fill("Select your space");
  const message = page.getByRole("textbox", { name: "Body", exact: true });
  await message.fill("Welcome");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("selection_link");
  await message.fill("Use {selection_link}");
  await page.getByRole("button", { name: "Signature: Calpulli" }).click();
  await page.getByRole("menuitem", { name: "Adriana Villa" }).click();
  await mockDocumentLibrary(page);
  const picker = page.getByRole("dialog", { name: "Select files" });
  await page.getByRole("button", { name: "Add attachments" }).click();
  await picker.getByLabel("Attachments", { exact: true }).setInputFiles({
    name: "map.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await picker.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("map.pdf", { exact: true })).toBeVisible();
  await save.click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  await open();
  await expect(subject).toHaveValue("Select your space");
  await expect(message).toHaveText("Use {selection_link}");
  await expect(page.getByText("map.pdf", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Signature: Adriana Villa" }).click();
  await page.getByRole("menuitem", { name: "New signature" }).click();
  const edit = page.getByRole("dialog", { name: "New signature" });
  await edit.getByLabel("Signature label").fill("Parking team");
  await edit.getByLabel("Name", { exact: true }).fill("Alex");
  await edit.getByRole("button", { name: "Save signature" }).click();
  await expect(page.getByText("Alex", { exact: true })).toBeVisible();
});

for (const status of ["failed", "uncertain", "unconfigured", "gmail_denied"]) {
  test(`selection email ${status} shows the delivery outcome in the top notification`, async ({
    page,
  }) => {
    await openVendor(page);
    await page.evaluate(
      (value) => Object.assign(window.fixture, { bookingEmailStatus: value }),
      status,
    );
    const open = page.getByRole("button", { name: "Send selection email" });
    await open.click();
    await page.getByRole("button", { name: "Send email", exact: true }).click();
    const popup = page.locator(".workspace-toast-error");
    const message =
      status === "failed"
        ? /Gmail could not send/
        : status === "gmail_denied"
          ? /vendor Gmail connection/
          : status === "unconfigured"
            ? /Booking email is not configured/
            : /Check Gmail Sent/;
    await expect(popup).toContainText(message);
    await expect(
      page.getByRole("dialog", {
        name: /^(Send selection email|Email delivery|Spot selection access)$/,
      }),
    ).toHaveCount(0);
    await popup.getByRole("button", { name: "Dismiss notification" }).click();
    await expect(popup).toHaveCount(0);
    await open.click();
    if (status === "uncertain") await expect(popup).toContainText(message);
    else
      await expect(
        page.getByRole("button", { name: "Send email", exact: true }),
      ).toBeEnabled();
  });
}

test("a failed vendor email keeps the draft open after dismissal", async ({
  page,
}) => {
  await openVendor(page);
  await page.evaluate(() =>
    Object.assign(window.fixture, { vendorEmailStatus: "failed" }),
  );
  await page.getByRole("button", { name: "Email vendor" }).click();
  await expect(
    page.getByRole("heading", { name: "Email preview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit email", exact: true }).click();
  const draft = page.getByRole("dialog", { name: "Email vendor" });
  const body = draft.getByRole("textbox", { name: "Body" });
  await body.fill("Keep this message");
  await draft.getByRole("button", { name: "Send email" }).click();
  const popup = page.getByRole("dialog", { name: "Vendor email" });
  await expect(popup).toContainText("Gmail did not accept");
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
  await expect(body).toHaveText("Keep this message");
  await expect(page.getByText(/Gmail did not accept/)).toHaveCount(0);
});

test("selection preview loads before sending and respects assigned and maximum spots", async ({
  page,
}) => {
  await openVendor(page);
  await page.evaluate(() =>
    Object.assign(window.fixture, {
      bookingDelay: 650,
      bookingAccess: { quantity: 99, assigned_count: 99, paid: true },
    }),
  );
  await page.getByRole("button", { name: "Send selection email" }).click();
  const dialog = page.getByRole("dialog", { name: "Send selection email" });
  await expect(dialog.getByText("Loading selection email…")).toBeAttached();
  await expect(dialog.locator('[data-slot="skeleton"]').first()).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Send email", exact: true }),
  ).toHaveCount(0);
  await expect(dialog.getByLabel("Spot count")).toHaveText("99");
  const send = dialog.getByRole("button", { name: "Send email", exact: true });
  await expect(send).toBeDisabled();
  await expect(
    dialog.getByText("All authorized spots are already assigned."),
  ).toBeVisible();
  await expect(dialog.locator('[data-slot="skeleton"]')).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Decrease spots" }),
  ).toBeDisabled();
  const plus = dialog.getByRole("button", { name: "Increase spots" });
  await plus.click();
  await expect(dialog.getByLabel("Spot count")).toHaveText("100");
  await expect(send).toBeEnabled();
  await expect(plus).toBeDisabled();
});

test("selection edits apply to one invitation and keep the private link required", async ({
  page,
}) => {
  await openVendor(page);
  const file = {
    name: "guide.txt",
    content_type: "text/plain",
    content_base64: "Z3VpZGU=",
  };
  await page.evaluate(
    (file) => Object.assign(window.fixture, { selectionFiles: [file] }),
    file,
  );
  await page.getByRole("button", { name: "Send selection email" }).click();
  const dialog = page.getByRole("dialog", { name: "Send selection email" });
  const preview = dialog.getByRole("group", { name: "Email preview" });
  await expect(preview).toContainText("[Private selection link]");
  await expect(preview).not.toContainText("guide.txt");
  await expect(
    dialog.getByRole("group", { name: "Attachments" }),
  ).toContainText("guide.txt");
  const edit = dialog.getByRole("button", { name: "Edit email", exact: true });
  await edit.click();
  await dialog.getByLabel("Subject").fill("Discard this");
  await dialog.getByRole("button", { name: "Cancel edit" }).click();
  await expect(preview).toContainText("Choose your vendor spots");
  await edit.click();
  await dialog.getByLabel("Subject").fill("Your invite");
  const body = dialog.getByRole("textbox", { name: "Body", exact: true });
  await expect(body).toHaveText("{selection_link}");
  await body.fill("Choose here");
  const send = dialog.getByRole("button", { name: "Send email", exact: true });
  await expect(send).toBeDisabled();
  await body.fill("Choose here {selection_link}");
  await send.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".workspace-toast-success")).toContainText("Sent");
  const request = await page.evaluate(
    () => window.fixture.calls.find((c) => c.path.endsWith("/invite"))?.body,
  );
  expect(JSON.parse(request!)).toMatchObject({
    template_revision: 0,
    edit: {
      subject: "Your invite",
      body_html: "<p>Choose here {selection_link}</p>",
      attachments: [file],
    },
  });
});

test("approval and denial use the same preview and send the reviewed message", async ({
  page,
}) => {
  await mockVendorActivity(page);
  for (const [index, key] of [
    [2, "approval"],
    [3, "declined"],
  ] as const) {
    await page.goto(
      "/tests/live-fixture.html?path=/mexica-new-year/applications%3Fevent_year%3D2027",
    );
    await page
      .getByRole("link", { name: "Sample Vendor " + index, exact: true })
      .click();
    await page.getByRole("button", { name: "Send email", exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: key === "approval" ? "Review approval email" : "Email vendor",
    });
    await expect(
      dialog.getByRole("heading", { name: "Email preview" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("group", { name: "Email preview" }),
    ).toContainText("Hello Example,");
    if (key === "approval") {
      await dialog.getByRole("button", { name: "Edit email" }).click();
      await dialog.getByLabel("Subject").fill("Acceptance details");
      await expect(
        dialog.getByRole("button", { name: /Signature:/ }),
      ).toHaveCount(0);
    }
    await dialog
      .getByRole("button", { name: /^Send (approval )?email$/ })
      .click();
    await expect(dialog).toHaveCount(0);
    const sent = await page.evaluate(
      () => window.fixture.calls.find((c) => c.path.endsWith("/email"))?.body,
    );
    expect(JSON.parse(sent!)).toMatchObject({
      template_key: key,
      subject: key === "approval" ? "Acceptance details" : "Application update",
      body_html: "<p>Hello Example,</p>",
    });
  }
});

test("booking authorization is separate from email delivery in vendor activity", async ({
  page,
}) => {
  await openVendor(page);
  await page.route("**/mny/vendors/*/events?*", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            vendor_id: "44444444-4444-4444-8444-444444444444",
            event_year: 2026,
            occurred_at: "2026-12-24T23:15:48Z",
            actor_id: null,
            actor_kind: "staff",
            kind: "booking_entitlement_changed",
            details: { previous_quantity: null, quantity: 2 },
          },
        ],
        total: 1,
        offset: 0,
        limit: 50,
      },
    }),
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("vendor-events-changed")),
  );
  await expect(
    page.getByText("Authorized 2 spots for selection"),
  ).toBeVisible();
  await expect(page.getByText("Spot selection email sent")).toHaveCount(0);
});

test("sent history matches the preview size and shows the saved signature once", async ({
  page,
}) => {
  await openVendor(page);
  await page.getByRole("button", { name: "Send selection email" }).click();
  const card = page.getByRole("group", { name: "Email preview" });
  await expect(card).toBeVisible();
  const width = await card.evaluate((el) => el.clientWidth);
  const font = await card.evaluate((el) => getComputedStyle(el).fontSize);
  await page.keyboard.press("Escape");
  await page.route("**/mny/vendors/*/events?*", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            vendor_id: "44444444-4444-4444-8444-444444444444",
            event_year: 2026,
            occurred_at: "2026-12-24T23:15:48Z",
            actor_id: null,
            actor_kind: "staff",
            kind: "email_sent",
            details: {
              recipient: "test@example.org",
              subject: "Pick a spot",
              body_text: "Plain copy",
              preview: {
                body_html:
                  "<p>Hello <strong>Alex</strong></p><p>[Private selection link omitted]</p>",
                signature: {
                  logo: true,
                  name: "",
                  role: "Saved team",
                  phone: "",
                  email: "vendors@example.org",
                  website: "example.org",
                },
                attachment_names: ["guide.pdf"],
              },
            },
          },
        ],
        total: 1,
        limit: 50,
        offset: 0,
      },
    }),
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("vendor-events-changed")),
  );
  await page
    .getByRole("article")
    .filter({ hasText: "Vendor email sent" })
    .getByRole("button", { name: "View email" })
    .click();
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS("font-size", font);
  expect(await card.evaluate((el) => el.clientWidth)).toBe(width);
  await expect(
    card.getByRole("img", { name: "Calpulli Tonalehqueh" }),
  ).toBeVisible();
  await expect(card.locator("em")).toHaveText("Saved team");
  await expect(card.locator("strong").last()).toHaveText("Alex");
  await expect(card).not.toContainText("Plain copy");
  await expect(page.getByRole("group", { name: "Attachments" })).toContainText(
    "guide.pdf",
  );
});

test("a paid pair can be placed manually without sending a selection link", async ({
  page,
}) => {
  await mockVendorActivity(page);
  await page.goto(
    "/tests/live-fixture.html?imported-approval&paid-pair&path=/mexica-new-year/applications/33333333-3333-4333-8333-000000000002",
  );
  await page.getByRole("button", { name: "Send selection email" }).click();
  const wave = page.getByRole("dialog", { name: "Send selection email" });
  await expect(
    wave.getByRole("button", { name: "Send email", exact: true }),
  ).toBeDisabled();
  await expect(wave.getByText(/Your paid booth has 20 feet/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "More selection actions" }).click();
  await page.getByRole("menuitem", { name: "Authorized spots" }).click();
  const dialog = page.getByRole("dialog", { name: "Authorized spots" });
  await expect(dialog.getByLabel("Spot count")).toHaveText("2");
  await expect(dialog.getByLabel("Decrease spots")).toBeDisabled();
  await expect(dialog.getByLabel("Booth depth")).toHaveValue("10");
  await expect(dialog.getByLabel("Booth depth")).toBeDisabled();
  const numbers = dialog.getByLabel(/Assign numbered spots/);
  await numbers.fill("23");
  const assign = dialog.getByRole("button", { name: "Assign spots" });
  await expect(assign).toBeDisabled();
  await numbers.fill("23, 24");
  page.once("dialog", (d) => d.accept());
  await assign.click();
  await expect(page.getByText(/Spots assigned. Review/)).toBeVisible();
  const writes = await page.evaluate(() =>
    window.fixture.calls.filter((c) => c.method !== "GET"),
  );
  expect(writes.map((w) => w.method)).toEqual(["PUT"]);
  expect(JSON.parse(writes[0].body)).toEqual({
    paid: true,
    quantity: 2,
    depth_ft: 10,
    assign_labels: ["23", "24"],
  });
});

test("verified payment keeps the invoice even for partial payments", async ({
  page,
}) => {
  await mockVendorActivity(page);
  await page.goto(
    "/tests/live-fixture.html?imported-approval&partial-invoice&path=/mexica-new-year/applications/33333333-3333-4333-8333-000000000002",
  );
  await expect(page.getByText("Payment needs review")).toBeVisible();
  await page.getByRole("button", { name: "Update payment" }).click();
  await page.getByLabel(/Confirmed invoice subtotal/).fill("950");
  await page.getByLabel("Total amount paid").fill("300");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  const bar = page.getByRole("region", { name: "Unsaved changes" });
  await expect(bar).toContainText("$950.00");
  await bar.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByText("Partial payment", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send selection email" }),
  ).toHaveCount(0);
  const patch = await page.evaluate(
    () => window.fixture.calls.find((c) => c.method === "PATCH")?.body,
  );
  expect(JSON.parse(patch!)).toMatchObject({
    payment_subtotal_cents: 95000,
    payment_paid_cents: 30000,
  });
});

test("staff can preview a 2027 payment confirmation without sending an invitation", async ({
  page,
}) => {
  await mockVendorActivity(page);
  await page.goto(
    "/tests/live-fixture.html?imported-approval&paid-pair&path=/mexica-new-year/applications/33333333-3333-4333-8333-000000000002",
  );
  await page.getByRole("button", { name: "Payment actions" }).click();
  await page.getByRole("menuitem", { name: "Review payment email" }).click();
  const dialog = page.getByRole("dialog", { name: "Review payment email" });
  await expect(
    dialog.getByText("Payment confirmed for Mexica New Year 2027"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  expect(
    await page.evaluate(() =>
      window.fixture.calls.filter((c) => c.method === "POST"),
    ),
  ).toEqual([]);
});
