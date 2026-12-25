import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

export async function firstPage(base64: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const task = getDocument({
    data: Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)),
    maxImageSize: 16_000_000,
    useWorkerFetch: false,
    useWasm: false,
    verbosity: 0,
  });
  function cancel() {
    void task.destroy().catch(() => {});
  }
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    signal.throwIfAborted();
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 320 / Math.max(width, height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return canvas;
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!signal.aborted) await task.destroy();
  }
}
