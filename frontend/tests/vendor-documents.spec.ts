import { mockDocumentLibrary } from "./documentFixture";
import { expect, test } from "@playwright/test";

const editor =
  "/tests/live-fixture.html?path=/mexica-new-year/outreach/templates/approval";
const library = "/api/v1/mny/vendor-documents";
const guide = {
  name: "Vendor guide.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.7\nexample\n%%EOF"),
};
const file = {
  name: guide.name,
  content_type: guide.mimeType,
  content_base64: guide.buffer.toString("base64"),
};
const summary = {
  name: guide.name,
  id: "guide.pdf",
  size: guide.buffer.length,
  created_at: "2026-12-24T00:00:00Z",
};

test("upload once, reuse a PDF across templates and remove it without changing saved copies", async ({
  page,
}) => {
  let stored = false;
  let uploads = 0;
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], total: 0, offset: 0, limit: 100 } }),
  );
  await page.route("**/api/v1/mny/vendor-documents**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST") {
      expect(request.postDataJSON()).toEqual(file);
      stored = true;
      uploads++;
      return route.fulfill({ status: 201, json: summary });
    }
    if (path === library)
      return route.fulfill({
        json: { items: stored ? [summary] : [], next_offset: null },
      });
    expect(path).toBe(library + "/guide.pdf");
    if (request.method() === "DELETE") {
      stored = false;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: file });
  });
  await page.goto(editor);
  const open = page.getByRole("button", { name: "Add attachments" });
  const modal = page.getByRole("dialog", { name: "Select files" });
  const select = modal.getByRole("checkbox", {
    name: "Select Vendor guide.pdf",
  });
  const done = modal.getByRole("button", { name: "Done" });
  const cards = page.getByRole("group", { name: "Selected attachments" });
  await open.click();
  await expect(modal).toContainText("No saved documents yet.");
  const upload = modal.locator("input[type=file]");
  await upload.setInputFiles({
    name: "bad.exe",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("bad"),
  });
  await expect(modal.getByRole("alert")).toContainText("Choose a PDF");
  await upload.setInputFiles(guide);
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(cards).toHaveCount(0);
  expect(uploads).toBe(0);
  await open.click();
  await upload.setInputFiles(guide);
  await done.click();
  await expect(cards.getByText(guide.name)).toBeVisible();
  await expect(modal).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Next template" }).click();
  await expect(page.getByLabel("Template name")).toHaveValue(
    "Application denial",
  );
  await open.click();
  await modal.getByLabel("Search files").fill("absent");
  await expect(modal).toContainText("No matching files.");
  await modal.getByLabel("Search files").fill("GUIDE");
  await select.check();
  await expect(
    modal.getByRole("group", { name: "Selected files" }),
  ).toContainText(guide.name);
  await done.click();
  await expect(
    page.getByRole("button", { name: "Remove Vendor guide.pdf" }),
  ).toBeVisible();
  await open.click();
  await expect(select).toBeChecked();
  await upload.setInputFiles(guide);
  await done.click();
  await expect(modal.getByRole("alert")).toContainText("already attached");
  page.once("dialog", (dialog) => dialog.accept());
  await modal.getByRole("button", { name: "Delete Vendor guide.pdf" }).click();
  await expect(modal).toContainText("No saved documents yet.");
  await modal.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Previous template" }).click();
  await expect(
    page.getByRole("button", { name: "Remove Vendor guide.pdf" }),
  ).toBeVisible();
  expect(uploads).toBe(1);
  expect(stored).toBe(false);
});

test("unavailable storage preserves the staged upload until it can be saved", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], total: 0, offset: 0, limit: 100 } }),
  );
  let available = false;
  await page.route("**/api/v1/mny/vendor-documents**", (route) => {
    if (!available) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ status: 201, json: summary });
  });
  await page.goto(editor);
  await page.getByRole("button", { name: "Add attachments" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "document library is unavailable",
  );
  await page.getByLabel("Attachments", { exact: true }).setInputFiles(guide);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(/Could not confirm the upload/)).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Selected files" }),
  ).toContainText(guide.name);
  await expect(
    page.getByRole("group", { name: "Selected attachments" }),
  ).toHaveCount(0);
  available = true;
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog", { name: "Select files" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Remove Vendor guide.pdf" }),
  ).toBeVisible();
});

