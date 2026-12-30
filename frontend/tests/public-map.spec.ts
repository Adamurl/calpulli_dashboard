import { expect, test } from "@playwright/test";

const endpoint = "**/api/v1/mny/booking/public-map";
const inventory = {
  event_year: 2027,
  bounds: null,
  spots: Array.from({ length: 176 }, (_, i) => ({
    id: String(i + 1),
    label: String(i + 1),
    rear_extension_allowed: i !== 1 && i !== 4,
    next_spot_id: i === 5 || i === 175 ? null : String(i + 2),
    position: null,
  })),
};

test("public map shows only rear extension rules even with older inventory data", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    requests.push(request.method() + " " + new URL(request.url()).pathname);
    expect(request.headers().authorization).toBeUndefined();
    const spots = inventory.spots.map((spot, i) => ({
      ...spot,
      status:
        i === 3
          ? "held"
          : i === 4
            ? "reserved"
            : i > 6
              ? "unavailable"
              : "available",
    }));
    await route.fulfill({ json: { ...inventory, spots } });
  });
  await page.goto("/vendor-map");
  const map = page.getByRole("img", { name: "Numbered vendor spots" });
  await expect(map.locator("text")).toHaveCount(176);
  await expect(page).toHaveTitle(/Vendor spot map/);
  const frame = page.getByRole("region", { name: "Park map" });
  const view = () =>
    frame.evaluate((node) => [
      node.scrollWidth,
      node.scrollLeft,
      node.scrollTop,
    ]);
  const note = page.getByText(/Any booth with a red outline/);
  await expect(note).toHaveCSS("font-size", "16px");
  const noteBox = await note.boundingBox();
  const resetBox = await page
    .getByRole("button", { name: "Reset map" })
    .boundingBox();
  expect(
    Math.abs(
      noteBox!.y + noteBox!.height / 2 - resetBox!.y - resetBox!.height / 2,
    ),
  ).toBeLessThan(2);
  const initial = await view();
  await page.getByRole("button", { name: "Zoom in" }).click();
  expect((await view())[0]).toBeGreaterThan(initial[0]);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await frame.evaluate((node) => node.scrollTo(0, 0));
  await page.getByRole("button", { name: "Reset map" }).click();
  expect(await view()).toEqual(initial);
  await expect(
    page.getByRole("button", { name: /All numbers|^Map$|Refresh|10 ×/ }),
  ).toHaveCount(0);
  await expect(
    page.getByText(/View possible locations|Zoom in and drag/),
  ).toHaveCount(0);
  const spot = (number: number) => map.locator("g").nth(number - 1);
  await expect(spot(1).locator("rect")).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(spot(1).locator("rect")).toHaveCSS("stroke", "none");
  await expect(spot(2).locator("rect")).toHaveCSS("stroke", "rgb(208, 30, 24)");
  await expect(spot(2).locator("title")).toHaveText(
    "Spot 2, No rear extension",
  );
  for (const number of [4, 5, 176]) {
    await expect(spot(number)).toHaveCSS("opacity", "1");
    await expect(spot(number).locator("rect")).toHaveCSS(
      "stroke",
      number === 5 ? "rgb(208, 30, 24)" : "none",
    );
    await expect(spot(number).locator("rect")).toHaveCSS(
      "fill",
      "rgb(255, 255, 255)",
    );
  }
  await expect(page.locator(".public-map")).not.toContainText(
    /availab|reserved|taken|on hold|faded/i,
  );
  await expect(page.locator(".spot-map-legend span")).toHaveText([
    "Rear extension allowed",
    "No rear extension",
  ]);
  await expect(page.getByText(/March 12/)).toHaveCount(0);
  const key = await page
    .getByText("No rear extension", { exact: true })
    .boundingBox();
  const bounds = await frame.boundingBox();
  expect(key!.y).toBeGreaterThan(bounds!.y + bounds!.height);
  expect(new Set(requests)).toEqual(
    new Set(["GET /api/v1/mny/booking/public-map"]),
  );
});

