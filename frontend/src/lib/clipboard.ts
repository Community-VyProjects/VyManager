/**
 * Copy text to the clipboard. Uses the async Clipboard API where the page
 * may (HTTPS or localhost), else a hidden textarea and `execCommand("copy")`.
 * Resolves false when neither copies; it never rejects.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the textarea copy.
  }
  if (typeof document === "undefined") return false;
  // Inside an open dialog the textarea must sit in the dialog: a modal focus
  // trap pulls focus back from anything outside it before the copy runs.
  const host = document.activeElement?.closest('[role="dialog"]') ?? document.body;
  // Focus returns here once the textarea is gone, so keyboard users stay put.
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-999999px";
  area.style.top = "-999999px";
  host.appendChild(area);
  try {
    area.focus();
    area.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    host.removeChild(area);
    previous?.focus();
  }
}
