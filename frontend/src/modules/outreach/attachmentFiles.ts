export type TemplateFile = {
  name: string;
  content_type: string;
  content_base64: string;
};

const fileTypes = new Map([
  ["pdf", "application/pdf"],
  ["doc", "application/msword"],
  [
    "docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  ["xls", "application/vnd.ms-excel"],
  ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ["ppt", "application/vnd.ms-powerpoint"],
  [
    "pptx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ],
  ["txt", "text/plain"],
  ["csv", "text/csv"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["heic", "image/heic"],
]);
export const accept = Array.from(fileTypes.keys(), (ext) => `.${ext}`).join(
  ",",
);

export function extension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function attachmentType(name: string) {
  return fileTypes.get(extension(name));
}

export function byteSize({ content_base64 }: TemplateFile) {
  const padding = content_base64.endsWith("==")
    ? 2
    : content_base64.endsWith("=")
      ? 1
      : 0;
  return (content_base64.length * 3) / 4 - padding;
}

export function fileSize(bytes: number) {
  return bytes < 1000
    ? `${bytes} B`
    : bytes < 1_000_000
      ? `${Math.round(bytes / 1000)} KB`
      : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function fileError(file: Pick<File, "name" | "size">) {
  if (!file.size) return "Choose a file that isn’t empty.";
  if (file.name.length > 180 || /[\x00-\x1f\x7f/\\]/.test(file.name))
    return "Choose a valid file name up to 180 characters.";
  if (!attachmentType(file.name))
    return "Choose a PDF, Office document, text file, CSV or supported image.";
}

export function readAttachment(
  file: File,
  progress: (percent: number) => void,
) {
  return new Promise<TemplateFile>((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (event) =>
      progress(Math.round((100 * event.loaded) / file.size));
    reader.onload = () =>
      resolve({
        name: file.name,
        content_type: attachmentType(file.name)!,
        content_base64: String(reader.result).split(",")[1],
      });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function thumbnail(file: TemplateFile) {
  const type = attachmentType(file.name);
  return type?.startsWith("image/") && type !== "image/heic"
    ? `data:${type};base64,${file.content_base64}`
    : undefined;
}
