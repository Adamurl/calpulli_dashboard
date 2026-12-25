import { expect, test } from "@playwright/test";

test("staff authorizes verified spots before sending a selection email", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?accepted-archive&path=${encodeURIComponent("/mexica-new-year/applications?event_year=2026")}`,
  );
  await page.getByRole("link", { name: "Archived Vendor" }).click();
  await page.getByRole("button", { name: "Send selection email" }).click();
  const access = page.getByRole("region", { name: "Spot selection access" });
  const email = access.getByRole("button", { name: "Confirm and send email" });
  await expect(email).toBeDisabled();
  await access
    .getByRole("checkbox", { name: "Zelle payment verified" })
    .check();
  await access.getByRole("spinbutton", { name: "Authorized spots" }).fill("2");
  await access.getByRole("button", { name: "Save access" }).click();
  await expect(access.getByRole("status")).toHaveText(
    "Spot selection access saved.",
  );
  await expect(email).toBeEnabled();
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
  expect(requests.some((call) => call.path.endsWith("/invite"))).toBe(true);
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
