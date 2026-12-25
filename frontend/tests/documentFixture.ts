import type { Page } from "@playwright/test";

export async function mockDocumentLibrary(page: Page) {
  const files = new Map<
    string,
    { name: string; content_type: string; content_base64: string }
  >();
  await page.route("**/api/v1/mny/vendor-documents**", (route) => {
    const request = route.request();
    const summary = (id: string) => {
      const file = files.get(id)!;
      return {
        id,
        name: file.name,
        size: Buffer.from(file.content_base64, "base64").length,
        created_at: "2026-12-24T12:00:00Z",
      };
    };
    if (request.method() === "POST") {
      const id = String(files.size + 1);
      files.set(id, request.postDataJSON());
      return route.fulfill({ status: 201, json: summary(id) });
    }
    const key = new URL(request.url()).pathname.split("/").at(-1)!;
    if (key === "vendor-documents")
      return route.fulfill({
        json: { items: [...files.keys()].map(summary), next_offset: null },
      });
    return files.has(key)
      ? route.fulfill({ json: files.get(key) })
      : route.fulfill({ status: 404 });
  });
  return files;
}