test("attach a shared document to an individual vendor message without uploading again", async ({
  page,
}) => {
  await page.route("**/mny/vendors/*/events?*", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 50, offset: 0 } }),
  );
  await page.route("**/api/v1/mny/vendor-documents**", (route) => {
    expect(route.request().method()).toBe("GET");
    return route.fulfill({
      json:
        new URL(route.request().url()).pathname === library
          ? { items: [summary], next_offset: null }
          : file,
    });
  });
  await page.goto(
    "/tests/live-fixture.html?accepted-archive&template-file&path=/mexica-new-year/applications%3Fevent_year%3D2026",
  );
  await page.getByRole("link", { name: "Archived Vendor" }).click();
  await page.getByRole("button", { name: "Email vendor" }).click();
  await expect(
    page.getByRole("heading", { name: "Email preview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit email", exact: true }).click();
  await page.getByRole("button", { name: "Add attachments" }).click();
  const tray = page.getByRole("group", { name: "Selected files" });
  await expect(tray.getByText("From template")).toBeVisible();
  await expect(tray.getByText("Instructions.pdf")).toBeVisible();
  await page.getByRole("checkbox", { name: "Select Vendor guide.pdf" }).check();
  await page.getByRole("button", { name: "Done" }).click();
  const composer = page.getByRole("dialog", { name: "Email vendor" });
  await expect(composer.getByText(guide.name, { exact: true })).toBeVisible();
  await expect(composer.getByText("Instructions.pdf")).toBeVisible();
  await expect(
    composer.locator(".outreach-body-card + .template-attachments"),
  ).toContainText(guide.name);
  await expect(
    composer.getByRole("button", { name: "Remove Instructions.pdf" }),
  ).toHaveCount(0);
  await composer.getByRole("button", { name: "Send email" }).click();
  await expect(composer).toHaveCount(0);
  const sent = await page.evaluate(() =>
    window.fixture.calls.filter((call) => call.path.endsWith("/email")),
  );
  expect(JSON.parse(sent[0].body).attachments).toEqual([file]);
});

test("mix saved files and a device upload, filter and cancel changes", async ({
  page,
}) => {
  const map = {
    ...summary,
    name: "Map.pdf",
    id: "map.pdf",
    size: 42,
    created_at: "2026-12-23T12:00:00Z",
  };
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], total: 0, offset: 0, limit: 100 } }),
  );
  await page.route("**/api/v1/mny/vendor-documents**", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      expect(request.postDataJSON()).toEqual({
        name: "Notes.txt",
        content_type: "text/plain",
        content_base64: Buffer.from("notes").toString("base64"),
      });
      return route.fulfill({
        status: 201,
        json: { ...summary, name: "Notes.txt", id: "notes.txt", size: 5 },
      });
    }
    expect(request.method()).toBe("GET");
    const url = new URL(request.url());
    if (url.pathname === library)
      return route.fulfill({
        json:
          url.searchParams.get("offset") === "0"
            ? { items: [summary], next_offset: 1 }
            : { items: [map], next_offset: null },
      });
    return route.fulfill({
      json: url.pathname.endsWith("map.pdf")
        ? {
            ...file,
            name: map.name,
            content_base64: Buffer.from("%PDF-1.7\nmap\n%%EOF").toString(
              "base64",
            ),
          }
        : file,
    });
  });
  await page.goto(editor);
  const open = page.getByRole("button", { name: "Add attachments" });
  const modal = page.getByRole("dialog", { name: "Select files" });
  const table = modal.getByRole("table", { name: "Document library" });
  const tray = modal.getByRole("group", { name: "Selected files" });
  const cards = page.getByRole("group", { name: "Selected attachments" });
  await open.click();
  await expect(table.getByRole("row").nth(1)).toContainText(guide.name);
  await table.getByRole("button", { name: "Name" }).click();
  await expect(table.getByRole("row").nth(1)).toContainText(map.name);
  await expect(table.getByRole("row").nth(1)).toContainText("42 B");
  await expect(table.locator("time").first()).toHaveAttribute(
    "datetime",
    map.created_at,
  );
  const all = table.getByRole("checkbox", {
    name: "Select all matching files",
  });
  await all.check();
  await expect(tray.getByText(map.name)).toBeVisible();
  await expect(tray.getByText(guide.name)).toBeVisible();
  await all.uncheck();
  await expect(tray).toHaveCount(0);
  await table.getByText(map.name).click();
  await modal.getByLabel("Search files").fill("guide");
  await expect(table.getByText(map.name)).toHaveCount(0);
  await table
    .getByRole("checkbox", { name: "Select Vendor guide.pdf" })
    .check();
  const input = modal.getByLabel("Attachments", { exact: true });
  await input.setInputFiles({
    name: "large.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.alloc(2500000),
  });
  await expect(modal.getByRole("alert")).toContainText("2.5 MB");
  await input.setInputFiles({
    name: "Notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("notes"),
  });
  for (const name of [map.name, guide.name, "Notes.txt"])
    await expect(tray.getByText(name)).toBeVisible();
  await modal.getByRole("button", { name: "Done" }).click();
  for (const name of [map.name, guide.name, "Notes.txt"])
    await expect(cards.getByText(name)).toBeVisible();
  await open.click();
  await tray.getByRole("button", { name: "Remove Map.pdf" }).click();
  await expect(
    table.getByRole("checkbox", { name: "Select Map.pdf" }),
  ).not.toBeChecked();
  await expect(tray.getByText(map.name)).toHaveCount(0);
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(cards.getByText(map.name)).toBeVisible();
});

