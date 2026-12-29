import { expect, test, type Page } from "@playwright/test";

const previewFixture = "/tests/live-fixture.html?path=/vendor-spots/preview";

test("the preview requires login even on direct navigation", async ({
  page,
}) => {
  await page.goto("/vendor-spots/preview");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    /CT_logo/,
  );
  await expect(
    page.getByRole("heading", { name: "Welcome back." }),
  ).toBeVisible();
  await expect(page.getByText("Explore demo workspace")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Preview controls" }),
  ).toHaveCount(0);
  await expect(page.getByText("MNY Vendor Spot Selection")).toHaveCount(0);
});

test("the preview waits for authorization and closes on sign-out", async ({
  page,
}) => {
  await page.goto(previewFixture + "&signed-out&auth-delay=600");
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  await page.evaluate(() => window.fixture.signInAgain());
  await expect(page.getByText("Checking workspace access…")).toBeVisible();
  const controls = page.getByRole("button", { name: "Preview controls" });
  await expect(controls).toHaveCount(0);
  await expect(controls).toBeVisible();
  await page.evaluate(() => window.fixture.loseSession());
  await expect(controls).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("a rejected account cannot open the preview", async ({ page }) => {
  await page.goto(previewFixture + "&auth-denied");
  await expect(page.getByRole("alert")).toContainText("does not have access");
  await expect(
    page.getByRole("button", { name: "Preview controls" }),
  ).toHaveCount(0);
});

async function expectNoBookingRequests(page: Page) {
  const paths = await page.evaluate(() =>
    window.fixture.calls.map((call) => call.path),
  );
  expect(
    paths.filter((path) => path.startsWith("/api/v1/mny/booking/")),
  ).toEqual([]);
}

async function previewItem(page: Page, name: string, group?: string) {
  await page.getByRole("button", { name: "Preview controls" }).click();
  if (group)
    await page.getByRole("menuitem", { name: group, exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

test("expired link preview offers help without sending codes", async ({
  page,
}) => {
  await page.goto(previewFixture);
  await previewItem(page, "Expired link");
  await expect(
    page.getByRole("heading", { name: "This link has expired" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send verification code" }),
  ).toHaveCount(0);
  await expect(page.locator(".booking-intro a")).toHaveAttribute(
    "href",
    /^mailto:/,
  );
  await page.getByRole("button", { name: "Español" }).click();
  await expect(
    page.getByRole("heading", { name: "Este enlace ha vencido" }),
  ).toBeVisible();
  await previewItem(page, "Email");
  await expect(
    page.getByRole("button", { name: "Enviar código de verificación" }),
  ).toBeEnabled();
  await expectNoBookingRequests(page);
});

test("vendors can switch languages throughout the booking flow", async ({
  page,
}) => {
  await page.goto(previewFixture);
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
  await page.goto(previewFixture);
  await expect(page.getByText("MNY Vendor Spot Selection")).toBeVisible();
  await expect(
    page.getByText("Is this email correct? If not, contact the event team.", {
      exact: true,
    }),
  ).toBeVisible();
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
  await expect(
    page
      .getByRole("button", { name: /confirm reservation/i })
      .getByText(/hold expires in \d+:\d{2}/i),
  ).toBeVisible();
  await page.getByRole("button", { name: /confirm reservation/i }).click();
  await expect(page.getByText("Reservation confirmed")).toBeVisible();
  await expect(page.getByText("MNY Vendor Spot Selection")).toBeVisible();
  await expect(page.locator(".booking-receipt dd")).toHaveText([
    "Mexica New Year",
    "2027",
    "Sample Vendor",
    "1, 2",
  ]);
  await expect(page.getByText("Approved spots")).toHaveCount(0);
  await expect(page.locator("footer")).toHaveCount(0);
  const contact = page.getByRole("link", { name: "Contact", exact: true });
  await expect(contact).toHaveAttribute(
    "href",
    "mailto:vendors@aztecadancers.com",
  );
  await expect(contact).toBeVisible();
  const receiptMap = page.getByRole("img", {
    name: "Map of reserved spots 1, 2",
  });
  await expect(page.locator(".booking-reference")).toHaveText(
    /^Confirmation # [A-Z2-7]{8}$/,
  );
  const message = page.locator(".booking-receipt-message");
  await expect(message).toContainText("Your spots are confirmed.");
  await expect(message).toContainText("Tlazocamati");
  await expect(message.getByRole("link")).toHaveAttribute(
    "href",
    "mailto:vendors@aztecadancers.com",
  );
  await expect(receiptMap.locator("text")).toHaveText(["1", "2"]);
  expect(
    await receiptMap.evaluate(
      (map: SVGSVGElement) => map.viewBox.baseVal.width,
    ),
  ).toBeCloseTo(821.52);
  await expect(
    receiptMap.locator('rect[fill="#000"][stroke="none"]'),
  ).toHaveCount(2);
  await expect(
    receiptMap.locator('rect[fill="none"][stroke="#fff"]').first(),
  ).toBeAttached();
  await expect(receiptMap.locator("path")).toHaveCount(0);
  const print = page.getByRole("button", { name: "Print or save as PDF" });
  await page.evaluate(() => {
    window.print = () => (document.body.dataset.printed = "yes");
  });
  await print.click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
  await expect(page.locator(".booking-print-time")).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(receiptMap).toBeVisible();
  await expect(print).toBeHidden();
  await expect(contact).toBeHidden();
  await expect(page.locator(".booking-header")).toHaveCSS(
    "background-color",
    "rgb(0, 0, 0)",
  );
  await expect(page.locator(".booking-brand img")).toBeVisible();
  await expect(page.locator(".booking-brand")).toHaveText(
    "Calpulli Tonalehqueh",
  );
  await expect(page.locator(".booking-print-time")).toBeVisible();
  await expect(page.locator(".booking-print-time")).toHaveText(
    /Printed .*\d+:\d{2}/,
  );
  await expect(page.locator(".workspace-toast-viewport")).toBeHidden();
  await expectNoBookingRequests(page);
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
  await page.goto(previewFixture);

  for (const [button, heading] of [
    ["Code", "Check your email"],
    ["Details", "Check your details"],
    ["Spots", "Choose your spots"],
    ["Confirmation", "Reservation confirmed"],
    ["Email", "Choose your vendor spots"],
  ]) {
    await previewItem(page, button);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
  await expectNoBookingRequests(page);
});

test("2027 preview map and booking scenarios use fictional local data", async ({
  page,
}) => {
  await page.goto(previewFixture);
  await page.clock.install();
  await previewItem(page, "Spots");
  await expect(page.getByRole("img", { name: /2027 park map/ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Map spot f1", exact: true }),
  ).toHaveCount(0);
  const map = page.getByRole("img", { name: /2027 park map/ });
  await expect(
    page.getByText("MNY Vendor Spot Selection", {
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(page.getByText(/Mexica New Year \/ Vendor spots/)).toHaveCount(
    0,
  );
  await expect(
    page.getByText(
      /Welcome, Sample Vendor.*2 spots next to each other.*5 minutes/,
    ),
  ).toBeVisible();
  const viewport = page.locator(".booking-preview-map");
  await expect(viewport).toHaveCSS("cursor", "grab");
  await expect(viewport).toHaveCSS("scrollbar-width", "none");
  await expect(map).toHaveAttribute("style", /150%/);
  await viewport.scrollIntoViewIfNeeded();
  const frame = (await viewport.boundingBox())!;
  const offset = () => viewport.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  const initial = await offset();
  expect(initial[0]).toBeGreaterThan(0);
  expect(initial[1]).toBeGreaterThan(0);
  const x = frame.x + frame.width / 2;
  const y = frame.y + frame.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(viewport).toHaveCSS("cursor", "grabbing");
  await page.mouse.move(x + 50, y + 30, { steps: 5 });
  await page.mouse.up();
  expect(await offset()).toEqual([initial[0] - 50, initial[1] - 30]);
  await page.getByRole("button", { name: "Reset map" }).click();
  await expect.poll(offset).toEqual(initial);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(map).toHaveCSS("width", /px/);
  await expect(map).toHaveAttribute("style", /175%/);
  await page.getByRole("button", { name: "Reset map" }).click();
  await expect(map).toHaveAttribute("style", /150%/);
  await page.getByRole("button", { name: "Map spot 1", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Spot 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Hold selected spots" }).click();
  await expect(
    page
      .getByRole("button", { name: /confirm reservation/i })
      .getByText(/hold expires in \d+:\d{2}/i),
  ).toBeVisible();
  await page.clock.fastForward(301000);
  await expect(page.getByText(/your hold has expired/i)).toBeVisible();
  await previewItem(page, "Spot unavailable", "Spot selection");
  await expect(page.getByRole("alert")).toContainText("no longer available");
  await expectNoBookingRequests(page);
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
          authorized_count: 3,
          server_now,
          selection_expires_at: started ? selection_expires_at : null,
          spots: [
            {
              id: "actual-spot-id",
              label: "1",
              next_spot_id: "middle",
              status: "available",
              hold_expires_at: null,
            },
            {
              id: "middle",
              label: "2",
              status: "available",
              next_spot_id: "last",
            },
            { id: "last", label: "3", status: "available", next_spot_id: null },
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
  const middle = page.getByRole("button", { name: "Spot 2", exact: true });
  await middle.click();
  await page.getByRole("button", { name: "Spot 3", exact: true }).click();
  await middle.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(middle).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /hold selected spots/i }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(selected).toEqual({ spot_ids: ["actual-spot-id", "middle", "last"] });
});

test("the timer clears a held selection and private details", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(previewFixture);
  await previewItem(page, "Spots");
  await page.getByRole("button", { name: "Spot 1", exact: true }).click();
  await page.getByRole("button", { name: "Hold selected spots" }).click();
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
            confirmation_number: status === "mine_reserved" ? "VJ7T4Y3W" : null,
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
  await expect(
    page.getByRole("img", { name: "Map of reserved spots 42" }),
  ).toBeVisible();
  await expect(page.locator(".booking-reference")).toHaveText(
    "Confirmation # VJ7T4Y3W",
  );
  await expect(page.locator(".booking-receipt-message")).toContainText(
    "Your spot is confirmed. If you haven’t received a confirmation email",
  );
  await expect(page.locator(".booking-receipt dd")).toHaveText([
    "Mexica New Year",
    "2027",
    "Example",
    "42",
  ]);
});

test("booking uses the dashboard split layout, map sidebar and notification pills", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(previewFixture);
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
  await previewItem(page, "Spots");
  await previewItem(page, "Spot unavailable", "Spot selection");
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
    await page.goto(previewFixture);
    for (const [group, label, message] of [
      ["Invitation", "Code sent", "a code has been sent"],
      ["Spot selection", "Spots held", "Spots held"],
      ["Receipt", "Reservation saved", "Reservation saved"],
      ["Spot selection", "Session expired", "Session expired"],
      ["Spot selection", "Spot unavailable", "no longer available"],
      ["Verification", "Too many attempts", "Please wait"],
      ["Verification", "Request failed", "couldn't complete"],
      ["Invitation", "Invalid invitation", "link is unavailable"],
      ["Receipt", "Email sent", "Confirmation email sent"],
      ["Receipt", "Print receipt", "print your receipt"],
    ]) {
      await previewItem(page, label, group);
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
    await previewItem(page, "Adjacent spots", "Spot selection");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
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
    await page.goto(previewFixture);
    await previewItem(page, "Spots");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const header = page.locator(".booking-header");
    await expect(header).toBeInViewport();
    expect((await header.boundingBox())!.y).toBeCloseTo(0, 0);
    await previewItem(page, "Session expired", "Spot selection");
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
    await page.goto(previewFixture);
    await previewItem(page, "Spots");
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

for (const width of [1280, 375]) {
  test(`selection count and map stay in place at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(previewFixture);
    await previewItem(page, "Spots");
    await expect(page.getByText("Approved spots")).toHaveCount(0);
    const count = page.getByText(/of 2 remaining selected/);
    const map = page.getByRole("heading", { name: "Spot map" });
    await expect(map).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const position = async () =>
      Promise.all(
        [count, map].map((item) =>
          item.evaluate((el) => {
            const box = el.getBoundingClientRect();
            return [box.right + window.scrollX, box.top + window.scrollY];
          }),
        ),
      );
    const initial = await position();
    for (const n of [5, 6]) {
      await page
        .getByRole("button", { name: "Spot " + n, exact: true })
        .click();
      expect(await position()).toEqual(initial);
    }
    await expect(page.getByText("Selected spots: 5, 6")).toBeVisible();
    await page.getByRole("button", { name: "Hold selected spots" }).click();
    await expect(
      page.getByRole("button", { name: /confirm reservation/i }),
    ).toBeVisible();
    expect(await position()).toEqual(initial);
  });
}

test("the card keeps picks together across the grid and map", async ({
  page,
}) => {
  await page.goto(previewFixture);
  await previewItem(page, "Spots");
  const spot = (n: number) =>
    page.getByRole("button", { name: "Spot " + n, exact: true });
  const header = page.locator(".booking-grid-title");
  const hold = header.getByRole("button", { name: /hold selected spots/i });
  await expect(hold).toBeDisabled();
  await expect(hold).toHaveCSS("border-radius", "999px");
  await spot(11).click();
  await page
    .getByRole("button", { name: "Map spot 12", exact: true })
    .press("Enter");
  const dialog = page.getByRole("dialog", {
    name: "Choose spots next to each other",
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Got it" }).click();
  await expect(spot(12)).toHaveAttribute("aria-pressed", "false");
  await expect(spot(11)).toHaveAttribute("aria-pressed", "true");
  await spot(13).click();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(dialog).toBeHidden();
  await spot(13).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await spot(10).click();
  await expect(header.getByText("Selected spots: 11, 10")).toBeVisible();
  await hold.click();
  await expect(
    header.getByRole("button", { name: /confirm reservation/i }),
  ).toBeVisible();
});

test("stacked notifications stay centered and fit each message", async ({
  page,
}) => {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(previewFixture);
    await previewItem(page, "Reservation saved", "Receipt");
    const short = page
      .locator(".workspace-toast")
      .filter({ hasText: "Reservation saved." });
    const original = (await short.boundingBox())!;
    await previewItem(page, "Too many attempts", "Verification");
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

test("preview submenus leave a gap on either side of the main menu", async ({
  page,
}) => {
  for (const width of [1280, 620, 560, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(previewFixture);
    await page.getByRole("button", { name: "Preview controls" }).click();
    const verification = page.getByRole("menuitem", { name: "Verification" });
    await verification.hover();
    await expect(verification).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await expect(
      page.getByRole("menu", { name: "Preview controls" }),
    ).toHaveCSS("box-shadow", "none");
    await expect(page.getByRole("menu", { name: "Verification" })).toHaveCSS(
      "box-shadow",
      "none",
    );
    const main = (await page
      .getByRole("menu", { name: "Preview controls" })
      .boundingBox())!;
    const header = (await page.locator(".booking-header").boundingBox())!;
    expect(Math.abs(main.y - header.y - header.height - 9)).toBeLessThanOrEqual(
      1,
    );
    const sub = (await page
      .getByRole("menu", { name: "Verification" })
      .boundingBox())!;
    const gap = Math.max(
      main.x - sub.x - sub.width,
      sub.x - main.x - main.width,
    );
    expect(Math.abs(gap - 9)).toBeLessThanOrEqual(1);
    expect(sub.x).toBeGreaterThanOrEqual(0);
    expect(sub.x + sub.width).toBeLessThanOrEqual(width);
    await page.getByRole("menuitem", { name: "Request failed" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
  }
});
