import { expect, test } from "@playwright/test";

test("2027 arts and crafts prices use frontage first and the payment date", async ({
  page,
}) => {
  await page.goto("/tests/live-fixture.html?path=%2Fmexica-new-year%2Fvendors");
  const prices = await page.evaluate(async () => {
    const { vendorBoothPrice } =
      await import("/src/modules/vendors/utils/vendorPricing.ts");
    const dates = [
      "2026-12-31",
      "2027-01-01",
      "2027-01-29",
      "2027-01-31",
      "2027-02-01",
    ];
    return [
      "10 x 10",
      "10 × 20",
      "15 x 10",
      "20 ft X 10 ft",
      "20′ × 20′",
      "30x10",
      "30 x 20",
    ].map((space) =>
      dates.map((date) => vendorBoothPrice("ARTS_CRAFTS", space, 2027, date)),
    );
  });
  expect(prices).toEqual([
    [50000, 55000, 55000, 55000, 60000],
    [70000, 75000, 75000, 75000, 80000],
    [75000, 85500, 85500, 85500, 90000],
    [95000, 105000, 105000, 105000, 120000],
    [135000, 145000, 145000, 145000, 160000],
    [140000, 155000, 155000, 155000, 170000],
    [200000, 215000, 215000, 215000, 230000],
  ]);
});

test("ambiguous or unlisted requests need review and other categories retain their rates", async ({
  page,
}) => {
  await page.goto("/tests/live-fixture.html?path=%2Fmexica-new-year%2Fvendors");
  const prices = await page.evaluate(async () => {
    const { vendorBoothPrice } =
      await import("/src/modules/vendors/utils/vendorPricing.ts");
    return [
      vendorBoothPrice("ARTS_CRAFTS", "10 x 15", 2027, "2026-12-31"),
      vendorBoothPrice("ARTS_CRAFTS", "10 x 30", 2027, "2027-01-01"),
      vendorBoothPrice("ARTS_CRAFTS", "10 x 20 or 20 x 10", 2027, "2027-01-29"),
      vendorBoothPrice("ARTS_CRAFTS", null, 2027, "2027-01-01"),
      vendorBoothPrice("FOOD", null, 2026, "2027-01-01"),
      ...["FOOD", "NON_PROFIT", "GOVT"].map((category) =>
        ["2026-12-31", "2027-01-01", "2027-02-01"].map((date) =>
          vendorBoothPrice(category, "10 x 20", 2027, date),
        ),
      ),
    ];
  });
  expect(prices).toEqual([
    null,
    null,
    null,
    null,
    null,
    [110000, 125000, 125000],
    [25000, 30000, 30000],
    [50000, 60000, 60000],
  ]);
});
