import { mockDocumentLibrary } from "./documentFixture";
import { expect, test, type Page } from "@playwright/test";

async function attachPdf(page: Page, name: string, buffer: Buffer) {
  await page.route("**/api/v1/mny/outreach/templates**", (route) =>
    route.fulfill({ json: { items: [], total: 0, offset: 0, limit: 100 } }),
  );
  await mockDocumentLibrary(page);
  await page.goto(
    "/tests/live-fixture.html?path=/mexica-new-year/outreach/templates/approval",
  );
  await page.getByRole("button", { name: "Add attachments" }).click();
  const modal = page.getByRole("dialog", { name: "Select files" });
  await modal.getByLabel("Attachments", { exact: true }).setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer,
  });
  await expect(modal.getByText(name, { exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Done" }).click();
  const cards = page.getByRole("group", { name: "Selected attachments" });
  await expect(cards.getByText(name, { exact: true })).toBeVisible();
  return cards;
}

test("preview the first PDF page and remove it from the top-right corner", async ({
  page,
  context,
}) => {
  const source = await context.newPage();
  await source.setContent(`
    <style>
      @page { size: 4in 5in; margin: 0 }
      body { margin: 0; print-color-adjust: exact }
      section { height: 4in; background: red }
      section + section { break-before: page; background: blue }
    </style>
    <section>Vendor guide</section>
    <section>Map</section>
  `);
  const pdf = await source.pdf({
    printBackground: true,
    preferCSSPageSize: true,
  });
  await source.close();
  const name = "Vendor guide.pdf";
  const cards = await attachPdf(page, name, pdf);
  const body = await page.locator(".outreach-body-card").boundingBox();
  const group = await cards.boundingBox();
  expect(group!.y).toBeGreaterThan(body!.y + body!.height);
  expect(group!.x).toBeCloseTo(body!.x);
  const preview = cards.locator("canvas");
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS("filter", /blur/);
  await expect(cards.locator(".pdf-cover svg")).toBeVisible();
  await expect(cards.locator(".pdf-cover")).toHaveText("");
  await expect
    .poll(() =>
      preview.evaluate((canvas: HTMLCanvasElement) => {
        const pixel = canvas
          .getContext("2d")!
          .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
        return (
          pixel[0] > 180 && pixel[1] < 80 && pixel[2] < 80 && pixel[3] === 255
        );
      }),
    )
    .toBe(true);

  const remove = cards.getByRole("button", { name: `Remove ${name}` });
  const actions = cards.locator('[data-slot="attachment-actions"]');
  await page.mouse.move(0, 0);
  await expect(actions).toHaveCSS("opacity", "0");
  await remove.focus();
  await expect(actions).toHaveCSS("opacity", "1");
  await remove.blur();
  await cards.locator(".pdf-cover").hover();
  await expect(actions).toHaveCSS("opacity", "1");
  const card = await cards.locator('[data-slot="attachment"]').boundingBox();
  const button = await remove.boundingBox();
  expect(button!.x + button!.width / 2).toBeGreaterThan(
    card!.x + card!.width * 0.65,
  );
  expect(button!.y + button!.height / 2).toBeLessThan(
    card!.y + card!.height / 3,
  );
  await remove.click();
  await expect(cards).toHaveCount(0);
});

test("a malformed PDF retains its badge, original bytes and remove action", async ({
  page,
}) => {
  const name = "Damaged guide.pdf";
  const pdf = Buffer.from("%PDF-1.7\nmissing objects\n%%EOF");
  const cards = await attachPdf(page, name, pdf);
  await expect(cards.locator(".pdf-cover svg")).toBeVisible();
  await expect(cards.locator(".pdf-cover")).toHaveText("");
  await expect(cards.locator("canvas")).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Unsaved changes" }),
  ).toHaveCount(0);
  const saved = await page.evaluate(() =>
    window.fixture.calls.find(
      (call) =>
        call.path.endsWith("/vendor-templates/approval") &&
        call.method === "PUT",
    ),
  );
  expect(JSON.parse(saved.body).attachments).toEqual([
    {
      name,
      content_type: "application/pdf",
      content_base64: pdf.toString("base64"),
    },
  ]);
  await cards.locator(".pdf-cover").hover();
  await cards.getByRole("button", { name: `Remove ${name}` }).click();
  await expect(cards).toHaveCount(0);
});
