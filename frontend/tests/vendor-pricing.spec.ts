import { expect, test } from "@playwright/test";

test("vendor prices follow the 2027 payment deadlines", async ({ page }) => {
  await page.goto("/tests/live-fixture.html?path=%2Fmexica-new-year%2Fvendors");
  const prices = await page.evaluate(async () => {
    const { vendorBoothPrice } =
      await import("/src/modules/vendors/utils/vendorPricing.ts");
    return [
      vendorBoothPrice("ARTS_CRAFTS", "10 x 15", 2027, "2026-12-31"),
      vendorBoothPrice("ARTS_CRAFTS", "10 x 15", 2027, "2027-01-01"),
      vendorBoothPrice("ARTS_CRAFTS", "10 x 15", 2027, "2027-01-29"),
      vendorBoothPrice("FOOD", "10 x 20", 2027, "2027-01-01"),
      vendorBoothPrice("NON_PROFIT", null, 2027, "2026-12-31"),
      vendorBoothPrice("GOVT", null, 2027, "2027-01-01"),
      vendorBoothPrice("ARTS_CRAFTS", null, 2027, "2027-01-01"),
      vendorBoothPrice("FOOD", null, 2026, "2027-01-01"),
    ];
  });
  expect(prices).toEqual([
    75000,
    85500,
    90000,
    125000,
    25000,
    60000,
    null,
    null,
  ]);
});

test("all published booth sizes and rate boundaries are covered", async ({
  page,
}) => {
  await page.goto("/tests/live-fixture.html?path=%2Fmexica-new-year%2Fvendors");
  const prices = await page.evaluate(async () => {
    const { vendorBoothPrice } =
      await import("/src/modules/vendors/utils/vendorPricing.ts");
    const dates = ["2026-12-31", "2027-01-01", "2027-01-28", "2027-01-29"];
    return ["10 x 10", "10 x 15", "10 x 20"]
      .map((space) =>
        dates.map((date) => vendorBoothPrice("ARTS_CRAFTS", space, 2027, date)),
      )
      .concat(
        [dates.map((date) => vendorBoothPrice("FOOD", "10 x 20", 2027, date))],
        [dates.map((date) => vendorBoothPrice("NON_PROFIT", null, 2027, date))],
        [dates.map((date) => vendorBoothPrice("GOVT", null, 2027, date))],
      );
  });
  expect(prices).toEqual([
    [50000, 55000, 55000, 60000],
    [75000, 85500, 85500, 90000],
    [95000, 105000, 105000, 120000],
    [110000, 125000, 125000, 125000],
    [25000, 30000, 30000, 30000],
    [50000, 60000, 60000, 60000],
  ]);
});
