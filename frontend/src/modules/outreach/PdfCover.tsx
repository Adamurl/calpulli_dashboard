import { File } from "lucide-react";
import { useEffect, useRef } from "react";

export function PdfCover({ data }: { data?: string }) {
  const page = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const host = page.current;
    if (!data || !host) return;
    const controller = new AbortController();
    import("./pdfThumbnail")
      .then(({ firstPage }) => firstPage(data, controller.signal))
      .then((canvas) => {
        if (!controller.signal.aborted) host.replaceChildren(canvas);
      })
      .catch(() => {
        // The file badge also covers encrypted and unreadable documents.
      });
    return () => {
      controller.abort();
      host.replaceChildren();
    };
  }, [data]);
  return (
    <div className="pdf-cover" aria-hidden="true">
      <span ref={page} />
      <File strokeWidth={2.5} />
    </div>
  );
}
