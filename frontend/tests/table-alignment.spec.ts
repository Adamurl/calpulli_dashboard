import { expect, test } from "@playwright/test";

const paths = [
  "/presentations",
  "/presentations/clients",
  "/presentations/templates",
  "/mexica-new-year/applications",
  "/mexica-new-year/outreach",
];

for (const path of paths) {
  test(`table page padding aligns with header: ${path}`, async ({ page }) => {
    await page.goto(
      `/tests/live-fixture.html?path=${encodeURIComponent(path)}`,
    );
    const padding = await page.locator("main.workspace").evaluate((main) => {
      const topbar = main.querySelector(".topbar");
      const content = main.querySelector(".list-page:not([hidden])");
      if (!topbar || !content) return null;
      return [
        getComputedStyle(topbar).paddingLeft,
        getComputedStyle(content).paddingLeft,
      ];
    });
    expect(padding).toEqual(["22px", "22px"]);
  });
}
