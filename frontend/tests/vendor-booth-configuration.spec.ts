import { expect, test, type Page } from "@playwright/test";

async function openChooser(
  page: Page,
  frontage: number,
  depth: number,
  reserved?: string,
) {
  let started = false;
  await page.route("**/api/v1/mny/booking/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const server_now = new Date().toISOString();
    const selection_expires_at = new Date(Date.now() + 600000).toISOString();
    if (path.endsWith("/invitation"))
      return route.fulfill({ json: { masked_email: "m***@example.org" } });
    if (path.endsWith("/verify"))
      return route.fulfill({ json: { session_token: "fictional" } });
    if (path.endsWith("/start")) {
      started = true;
      return route.fulfill({ json: { server_now, selection_expires_at } });
    }
    if (path.endsWith("/spots"))
      return route.fulfill({
        json: {
          vendor_name: "Example",
          event_year: 2027,
          authorized_count: frontage / 10,
          authorized_depth_ft: depth,
          server_now,
          selection_expires_at: started ? selection_expires_at : null,
          bounds: { left: 0, top: 0, width: 300, height: 200 },
          spots: ["11", "12", "13"].map((label, i, labels) => ({
            id: label,
            label,
            next_spot_id: label === "11" ? null : labels[i + 1],
            status: label === reserved ? "mine_reserved" : "available",
            rear_extension_allowed: label === "11",
            position: {
              left: 50 + i * 25,
              top: 50,
              width: 24,
              height: 24,
              rotation: 0,
            },
          })),
        },
      });
    if (path.endsWith("/hold"))
      return route.fulfill({
        json: { hold_expires_at: new Date(Date.now() + 120000).toISOString() },
      });
    if (path.endsWith("/confirm"))
      return route.fulfill({
        json: { confirmation_number: "ABCDEFGH", email_status: "sent" },
      });
    return route.fulfill({ json: { status: "sent" } });
  });
  await page.goto("/vendor-spots#fictional");
  await page.getByRole("button", { name: "Send verification code" }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(
    page.getByText(`${frontage} ft facing the public × ${depth} ft deep`),
  ).toBeVisible();
  await page.getByRole("button", { name: /Confirm details and start/ }).click();
}

test("two paid front spots require a full pair and allow shallow spots", async ({
  page,
}) => {
  await openChooser(page, 20, 10);
  await page.getByRole("button", { name: "Spot 12", exact: true }).click();
  const hold = page.getByRole("button", { name: "Hold selected spots" });
  await expect(hold).toBeDisabled();
  await page.getByRole("button", { name: "Map spot 13", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Spot 11, unavailable", exact: true }),
  ).toBeDisabled();
  await hold.click();
  await page.getByRole("button", { name: /Confirm reservation/ }).click();
  await expect(
    page.getByText("Reservation confirmed", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("20 ft facing the public × 10 ft deep"),
  ).toBeVisible();
});

test("a deep pair needs two adjacent spots that both allow extensions", async ({
  page,
}) => {
  await openChooser(page, 20, 20);
  await expect(
    page.getByText(/No available location fits your booth/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Spot 11, unavailable", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Hold selected spots" }),
  ).toBeDisabled();
});

test("a previously assigned spot is part of the paid frontage", async ({
  page,
}) => {
  await openChooser(page, 20, 10, "12");
  await expect(page.getByText(/Choose 1 spot\./)).toBeVisible();
  await page.getByRole("button", { name: "Spot 13", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Hold selected spots" }),
  ).toBeEnabled();
});

test("one deep booth excludes shallow spots on both map and grid", async ({
  page,
}) => {
  await openChooser(page, 10, 20);
  await expect(
    page.getByRole("button", { name: "Spot 12, unavailable", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Map spot 12, unavailable", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Español" }).click();
  await expect(
    page.getByText("10 pies de frente al público × 20 pies de fondo"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Espacio 11", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Apartar espacios seleccionados" }),
  ).toBeEnabled();
});
