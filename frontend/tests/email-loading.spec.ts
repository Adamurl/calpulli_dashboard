import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const root = "/mexica-new-year/outreach";
const first = "55555555-5555-4555-8555-555555555555";
const second = "66666666-6666-4666-8666-666666666666";
const actor = "11111111-1111-4111-8111-111111111111";
const entry = (path = root) =>
  `/tests/live-fixture.html?path=${encodeURIComponent(path)}`;
function gate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
function record(id = first) {
  return {
    id,
    name: id === first ? "First invitation" : "First invitation reminder",
    audience: "Eligible past vendors",
    subject: "Welcome",
    body_html: "<p>Hello Avery</p>",
    fields: [],
    revision: 1,
    created_by: actor,
    updated_by: actor,
    created_at: "2026-12-03T12:00:00Z",
    updated_at: "2026-12-03T12:00:00Z",
  };
}
async function mock(
  page: Page,
  options: {
    list?: Promise<void>;
    detail?: Promise<void>;
    listFails?: boolean;
    secondDetail?: Promise<void>;
  } = {},
) {
  let listFails = !!options.listFails;
  const calls = { lists: 0, details: 0, writes: 0 };
  await page.route("**/api/v1/mny/outreach**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(
      "/api/v1/mny/outreach",
      "",
    );
    if (path === "/jobs" && request.method() === "GET")
      return route.fulfill({ json: { items: [], total: 0 } });
    if (path === "/segments" && request.method() === "GET")
      return route.fulfill({ json: { segments: [], contacts: [] } });
    if (path === "/templates") {
      calls.lists++;
      await options.list;
      if (listFails) {
        await route.fulfill({ status: 503, json: {} });
      } else {
        await route.fulfill({
          json: {
            items: [record(), record(second)],
            total: 2,
            limit: 100,
            offset: 0,
          },
        });
      }
    } else if (path.startsWith("/templates/")) {
      calls.details++;
      await (path.endsWith(second) ? options.secondDetail : options.detail);
      await route.fulfill({
        json: record(path.endsWith(second) ? second : first),
      });
    } else {
      calls.writes++;
      await route.fulfill({ status: 404, json: {} });
    }
  });
  return {
    calls,
    listRecovers: () => {
      listFails = false;
    },
  };
}

test("template table keeps headers and tools while loading without a false empty state", async ({
  page,
}) => {
  const list = gate();
  await mock(page, { list: list.promise });
  await page.goto(entry());
  const region = page.getByRole("region", { name: "Message templates" });
  await expect(region).toHaveAttribute("aria-busy", "true");
  await expect(
    page.getByRole("searchbox", { name: "Search templates" }),
  ).toBeVisible();
  await expect(region.locator("tbody [data-slot=skeleton]")).toHaveCount(30);
  await expect(page.getByText("No matching templates.")).toHaveCount(0);
  list.release();
  await expect(region).toHaveAttribute("aria-busy", "false");
  await expect(
    page.getByRole("button", { name: "First invitation", exact: true }),
  ).toBeVisible();
});

test("deep-linked editor loads independently of a failed template list", async ({
  page,
}) => {
  const detail = gate();
  const api = await mock(page, { detail: detail.promise, listFails: true });
  await page.goto(entry(`${root}/templates/${first}`));
  await expect(page.getByLabel("Loading template editor")).toBeVisible();
  await expect(
    page.locator(".outreach-email-card [data-slot=skeleton]"),
  ).toHaveCount(6);
  detail.release();
  await expect(
    page.getByRole("textbox", { name: "Template name" }),
  ).toHaveValue("First invitation");
  await expect(page.getByText("Eligible recipients")).toHaveCount(0);
  await expect(page.getByText("Email preview")).toHaveCount(0);
  await expect(page.getByText("Template storage")).toHaveCount(0);
  expect(api.calls.details).toBe(1);
  expect(api.calls.writes).toBe(0);
});

test("next-template navigation does not display the previous editor during loading", async ({
  page,
}) => {
  const next = gate();
  await mock(page, { secondDetail: next.promise });
  await page.goto(entry(`${root}/templates/${first}`));
  await expect(
    page.getByRole("button", { name: "Next template" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Next template" }).click();
  await expect(page.getByLabel("Loading template editor")).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Template name" }),
  ).toHaveCount(0);
  next.release();
  await expect(
    page.getByRole("textbox", { name: "Template name" }),
  ).toHaveValue("First invitation reminder");
});

test("mobile loading skeletons fit the viewport and honor reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const detail = gate();
  await mock(page, { detail: detail.promise });
  await page.goto(entry(`${root}/templates/${first}`));
  await expect(page.getByLabel("Loading template editor")).toBeVisible();
  const skeleton = page
    .locator(".outreach-email-card [data-slot=skeleton]")
    .first();
  await expect(skeleton).toHaveCSS("animation-name", "none");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  detail.release();
});

test("failed template lists show a recoverable error without claiming the list is empty", async ({
  page,
}) => {
  const api = await mock(page, { listFails: true });
  await page.goto(entry());
  const region = page.getByRole("region", { name: "Message templates" });
  await expect(region.getByRole("alert")).toBeVisible();
  await expect(region).toHaveAttribute("aria-busy", "false");
  await expect(page.getByText("No matching templates.")).toHaveCount(0);
  api.listRecovers();
  await region.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("button", { name: "First invitation", exact: true }),
  ).toBeVisible();
  expect(api.calls.lists).toBe(2);
  expect(api.calls.details).toBe(0);
});