test("retry a partial upload without sharing the first PDF twice", async ({
  page,
}) => {
  const uploads: string[] = [];
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], total: 0, offset: 0, limit: 100 } }),
  );
  await page.route("**/api/v1/mny/vendor-documents**", (route) => {
    const request = route.request();
    if (request.method() === "GET")
      return route.fulfill({ json: { items: [], next_offset: null } });
    const { name } = request.postDataJSON();
    uploads.push(name);
    if (uploads.length === 2) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ status: 201, json: { ...summary, id: name, name } });
  });
  await page.goto(editor);
  await page.getByRole("button", { name: "Add attachments" }).click();
  const modal = page.getByRole("dialog", { name: "Select files" });
  const done = modal.getByRole("button", { name: "Done" });
  await modal.getByLabel("Attachments", { exact: true }).setInputFiles([
    guide,
    {
      ...guide,
      name: "Map.pdf",
      buffer: Buffer.from("%PDF-1.7\nmap\n%%EOF"),
    },
  ]);
  await done.click();
  await expect(modal.getByRole("alert")).toContainText("Check the library");
  await expect(
    modal.getByRole("checkbox", { name: "Select Vendor guide.pdf" }),
  ).toBeChecked();
  await done.click();
  const cards = page.getByRole("group", { name: "Selected attachments" });
  await expect(cards.getByText("Map.pdf")).toBeVisible();
  await expect(cards.getByText(guide.name)).toBeVisible();
  expect(uploads).toEqual([guide.name, "Map.pdf", "Map.pdf"]);
});

test("Done stores new image and text files for reuse without sending or saving a template", async ({
  page,
}) => {
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], total: 0, offset: 0, limit: 100 } }),
  );
  const files = await mockDocumentLibrary(page);
  await page.goto(editor);
  const open = page.getByRole("button", { name: "Add attachments" });
  const modal = page.getByRole("dialog", { name: "Select files" });
  const cards = page.getByRole("group", { name: "Selected attachments" });
  await open.click();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvWnwAAAABJRU5ErkJggg==",
    "base64",
  );
  await modal.getByLabel("Attachments", { exact: true }).setInputFiles([
    { name: "Map.png", mimeType: "image/png", buffer: png },
    { name: "Notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") },
  ]);
  await expect(modal.getByText("Save to library")).toHaveCount(0);
  expect(files.size).toBe(0);
  await modal.getByRole("button", { name: "Done" }).click();
  await expect(cards.getByText("Map.png")).toBeVisible();
  expect(files.size).toBe(2);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(cards).toHaveCount(0);
  await open.click();
  await modal.getByRole("checkbox", { name: "Select Map.png" }).check();
  await modal.getByRole("checkbox", { name: "Select Notes.txt" }).check();
  await modal.getByRole("button", { name: "Done" }).click();
  await expect(cards.locator("img")).toHaveAttribute(
    "src",
    "data:image/png;base64," + png.toString("base64"),
  );
  await expect(cards.getByText("Notes.txt")).toBeVisible();
  expect(files.size).toBe(2);
});
