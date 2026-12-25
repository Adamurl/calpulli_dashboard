import { expect, test } from "@playwright/test";

test("vendors can switch languages throughout the booking flow", async ({
  page,
}) => {
  await page.goto("/vendor-spots/preview");
  await page.getByRole("button", { name: "Español" }).click();
  await expect(page.locator("main")).toHaveAttribute("lang", "es");
  await page
    .getByRole("button", { name: "Enviar código de verificación" })
    .click();
  await page.getByLabel("Código de verificación").fill("123456");
  await page.getByRole("button", { name: "Verificar y continuar" }).click();
  await page
    .getByRole("button", { name: "Confirmar datos e iniciar 10 minutos" })
    .click();
  await page.getByRole("button", { name: "Espacio 1", exact: true }).click();
  await page
    .getByRole("button", { name: "Apartar espacios seleccionados" })
    .click();
  await expect(page.getByText(/Tu apartado vence en/)).toBeVisible();
  await page.getByRole("button", { name: "Confirmar reserva" }).click();
  await expect(
    page.getByText("Reserva confirmada", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();
  await expect(
    page.getByText("Reservation confirmed", { exact: true }),
  ).toBeVisible();
});

test("preview walks through verification and spot confirmation without sending requests", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/mny/booking/"))
      calls.push(request.url());
  });
  await page.goto("/vendor-spots/preview");
  await expect(page.getByText("Preview only.", { exact: false })).toBeHidden();
  await page.getByText("Preview controls").click();
  await expect(page.getByText("Preview only.", { exact: false })).toBeVisible();
  await page.getByText("Preview controls").click();
  await page.getByRole("button", { name: /send verification code/i }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: /verify and continue/i }).click();
  await expect(
    page.getByRole("heading", { name: "Check your details" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Confirm details and start 10-minute timer" })
    .click();
  await page.getByRole("button", { name: "Spot 1", exact: true }).click();
  await page.getByRole("button", { name: "Spot 2", exact: true }).click();
  await page.getByRole("button", { name: /hold selected spots/i }).click();
  await expect(page.getByText(/your hold expires in/i)).toBeVisible();
  await page.getByRole("button", { name: /confirm reservation/i }).click();
  await expect(page.getByText("Reservation confirmed")).toBeVisible();
  expect(calls).toEqual([]);
});

test("re-verification restores an existing hold and a reserved spot with missing label", async ({
  page,
}) => {
  await page.route("**/api/v1/mny/booking/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/invitation"))
      return route.fulfill({ json: { masked_email: "e***@example.com" } });
    if (path.endsWith("/verify"))
      return route.fulfill({ json: { session_token: "test-session" } });
    if (path.endsWith("/spots"))
      return route.fulfill({
        json: {
          vendor_name: "Example",
          event_year: 2027,
          authorized_count: 2,
          server_now: new Date().toISOString(),
          selection_expires_at: new Date(Date.now() + 600000).toISOString(),
          spots: [
            {
              id: "a",
              label: null,
              status: "mine_reserved",
              hold_expires_at: null,
            },
            {
              id: "b",
              label: "B",
              status: "mine_held",
              hold_expires_at: new Date(Date.now() + 120000).toISOString(),
            },
          ],
        },
      });
    return route.fulfill({ json: { status: "sent" } });
  });
  await page.goto("/vendor-spots#example-secret");
  await expect(page.getByText("e***@example.com")).toBeVisible();
  await page.getByRole("button", { name: /send verification code/i }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: /verify and continue/i }).click();
  await expect(page.getByText("Example", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Confirm details and start 10-minute timer" })
    .click();
  await expect(page.getByText("Spots a")).toBeVisible();
  await expect(page.getByRole("button", { name: "Spot B" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByRole("button", { name: /confirm reservation/i }),
  ).toBeVisible();
});

test("preview can open each screen directly without sending requests", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/mny/booking/"))
      calls.push(request.url());
  });
  await page.goto("/vendor-spots/preview");
  const nav = page.getByRole("navigation", { name: "Preview screens" });
  for (const [button, heading] of [
    ["Code", "Check your email"],
    ["Details", "Check your details"],
    ["Spots", "Choose your spots"],
    ["Confirmation", "Spots confirmed"],
    ["Email", "Choose your vendor spots"],
  ]) {
    await page.getByText("Preview controls").click();
    await nav.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
  expect(calls).toEqual([]);
});

