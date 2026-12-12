import { EnvironmentProviders, provideAppInitializer } from '@angular/core';

/** The native side of the Android app (mobile/android: CourierNativePlugin). */
interface CourierNative {
  printHtml(o: { html: string; title?: string }): Promise<unknown>;
  printPage(o: { title?: string }): Promise<unknown>;
  saveFile(o: { data: string; filename: string; mimeType: string }): Promise<unknown>;
}

/** The parts of the Capacitor bridge the Android app injects into the page (mobile/ in this repo). */
interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  Plugins?: {
    App?: {
      addListener: (event: 'backButton', cb: (e: { canGoBack: boolean }) => void) => unknown;
      exitApp: () => void;
    };
    CourierNative?: CourierNative;
  };
}

type AppWindow = Window & typeof globalThis & { Capacitor?: CapacitorBridge };

function native(win: { Capacitor?: CapacitorBridge }): boolean {
  return !!win.Capacitor?.isNativePlatform?.();
}

/**
 * Inside the Android app, the phone's back button goes back a page, and closes the app only from the first page. In a
 * browser there is no bridge and nothing happens. The bridge is read from the page, not imported, so the web bundle
 * does not depend on Capacitor.
 */
export function wireAndroidBack(win: { Capacitor?: CapacitorBridge; history: History }): boolean {
  const app = win.Capacitor?.Plugins?.App;
  if (!native(win) || !app) return false;
  app.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) win.history.back();
    else app.exitApp();
  });
  return true;
}

/**
 * A stand-in for the print window the web app opens with `window.open('')` and fills with `document.write`. An Android
 * WebView has no second window, so what is written is collected and sent to Android's print dialog when the page is
 * closed (`document.close()`) or printed. A window closed before that (Save only) prints nothing. Setting
 * `location.href` opens that address instead (a file link: the phone's browser or viewer).
 */
export class PrintWindowStub {
  closed = false;
  opener: unknown = null;
  private html = '';
  private sent = false;

  constructor(private readonly plugin: CourierNative, private readonly go: (url: string) => void) {}

  readonly document = {
    open: () => { this.html = ''; this.sent = false; return this.document; },
    write: (...parts: string[]) => { this.html += parts.join(''); },
    writeln: (...parts: string[]) => { this.html += parts.join('') + '\n'; },
    close: () => this.send()
  };

  readonly location = ((self: PrintWindowStub) => ({
    assign: (url: string) => self.navigate(url),
    replace: (url: string) => self.navigate(url),
    get href() { return 'about:blank'; },
    set href(url: string) { self.navigate(url); }
  }))(this);

  focus(): void { /* nothing to focus */ }
  print(): void { this.send(); }
  close(): void { this.closed = true; }

  private navigate(url: string): void {
    this.closed = true;
    this.go(url);
  }

  private send(): void {
    if (this.sent || this.closed || !this.html.trim()) return;
    this.sent = true;
    const title = /<title>([^<]*)<\/title>/i.exec(this.html)?.[1]?.trim() || undefined;
    void this.plugin.printHtml({ html: this.html, title });
  }
}

/** A blob as base64, for the native bridge. */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * Inside the Android app, the web app's downloads and printing go to Android:
 * - a download (`<a download href="blob:…">` clicked, the way every export here saves its file) is saved to Downloads;
 * - `window.open('')` print windows print through Android's print dialog (see {@link PrintWindowStub});
 * - `window.open(url)` opens the address (another site goes to the phone's browser);
 * - `window.print()` prints the page on screen.
 * Blobs are remembered at `URL.createObjectURL` so a link revoked straight after its click can still be saved.
 * Nothing changes in a browser.
 */
export function wireAndroidFiles(win: AppWindow): boolean {
  const plugin = win.Capacitor?.Plugins?.CourierNative;
  if (!native(win) || !plugin) return false;

  const blobs = new Map<string, Blob>();
  const create = win.URL.createObjectURL.bind(win.URL);
  const revoke = win.URL.revokeObjectURL.bind(win.URL);
  win.URL.createObjectURL = (obj: Blob | MediaSource) => {
    const url = create(obj);
    if (obj instanceof win.Blob) blobs.set(url, obj);
    return url;
  };
  win.URL.revokeObjectURL = (url: string) => {
    revoke(url);
    // Kept a little longer: the save reads it after the click returns.
    win.setTimeout(() => blobs.delete(url), 60_000);
  };

  const save = (a: HTMLAnchorElement): boolean => {
    const blob = a.href.startsWith('blob:') && a.hasAttribute('download') ? blobs.get(a.href) : undefined;
    if (!blob) return false;
    const filename = a.getAttribute('download') || 'download';
    blobToBase64(blob).then((data) => plugin.saveFile({ data, filename, mimeType: blob.type || 'application/octet-stream' }));
    return true;
  };
  const click = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (!save(this)) click.call(this);
  };
  // A download link on the page itself, tapped by the user.
  win.document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (a && save(a)) e.preventDefault();
  }, true);

  const go = (url: string) => { win.location.href = url; };
  win.open = ((url?: string | URL) => {
    const u = url == null ? '' : String(url);
    if (!u || u === 'about:blank') return new PrintWindowStub(plugin, go) as unknown as Window;
    go(u);
    return null;
  }) as typeof win.open;
  win.print = () => { void plugin.printPage({ title: win.document.title }); };
  return true;
}

export function provideAndroidApp(): EnvironmentProviders {
  return provideAppInitializer(() => {
    const win = window as AppWindow;
    wireAndroidBack(win);
    wireAndroidFiles(win);
  });
}
