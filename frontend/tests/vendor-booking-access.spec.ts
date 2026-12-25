import { expect, test, type Page } from "@playwright/test";

async function openVendor(page: Page) {
  await page.route("**/mny/vendors/*/events?*", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 50, offset: 0 } }),
  );
  await page.goto(
    `/tests/live-fixture.html?accepted-archive&path=${encodeURIComponent("/mexica-new-year/applications?event_year=2026")}`,
  );
  await page.getByRole("link", { name: "Archived Vendor" }).click();
}
test("staff can authorize spots and send in one action", async ({ page }) => {
  await openVendor(page);
  await page.getByRole("button", { name: "Send selection email" }).click();
  const access = page.getByRole("dialog", { name: "Send selection email" });
  const email = access.getByRole("button", { name: "Confirm and send email" });
  const count = access.getByRole("spinbutton", { name: "Authorized spots" });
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
  await count.fill("0");
  await expect(email).toBeDisabled();
  await count.fill("2");
  await expect(email).toBeEnabled();
  await expect(email).toHaveCSS("background-image", "none");
  await expect(email).toHaveCSS("box-shadow", "none");
  const dialog = await page.getByRole("dialog").boundingBox();
  const action = await email.boundingBox();
  expect(dialog!.x + dialog!.width - action!.x - action!.width).toBeLessThan(
    30,
  );
  await email.click();
  await expect(page.getByRole("status").last()).toHaveText(
    "Selection email sent.",
  );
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
  await dialog.getByRole("spinbutton").fill("2");
  await dialog.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByText("Spot selection access saved.")).toBeVisible();
  await page.getByRole("button", { name: "Send selection email" }).click();
  await expect(dialog.getByRole("spinbutton")).toHaveValue("2");
  const calls = await page.evaluate(() =>
    (
      window as unknown as {
        fixture: { calls: { path: string; method: string }[] };
      }
    ).fixture.calls.filter((call) => call.path.includes("/booking/staff/")),
  );
  expect(calls.map((call) => call.method)).toEqual(["GET", "PUT", "GET"]);
});

test("vendor mail uses a saved draft without signature controls or approval", async ({
  page,
}) => {
  await openVendor(page);
  await page.getByRole("button", { name: "Email vendor" }).click();
  const dialog = page.getByRole("dialog", { name: "Email vendor" });
  await expect(dialog.getByLabel("Subject")).toHaveValue(
    "Mexica New Year 2026",
  );
  await expect(dialog.getByRole("textbox", { name: "Body" })).toHaveText(
    "Hello Example,",
  );
  await expect(dialog.getByRole("button", { name: /Signature:/ })).toHaveCount(
    0,
  );
  await dialog.getByRole("button", { name: "Send email" }).click();
  await expect(dialog).toHaveCount(0);
  const sent = await page.evaluate(() =>
    window.fixture.calls.filter((call) => call.path.endsWith("/email")),
  );
  expect(JSON.parse(sent[0].body)).toMatchObject({
    purpose: "individual",
    template_key: "individual",
    template_revision: 0,
  });
});

test("Templates lists tagged vendor messages and saves copy and signature", async ({
  page,
}) => {
  await page.goto("/tests/live-fixture.html?path=/presentations/templates");
  const section = page.getByRole("region", { name: "Vendor email templates" });
  await expect(section.getByText("Vendors", { exact: true })).toHaveCount(7);
  await section
    .getByRole("button", { name: "Spot selection invitation" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Spot selection invitation",
  });
  await dialog.getByLabel("Subject").fill("Select your space");
  const message = dialog.getByRole("textbox", { name: "Message" });
  await message.fill("Welcome");
  await dialog.getByRole("button", { name: "Save template" }).click();
  const popup = page.getByRole("dialog", { name: "Could not save template" });
  await expect(popup).toContainText("selection_link");
  await popup.getByRole("button", { name: "Dismiss" }).click();
  await expect(message).toHaveText("Welcome");
  await message.fill("Use {selection_link}");
  await dialog.getByRole("button", { name: "Signature: Calpulli" }).click();
  await page.getByRole("menuitem", { name: "Adriana Villa" }).click();
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(dialog).toHaveCount(0);
  await section
    .getByRole("button", { name: "Spot selection invitation" })
    .click();
  await expect(dialog.getByLabel("Subject")).toHaveValue("Select your space");
  await expect(message).toHaveText("Use {selection_link}");
  await expect(
    dialog.getByRole("button", { name: "Signature: Adriana Villa" }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Signature: Adriana Villa" })
    .click();
  await page.getByRole("menuitem", { name: "New signature" }).click();
  const edit = page.getByRole("dialog", { name: "New signature" });
  await edit.getByLabel("Signature label").fill("Parking team");
  await edit.getByLabel("Name", { exact: true }).fill("Alex");
  await edit.getByRole("button", { name: "Save signature" }).click();
  await expect(dialog.getByText("Alex", { exact: true })).toBeVisible();
});

for (const status of ["failed", "uncertain"]) {
  test(`selection email ${status} opens a dismissible error without an inline warning`, async ({
    page,
  }) => {
    await openVendor(page);
    await page.evaluate(
      (value) => Object.assign(window.fixture, { bookingEmailStatus: value }),
      status,
    );
    const open = page.getByRole("button", { name: "Send selection email" });
    await open.click();
    await page.getByRole("button", { name: "Confirm and send email" }).click();
    const popup = page.getByRole("dialog", { name: "Email delivery" });
    const message =
      status === "failed" ? /not accepted/ : /Check the sent mailbox/;
    await expect(popup).toContainText(message, { timeout: 2500 });
    await popup.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(page.getByText(message)).toHaveCount(0);
    await open.click();
    if (status === "uncertain") await expect(popup).toBeVisible();
    else
      await expect(
        page.getByRole("button", { name: "Confirm and send email" }),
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