test("2027 preview map and booking scenarios use fictional local data", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/mny/booking/"))
      calls.push(request.url());
  });
  await page.goto("/vendor-spots/preview");
  await page.getByText("Preview controls").click();
  await page
    .getByRole("navigation", { name: "Preview screens" })
    .getByRole("button", { name: "Spots", exact: true })
    .click();
  await expect(page.getByRole("img", { name: /2027 park map/ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Map spot f1", exact: true }),
  ).toHaveCount(0);
  const map = page.getByRole("img", { name: /2027 park map/ });
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(map).toHaveCSS("width", /px/);
  await expect(map).toHaveAttribute("style", /125%/);
  await page.getByRole("button", { name: "Reset map" }).click();
  await expect(map).toHaveAttribute("style", /100%/);
  await page.getByRole("button", { name: "Map spot 1", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Spot 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByText("Preview controls").click();
  await page.getByRole("button", { name: "Active hold" }).click();
  await expect(page.getByText(/your hold expires in/i)).toBeVisible();
  await page.getByText("Preview controls").click();
  await page.getByRole("button", { name: "Expired hold" }).click();
  await expect(page.getByText(/your hold has expired/i)).toBeVisible();
  await page.getByText("Preview controls").click();
  await page
    .getByRole("button", { name: "Already reserved", exact: true })
    .click();
  await expect(page.getByText("Spots 1")).toBeVisible();
  await page.getByText("Preview controls").click();
  await page
    .getByRole("navigation", { name: "Preview notifications" })
    .getByRole("button", { name: "Spot unavailable", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("no longer available");
  expect(calls).toEqual([]);
});

test("test workspace labels reservations as fictional", async ({ page }) => {
  await page.route("**/api/v1/mny/booking/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/invitation"))
      return route.fulfill({ json: { masked_email: "t***@example.org" } });
    if (path.endsWith("/verify"))
      return route.fulfill({ json: { session_token: "fictional" } });
    if (path.endsWith("/spots"))
      return route.fulfill({
        json: {
          vendor_name: "Test vendor",
          event_year: 9999,
          authorized_count: 1,
          server_now: new Date().toISOString(),
          selection_expires_at: new Date(Date.now() + 600000).toISOString(),
          spots: [
            {
              id: "TEST:1",
              label: "Test 1",
              status: "available",
              hold_expires_at: null,
            },
          ],
        },
      });
    return route.fulfill({ json: { status: "sent" } });
  });
  await page.goto("/vendor-spots#fictional-token");
  await page.getByRole("button", { name: /send verification code/i }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: /verify and continue/i }).click();
  await expect(page.getByText(/spots are fictional/i)).toBeVisible();
  await expect(page.getByText("Test workspace", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Confirm details and start 10-minute timer" })
    .click();
  await expect(page.getByRole("button", { name: "Spot Test 1" })).toBeVisible();
});

test("starting a test workspace selection sends the actual spot ID", async ({
  page,
}) => {
  let started = false;
  let selected: unknown;
  await page.route("**/api/v1/mny/booking/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/invitation"))
      return route.fulfill({ json: { masked_email: "t***@example.org" } });
    if (path.endsWith("/verify"))
      return route.fulfill({ json: { session_token: "fictional" } });
    const server_now = new Date().toISOString();
    const selection_expires_at = new Date(Date.now() + 600000).toISOString();
    if (path.endsWith("/start")) {
      expect(request.headers().authorization).toBe("Bearer fictional");
      expect(request.postDataJSON()).toEqual({});
      started = true;
      return route.fulfill({ json: { server_now, selection_expires_at } });
    }
    if (path.endsWith("/spots"))
      return route.fulfill({
        json: {
          vendor_name: "Test vendor",
          event_year: 9999,
          authorized_count: 1,
          server_now,
          selection_expires_at: started ? selection_expires_at : null,
          spots: [
            {
              id: "actual-spot-id",
              label: "1",
              status: "available",
              hold_expires_at: null,
            },
          ],
        },
      });
    if (path.endsWith("/hold")) {
      selected = request.postDataJSON();
      return route.fulfill({
        status: 409,
        json: { detail: "Spot unavailable" },
      });
    }
    return route.fulfill({ json: { status: "sent" } });
  });
  await page.goto("/vendor-spots#fictional-token");
  await page.getByRole("button", { name: /send verification code/i }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: /verify and continue/i }).click();
  await page
    .getByRole("button", { name: "Confirm details and start 10-minute timer" })
    .click();
  await expect(page.getByText(/Time left/)).toBeVisible();
  await page.getByRole("button", { name: "Map spot 1", exact: true }).click();
  await page.getByRole("button", { name: /hold selected spots/i }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(JSON.stringify(selected)).toContain("actual-spot-id");
});

