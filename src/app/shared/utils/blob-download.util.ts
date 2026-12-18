import { HttpErrorResponse } from '@angular/common/http';

/** Saves a downloaded file under the given name. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The server's message from a failed file download (the error body arrives as a Blob of JSON); else the fallback. */
export async function blobErrorMessage(e: unknown, fallback: string): Promise<string> {
  const body = e instanceof HttpErrorResponse ? e.error : null;
  if (body instanceof Blob) {
    try {
      const parsed = JSON.parse(await body.text()) as { message?: string };
      if (parsed?.message) return parsed.message;
    } catch { /* not JSON */ }
  }
  return fallback;
}
