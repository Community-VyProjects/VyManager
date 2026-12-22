/** Save `text` as a file named `filename`. */
export function downloadText(filename: string, text: string, type = "text/plain"): void {
  downloadBlob(filename, new Blob([text], { type }));
}

/** `<prefix>-<UTC date and time>.<extension>`, with no character a file name cannot hold. */
export function stampedFilename(prefix: string, extension: string, at: Date = new Date()): string {
  return `${prefix}-${at.toISOString().slice(0, 19).replace(/:/g, "-")}.${extension}`;
}

/** Save `blob` as a file named `filename` through a temporary object URL. */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