test("the timer clears a held selection and private details", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/vendor-spots/preview");
  await page.getByText("Preview controls").click();
  await page.getByRole("button", { name: "Active hold" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await page.clock.fastForward(601000);
  await expect(page.getByRole("alert")).toContainText("Session expired");
  await expect(page.getByRole("timer")).toHaveCount(0);
  await expect(page.getByText(/Welcome, Sample Vendor/)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /confirm reservation/i }),
  ).toHaveCount(0);
});

test("saved map uses the event spot ID and recovers a lost confirmation response", async ({
  page,
}) => {
  let status = "available";
  const end = new Date(Date.now() + 600000).toISOString();
  const geometry = { left: 0, top: 0, width: 100, height: 100 };
  await page.route("**/api/v1/mny/booking/**", async (route) => {
    const req = route.request();
    const action = new URL(req.url()).pathname.split("/").pop();
    const timing = {
      server_now: new Date().toISOString(),
      selection_expires_at: end,
    };
    switch (action) {
      case "invitation":
        return route.fulfill({ json: { masked_email: "m***@example.org" } });
      case "verify":
        return route.fulfill({ json: { session_token: "test-session" } });
      case "start":
        return route.fulfill({ json: timing });
      case "spots":
        return route.fulfill({
          json: {
            ...timing,
            event_year: 2027,
            vendor_name: "Example",
            authorized_count: 1,
            bounds: geometry,
            spots: [
              {
                id: "actual-id",
                label: "42",
                status,
                position: { ...geometry, width: 20, height: 20, rotation: 0 },
              },
            ],
          },
        });
      case "hold":
        expect(req.postDataJSON()).toEqual({ spot_ids: ["actual-id"] });
        return route.fulfill({ json: { hold_expires_at: end } });
      case "confirm":
        expect(req.postDataJSON()).toEqual({ spot_ids: ["actual-id"] });
        status = "mine_reserved";
        return route.abort();
      default:
        return route.fulfill({ json: { status: "sent" } });
    }
  });
  await page.goto("/vendor-spots#private-test-invitation");
  await page.getByRole("button", { name: /send verification code/i }).click();
  expect(new URL(page.url()).hash).toBe("");
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: /verify and continue/i }).click();
  await page
    .getByRole("button", { name: /confirm details and start/i })
    .click();
  await page.getByRole("button", { name: "Map spot 42" }).click();
  await page.getByRole("button", { name: /hold selected spots/i }).click();
  await page.getByRole("button", { name: /confirm reservation/i }).click();
  await expect(page.getByText("Spots 42", { exact: true })).toBeVisible();
});

