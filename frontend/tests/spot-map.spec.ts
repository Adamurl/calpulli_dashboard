import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/mny/vendors/*/events?*", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 50, offset: 0 } }),
  );
});

test("spot layout is centered on opening and reset", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  const viewport = page.getByLabel("Scrollable park map");
  const spots = page.locator(".spot-map > g");
  const centerDifference = async () => {
    const [view, group] = await Promise.all([
      viewport.boundingBox(),
      spots.boundingBox(),
    ]);
    if (!view || !group) throw new Error("Map is not visible");
    return [
      Math.abs(view.x + view.width / 2 - group.x - group.width / 2),
      Math.abs(view.y + view.height / 2 - group.y - group.height / 2),
    ];
  };
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeEnabled();
  await expect
    .poll(centerDifference)
    .toEqual([expect.closeTo(0, 0), expect.closeTo(0, 0)]);
  await viewport.evaluate((el) => {
    el.scrollLeft = 0;
    el.scrollTop = 0;
  });
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect
    .poll(centerDifference)
    .toEqual([expect.closeTo(0, 0), expect.closeTo(0, 0)]);
  await page.getByRole("button", { name: "Event year, 2027" }).click();
  await page.getByRole("menuitemradio", { name: "2026" }).click();
  await expect
    .poll(centerDifference)
    .toEqual([expect.closeTo(0, 0), expect.closeTo(0, 0)]);
  await page.setViewportSize({ width: 1100, height: 750 });
  await expect
    .poll(centerDifference)
    .toEqual([expect.closeTo(0, 0), expect.closeTo(0, 0)]);
});

test("map starts between zoom limits and reset restores the starting view", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  const map = page.getByRole("group", { name: "Select a vendor spot" });
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  const zoomOut = page.getByRole("button", { name: "Zoom out" });
  await expect(zoomIn).toBeEnabled();
  await expect(zoomOut).toBeEnabled();
  const originalWidth = await map.evaluate(
    (el) => el.getBoundingClientRect().width,
  );
  await zoomOut.click();
  await expect
    .poll(() => map.evaluate((el) => el.getBoundingClientRect().width))
    .toBeLessThan(originalWidth);
  await page.getByRole("button", { name: "Reset" }).click();
  await expect
    .poll(() => map.evaluate((el) => el.getBoundingClientRect().width))
    .toBeCloseTo(originalWidth, 0);
  await zoomIn.click();
  await expect
    .poll(() => map.evaluate((el) => el.getBoundingClientRect().width))
    .toBeGreaterThan(originalWidth);
  for (let i = 0; i < 3; i++) await zoomOut.click();
  await expect(zoomOut).toBeDisabled();
  await expect(zoomIn).toBeEnabled();
  const viewport = page.getByLabel("Scrollable park map");
  for (const size of [
    { width: 1500, height: 900 },
    { width: 1100, height: 750 },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(async () => {
        const [mapBox, viewBox] = await Promise.all([
          map.boundingBox(),
          viewport.boundingBox(),
        ]);
        return (
          !!mapBox &&
          !!viewBox &&
          Math.abs(
            mapBox.width -
              Math.max(viewBox.width, (viewBox.height * 2282) / 1712),
          ) < 1 &&
          mapBox.height >= viewBox.height - 1
        );
      })
      .toBe(true);
  }
  const minWidth = await map.evaluate((el) => el.getBoundingClientRect().width);
  await viewport.dispatchEvent("wheel", { deltaY: -100, shiftKey: true });
  await expect
    .poll(() => map.evaluate((el) => el.getBoundingClientRect().width))
    .toBeCloseTo(minWidth, 0);
  for (let i = 0; i < 6; i++) await zoomIn.click();
  await expect(zoomIn).toBeDisabled();
  await expect(zoomOut).toBeEnabled();
});

test("the existing map remains visible for both years when layout data is unavailable", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?layout-failure&path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  await expect(
    page.getByRole("region", { name: "Vendor spot map" }).getByRole("alert"),
  ).toContainText("Unable to load the map");
  await expect(page.locator(".spot-map")).toHaveCSS("filter", "blur(5px)");
  const alertBox = await page
    .getByRole("region", { name: "Vendor spot map" })
    .getByRole("alert")
    .boundingBox();
  const viewportBox = await page
    .getByLabel("Scrollable park map")
    .boundingBox();
  expect(
    alertBox &&
      viewportBox &&
      Math.abs(
        alertBox.y +
          alertBox.height / 2 -
          (viewportBox.y + viewportBox.height / 2),
      ),
  ).toBeLessThan(80);
  await expect(
    page.getByRole("button", { name: "Spot 1, unknown" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Event year, 2027" }).click();
  await page.getByRole("menuitemradio", { name: "2026" }).click();
  await expect(
    page.getByRole("button", { name: "Spot 1, assigned" }),
  ).toBeVisible();
});

test("map and vendor list show independent skeletons while loading", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?spot-delay=900&accepted-delay=1400&path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  const map = page.getByRole("region", { name: "Vendor spot map" });
  const vendors = page.getByRole("region", {
    name: "Accepted vendors",
    exact: true,
  });
  await expect(map).toHaveAttribute("aria-busy", "true");
  await expect(map.locator(".spot-map-skeleton")).toBeVisible();
  await expect(vendors).toHaveAttribute("aria-busy", "true");
  await expect(vendors.locator(".skeleton-row").first()).toBeVisible();
  await expect(map).toHaveAttribute("aria-busy", "false");
  await expect(vendors).toHaveAttribute("aria-busy", "false");
  await expect(
    page.getByRole("button", { name: "Spot 1, unknown" }),
  ).toBeVisible();
  await expect(
    vendors.getByText("Sample Vendor 2", { exact: true }),
  ).toBeVisible();
});

test("vendor rows can use the full height above pagination", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  const rows = page.locator(".spot-vendors-card .table-scroll");
  const pagination = page.locator(".spot-vendors-card .data-pagination");
  await expect(rows).toHaveCSS("max-height", "none");
  await expect
    .poll(async () => {
      const [rowsBox, footerBox] = await Promise.all([
        rows.boundingBox(),
        pagination.boundingBox(),
      ]);
      return rowsBox && footerBox
        ? Math.abs(rowsBox.y + rowsBox.height - footerBox.y)
        : Infinity;
    })
    .toBeLessThan(2);
});

test("staff can inspect spots without treating missing inventory as free", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?spot-map-test&path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  await expect(
    page.getByRole("heading", { name: "Spot Assignments" }),
  ).toBeVisible();
  const stats = page.getByRole("region", { name: "2027 vendor statistics" });
  await expect(stats.getByText("Applications")).toBeVisible();
  await expect(stats.getByText("Total paid")).toBeVisible();
  await expect(stats.getByText("Requested spots")).toBeVisible();
  await expect(stats.getByText("Assigned spots")).toBeVisible();
  const mapCard = page.locator(".spot-map-card");
  const tableHeader = page.locator(".spot-vendors-card thead");
  const mapControls = page.locator(".spot-map-controls");
  const searchBar = page.locator(".spot-vendors-card .table-filter-bar");
  const pageIcon = page.locator(".page-title svg");
  const mapHeading = page.getByRole("heading", {
    name: "Emma Prusch Park map",
  });
  const pagination = page.locator(".spot-vendors-card .data-pagination");
  const tableScroll = page.locator(".spot-vendors-card .table-scroll");
  const legend = page.locator(".spot-map-legend");
  await expect(mapCard.locator(".spot-map-legend")).toHaveCount(0);
  await expect
    .poll(async () => {
      const [
        mapBox,
        headerBox,
        controlsBox,
        searchBox,
        iconBox,
        headingBox,
        paginationBox,
        scrollBox,
        legendBox,
      ] = await Promise.all([
        mapCard.boundingBox(),
        tableHeader.boundingBox(),
        mapControls.boundingBox(),
        searchBar.boundingBox(),
        pageIcon.boundingBox(),
        mapHeading.boundingBox(),
        pagination.boundingBox(),
        tableScroll.boundingBox(),
        legend.boundingBox(),
      ]);
      if (
        !mapBox ||
        !headerBox ||
        !controlsBox ||
        !searchBox ||
        !iconBox ||
        !headingBox ||
        !paginationBox ||
        !scrollBox ||
        !legendBox
      )
        return false;
      return (
        Math.abs(mapBox.x - iconBox.x) < 2 &&
        Math.abs(headingBox.x - iconBox.x) < 2 &&
        Math.abs(mapBox.y + mapBox.height - paginationBox.y) < 2 &&
        Math.abs(scrollBox.y + scrollBox.height - paginationBox.y) < 2 &&
        Math.abs(legendBox.y - paginationBox.y) < 2 &&
        Math.abs(legendBox.height - paginationBox.height) < 2 &&
        Math.abs(
          paginationBox.y +
            paginationBox.height -
            (page.viewportSize()?.height ?? 0) +
            12,
        ) < 3 &&
        legendBox.y >= mapBox.y + mapBox.height &&
        Math.abs(mapBox.y - headerBox.y) < 2 &&
        Math.abs(
          controlsBox.y +
            controlsBox.height / 2 -
            searchBox.y -
            searchBox.height / 2,
        ) < 2
      );
    })
    .toBe(true);
  const vendors = page.getByRole("region", { name: "Accepted vendor list" });
  await expect(
    vendors.getByText("Sample Vendor 2", { exact: true }),
  ).toBeVisible();
  await expect(
    vendors.getByText("Sample Vendor 3", { exact: true }),
  ).toHaveCount(0);
  await expect(vendors.getByText("12, f3")).toBeVisible();
  await vendors
    .getByRole("button", { name: "Sort by vendor", exact: true })
    .click();
  await expect(
    vendors.getByRole("columnheader", { name: "Sort by vendor", exact: true }),
  ).toHaveAttribute("aria-sort", "descending");
  await vendors.getByRole("button", { name: "Columns" }).click();
  await expect(page.getByLabel("Table settings")).toBeVisible();
  await page.keyboard.press("Escape");
  await vendors
    .getByRole("textbox", { name: "Search accepted vendors" })
    .fill("nothing matches");
  await expect(
    vendors.getByText("No accepted vendors match your search."),
  ).toBeVisible();
  await vendors
    .getByRole("textbox", { name: "Search accepted vendors" })
    .fill("Sample Vendor 2");
  await expect(
    vendors.getByText("Sample Vendor 2", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Spot 1, unknown" }).click();
  await expect(
    page.getByText("No inventory record is available for this spot in 2027."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Event year, 2027" }).click();
  await page.getByRole("menuitemradio", { name: "2026" }).click();
  await expect(
    vendors.getByText("No accepted vendors for 2026."),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "2026 vendor statistics" })
      .getByText("$125.50"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Spot 1, assigned" }).click();
  await expect(page.getByText("Fixture Artisan")).toBeVisible();
  await expect(page.getByText("Recorded status")).toHaveCount(0);
  await expect(page.getByText("$100.00")).toHaveCount(0);
  await page.getByRole("button", { name: "Spot 2, free" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Spot 2, free" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Spot 2, free" }).locator("rect"),
  ).toHaveCSS("stroke", "rgb(37, 99, 235)");
  const map = page.getByRole("group", { name: "Select a vendor spot" });
  const initialWidth = await map.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect
    .poll(() =>
      map.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThan(initialWidth);
  const buttonWidth = await map.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  const viewport = page.getByLabel("Scrollable park map");
  await viewport.dispatchEvent("wheel", { deltaY: 100 });
  expect(
    await map.evaluate((element) => element.getBoundingClientRect().width),
  ).toBe(buttonWidth);
  await viewport.dispatchEvent("wheel", { deltaY: 100, shiftKey: true });
  await expect
    .poll(() =>
      map.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThan(buttonWidth);
  await viewport.dispatchEvent("wheel", { deltaY: -100, shiftKey: true });
  await expect
    .poll(() =>
      map.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeLessThan(buttonWidth * 1.05);
  await page.getByRole("button", { name: "Map controls" }).hover();
  await expect(page.getByText("Scroll down", { exact: true })).toBeVisible();
  const box = await viewport.boundingBox();
  if (!box) throw new Error("Map viewport is not visible");
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.8, {
    steps: 4,
  });
  await page.mouse.up();
  expect(
    await viewport.evaluate((element) => element.scrollLeft),
  ).toBeGreaterThan(0);
  expect(
    await page.evaluate(() =>
      window.fixture.calls
        .filter((call) => call.path === "/api/v1/mny/spots")
        .map((call) => call.search),
    ),
  ).toEqual(["?event_year=2027", "?event_year=2026"]);
});

test("accepted vendor rows open vendor details", async ({ page }) => {
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  await page.getByRole("link", { name: "Sample Vendor 2" }).click();
  await expect(page).toHaveURL(
    /\/mexica-new-year\/applications\/33333333-3333-4333-8333-000000000002/,
  );
  await expect(
    page.getByRole("heading", { name: "Vendor details" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(page).toHaveURL(/\/mexica-new-year\/assignments$/);
  await expect(
    page.getByRole("heading", { name: "Emma Prusch Park map" }),
  ).toBeVisible();
});

test("returning from a historical vendor keeps the selected map year", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?accepted-archive&path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  await page.getByRole("button", { name: "Event year, 2027" }).click();
  await page.getByRole("menuitemradio", { name: "2026" }).click();
  await page.getByRole("link", { name: "Archived Vendor" }).click();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(page).toHaveURL(/\/mexica-new-year\/assignments$/);
  await expect(
    page.getByRole("button", { name: "Event year, 2026" }),
  ).toBeVisible();
});

test("vendor details opened from applications return to applications", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/applications")}`,
  );
  await page.getByRole("link", { name: "Fixture Artisan" }).click();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(page).toHaveURL(/\/mexica-new-year\/applications$/);
  await expect(
    page.getByRole("region", { name: "Vendors", exact: true }),
  ).toBeVisible();
});

test("map help opens by click and keyboard", async ({ page }) => {
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  const help = page.getByRole("button", { name: "Map controls" });
  await help.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Scroll down", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Scroll down", { exact: true })).toBeHidden();
});

test("shift scroll keeps the map position under the pointer", async ({
  page,
}) => {
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  const viewport = page.getByLabel("Scrollable park map");
  const map = page.getByRole("group", { name: "Select a vendor spot" });
  await expect(viewport).toHaveCSS("user-select", "none");
  await page.getByRole("button", { name: "Zoom in" }).click();
  const box = await viewport.boundingBox();
  if (!box) throw new Error("Map viewport is not visible");
  const x = box.width / 2;
  const before = await viewport.evaluate((element) => element.scrollLeft);
  const oldWidth = await map.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  await viewport.dispatchEvent("wheel", {
    deltaY: 100,
    shiftKey: true,
    clientX: box.x + x,
    clientY: box.y + box.height / 2,
  });
  await expect
    .poll(() =>
      map.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThan(oldWidth);
  const newWidth = await map.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  const after = await viewport.evaluate((element) => element.scrollLeft);
  expect(
    Math.abs((before + x) / oldWidth - (after + x) / newWidth),
  ).toBeLessThan(0.005);
  await viewport.dispatchEvent("wheel", {
    deltaX: -100,
    deltaY: 0,
    shiftKey: true,
    clientX: box.x + x,
    clientY: box.y + box.height / 2,
  });
  await expect
    .poll(() =>
      map.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeLessThan(newWidth);
  const beforeWheel = await map.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  await page.mouse.move(box.x + x, box.y + box.height / 2);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 100);
  await page.keyboard.up("Shift");
  await expect
    .poll(() =>
      map.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThan(beforeWheel);
});

test("inventory failures can be retried", async ({ page }) => {
  await page.goto(
    `/tests/live-fixture.html?path=${encodeURIComponent("/mexica-new-year/assignments")}`,
  );
  await page.evaluate(() => {
    window.fixture.spotFailure = true;
  });
  await page.getByRole("button", { name: "Event year, 2027" }).click();
  await page.getByRole("menuitemradio", { name: "2026" }).click();
  await expect(page.getByRole("alert")).toContainText("Unable to load the map");
  await page.evaluate(() => {
    window.fixture.spotFailure = false;
  });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("button", { name: "Spot 1, assigned" }),
  ).toBeVisible();
});
