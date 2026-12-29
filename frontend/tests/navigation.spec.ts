import { test, expect } from "@playwright/test";

test("sidebar panel button stays visible and toggles both directions", async ({
  page,
}) => {
  await page.goto("/tests/live-fixture.html?path=/presentations");
  const collapse = page.getByRole("button", {
    name: "Collapse sidebar",
    exact: true,
  });
  await expect(collapse).toBeVisible();
  await expect(collapse).toHaveCSS("visibility", "visible");
  await collapse.click();
  await expect(page.locator(".app-shell")).toHaveClass(/sidebar-hidden/);
  const expand = page.getByRole("button", {
    name: "Expand sidebar",
    exact: true,
  });
  await expand.hover();
  await expect(expand.locator("svg")).toHaveCSS("opacity", "1");
  await expect(expand.locator("img")).toHaveCSS("opacity", "0");
  await expand.click();
  await expect(collapse).toBeVisible();
  await expect(page.locator(".app-shell")).not.toHaveClass(/sidebar-hidden/);
});

test("parent sections stay highlighted while a subsection is current", async ({
  page,
}) => {
  await page.goto("/tests/live-fixture.html?path=/presentations");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const presentations = nav.getByRole("button", {
    name: "Presentations",
    exact: true,
  });
  const mny = nav.getByRole("button", { name: "Mexica New Year", exact: true });

  for (const child of ["Drafts", "Clients", "Templates"]) {
    const button = nav.getByRole("button", { name: child, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-current", "page");
    await expect(presentations).toHaveClass(/\bactive\b/);
    await expect(presentations).not.toHaveAttribute("aria-current");
  }

  await mny.click();
  for (const child of [
    "Vendor Applications",
    "Spot Assignments",
    "Vendor Outreach",
    "Emails",
  ]) {
    const button = nav.getByRole("button", { name: child, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-current", "page");
    await expect(mny).toHaveClass(/\bactive\b/);
    await expect(presentations).not.toHaveClass(/\bactive\b/);
  }

  await nav.getByRole("button", { name: "Home", exact: true }).click();
  await expect(mny).not.toHaveClass(/\bactive\b/);
  await expect(presentations).not.toHaveClass(/\bactive\b/);
});

test("presentation module hierarchy, aliases and responsive navigation", async ({
  page,
}) => {
  await page.goto("/tests/nav-check.html");
  await page.getByRole("button", { name: "Run navigation checks" }).click();
  await expect(page.locator("#results h2")).toHaveText(
    "26 navigation checks passed",
    { timeout: 60000 },
  );
  await expect(page.locator("#results .fail")).toHaveCount(0);
});

test("all collapsed module menus show their parent and child destinations", async ({
  page,
}) => {
  await page.goto("/tests/live-fixture.html?path=/presentations");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  for (const [parent, links] of [
    ["Presentations", ["Presentations", "Drafts", "Clients", "Templates"]],
    [
      "Mexica New Year",
      [
        "Mexica New Year",
        "Applications",
        "Spot Assignments",
        "Vendor Outreach",
        "Emails",
      ],
    ],
  ] as const) {
    const trigger = page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: parent, exact: true });
    await trigger.hover();
    const menu = page.getByRole("menu", { name: parent + " pages" });
    await expect(menu.getByRole("menuitem")).toHaveText([...links]);
    await expect(trigger.locator("svg")).toHaveCSS("stroke-width", "2.4px");
    await menu.getByRole("menuitem", { name: links[1] }).click();
    await expect(menu).toBeHidden();
    await expect(trigger).toHaveClass(/active/);
  }
  await page.locator(".sidebar .account-button").hover();
  const account = page.getByRole("menu", { name: "Account", exact: true });
  await expect(account.getByRole("menuitem")).toHaveText([
    "Account & workspace",
    "Log out",
  ]);
  await account.getByRole("menuitem", { name: "Account & workspace" }).click();
  await expect(page).toHaveURL(/\/settings$/);
});