test("booking uses the dashboard split layout, map sidebar and notification pills", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto("/vendor-spots/preview");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    /CT_logo/,
  );
  await expect(page.locator(".booking-brand img")).toHaveAttribute(
    "src",
    /CT_logo/,
  );
  await expect(page.locator(".booking-brand span")).toHaveText(
    "Calpulli Tonalehqueh",
  );
  const photo = page.locator(".login-background img");
  await expect(photo).toBeVisible();
  const left = await page.locator(".booking-content").boundingBox();
  const image = await photo.boundingBox();
  const surface = (await page.locator(".booking-surface").boundingBox())!;
  expect(left!.x + left!.width / 2).toBeCloseTo((surface.x + image!.x) / 2, 0);
  expect(left!.y + left!.height / 2).toBeCloseTo(
    image!.y + image!.height / 2,
    0,
  );
  await page.getByText("Preview controls").click();
  await page
    .getByRole("navigation", { name: "Preview screens" })
    .getByRole("button", { name: "Spots", exact: true })
    .click();
  await page.getByText("Preview controls").click();
  await page
    .getByRole("navigation", { name: "Preview notifications" })
    .getByRole("button", { name: "Spot unavailable" })
    .click();
  await expect(page.locator(".workspace-toast-error")).toContainText(
    "no longer available",
  );
  const grid = await page.locator(".booking-grid").boundingBox();
  const map = await page.locator(".booking-preview-map").boundingBox();
  const key = await page.locator(".spot-map-legend").boundingBox();
  expect(grid!.x + grid!.width).toBeLessThan(map!.x);
  expect(key!.x).toBeCloseTo(map!.x, 0);
  expect(key!.y).toBeGreaterThanOrEqual(map!.y + map!.height - 1);
  await page.locator(".workspace-toast-error").hover();
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await page.getByRole("button", { name: "Spot 1", exact: true }).click();
  await page.getByRole("button", { name: /hold selected spots/i }).click();
  await expect(page.locator(".workspace-toast-success")).toContainText(
    "Spots held",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator(".booking-preview-map")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("preview notifications appear beneath the header", async ({ page }) => {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/vendor-spots/preview");
    for (const [label, message] of [
      ["Code sent", "a code has been sent"],
      ["Spots held", "Spots held"],
      ["Reservation saved", "Reservation saved"],
      ["Session expired", "Session expired"],
      ["Spot unavailable", "no longer available"],
      ["Too many attempts", "Please wait"],
      ["Request failed", "couldn't complete"],
      ["Invalid invitation", "link is unavailable"],
      ["Unexpected error", "Something went wrong"],
    ]) {
      await page.getByText("Preview controls").click();
      await page
        .getByRole("navigation", { name: "Preview notifications" })
        .getByRole("button", { name: label, exact: true })
        .click();
      const pill = page
        .locator(".workspace-toast")
        .filter({ hasText: message });
      await expect(pill).toBeVisible();
      const header = await page.locator(".booking-header").boundingBox();
      const position = await pill.boundingBox();
      expect(position!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
      await pill.hover();
      await pill.getByRole("button", { name: "Dismiss notification" }).click();
    }
    await expect(page.locator(".booking-brand span")).toHaveText(
      "Calpulli Tonalehqueh",
    );
    await expect(page.locator(".booking-brand span")).toBeVisible();
  }
});

test("header and notifications remain visible while scrolling", async ({
  page,
}) => {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 600 });
    await page.goto("/vendor-spots/preview");
    await page.getByText("Preview controls").click();
    await page.getByRole("button", { name: "Spots", exact: true }).click();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const header = page.locator(".booking-header");
    await expect(header).toBeInViewport();
    expect((await header.boundingBox())!.y).toBeCloseTo(0, 0);
    await page.getByText("Preview controls").click();
    await page
      .getByRole("navigation", { name: "Preview notifications" })
      .getByRole("button", { name: "Session expired" })
      .click();
    const pill = page.locator(".workspace-toast-error");
    await expect(pill).toBeInViewport();
    expect((await pill.boundingBox())!.y).toBeGreaterThanOrEqual(
      (await header.boundingBox())!.height,
    );
  }
});

test("countdown moves into the header after scrolling past it", async ({
  page,
}) => {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 600 });
    await page.goto("/vendor-spots/preview");
    await page.getByText("Preview controls").click();
    await page.getByRole("button", { name: "Spots", exact: true }).click();
    await expect(page.locator(".booking-timer")).toBeVisible();
    await expect(page.locator(".booking-header-timer")).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const timer = page.locator(".booking-header-timer");
    await expect(timer).toBeVisible();
    await expect(page.getByRole("timer")).toHaveCount(1);
    const header = await page.locator(".booking-header").boundingBox();
    const box = await timer.boundingBox();
    expect(
      Math.abs(box!.x + box!.width / 2 - (header!.x + header!.width / 2)),
    ).toBeLessThan(2);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(timer).toHaveCount(0);
    await expect(page.getByRole("timer")).toHaveCount(1);
  }
});

test("stacked notifications stay centered and fit each message", async ({
  page,
}) => {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/vendor-spots/preview");
    const show = async (name: string) => {
      await page.getByText("Preview controls").click();
      await page
        .getByRole("navigation", { name: "Preview notifications" })
        .getByRole("button", { name, exact: true })
        .click();
    };
    await show("Reservation saved");
    const short = page
      .locator(".workspace-toast")
      .filter({ hasText: "Reservation saved." });
    const original = (await short.boundingBox())!;
    await show("Too many attempts");
    const long = page
      .locator(".workspace-toast")
      .filter({ hasText: "Please wait" });
    await expect(long).toBeVisible();
    const smaller = (await short.boundingBox())!;
    const larger = (await long.boundingBox())!;
    expect(smaller.width).toBe(original.width);
    expect(smaller.width).toBeLessThan(larger.width);
    for (const box of [smaller, larger]) {
      expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
      expect(box.width).toBeLessThanOrEqual(width - 24);
    }
  }
});