test("previous spots retain their rear extension labels in both languages", async ({
  page,
}) => {
  await page.route(endpoint, (route) => route.fulfill({ json: inventory }));
  await page.goto("/vendor-map?spots=2,4,5");
  const note = page.getByRole("status");
  await expect(note).toContainText("2026 location");
  await expect(note).toContainText("Spot 2, No rear extension");
  await expect(note).toContainText("Spot 4, Rear extension allowed");
  await expect(note).toContainText("Spot 5, No rear extension");
  const map = page.getByRole("img", { name: "Numbered vendor spots" });
  const outlines = map.locator("rect.public-reference-ring");
  await expect(outlines).toHaveCount(3);
  await expect(outlines.first()).toHaveCSS("stroke", "rgb(19, 86, 232)");
  const restricted = map.locator("g").nth(1).locator("rect");
  await expect(restricted).toHaveCSS("stroke", "rgb(208, 30, 24)");
  const box = (await restricted.boundingBox())!;
  const ring = (await outlines.first().boundingBox())!;
  expect(ring.x).toBeLessThan(box.x);
  expect(ring.x + ring.width).toBeGreaterThan(box.x + box.width);
  await expect(map.locator("g").nth(3)).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Español" }).click();
  await expect(note).toContainText("Espacio 5, Sin ampliación trasera");
  await expect(page.locator(".public-map")).not.toContainText(
    /disponib|reservad|apartado|ocupado/i,
  );
});

test("invalid or incomplete reference numbers leave the map unchanged", async ({
  page,
}) => {
  await page.route(endpoint, (route) => route.fulfill({ json: inventory }));
  for (const query of ["2,2", "2,0", "2,999", "02", "1,2,3,4", "2&spots=3"]) {
    await page.goto("/vendor-map?spots=" + query);
    await expect(
      page.getByRole("img", { name: "Numbered vendor spots" }),
    ).toBeVisible();
    await expect(page.getByRole("status")).toHaveCount(0);
    await expect(page.locator(".public-reference-ring")).toHaveCount(0);
  }
});

test("mobile users can recover from an error and view the map in Spanish", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.route(endpoint, (route) => route.fulfill({ status: 503 }));
  await page.goto("/vendor-map");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Español" }).click();
  await expect(page.getByRole("alert")).toContainText("No se pudo cargar");
  await page.route(endpoint, (route) => route.fulfill({ json: inventory }));
  await page.reload();
  await page.getByRole("button", { name: "Español" }).click();
  await expect(
    page.getByText("Sin ampliación trasera", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/borde rojo/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Guía/ })).toHaveAttribute(
    "href",
    "/vendor-guide-2027.pdf",
  );
  await expect(
    page.getByRole("img", { name: "Espacios numerados para vendedores" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(375);
});
test("missing coordinates show every extension rule without sample data", async ({
  page,
}) => {
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: {
        ...inventory,
        bounds: { left: 0, top: 0, width: 100, height: 100 },
      },
    }),
  );
  await page.goto("/vendor-map?lang=es&spots=1");
  await expect(page.getByRole("listitem")).toHaveCount(176);
  await expect(page.getByRole("listitem").first()).toHaveCSS(
    "outline-style",
    "solid",
  );
  await expect(page.getByRole("status")).toContainText(
    "Espacio 1, Se permite ampliar hacia atrás",
  );
  await expect(page.getByRole("listitem").nth(1)).toHaveAccessibleName(
    "Espacio 2, Sin ampliación trasera",
  );
  await expect(
    page.getByRole("img", { name: "Espacios numerados para vendedores" }),
  ).toHaveCount(0);
  await page.route(endpoint, (route) =>
    route.fulfill({ json: { ...inventory, spots: [] } }),
  );
  await page.reload();
  await expect(
    page.getByText("Aún no se han publicado espacios."),
  ).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(0);
});
