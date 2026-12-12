import { PrintWindowStub, blobToBase64, wireAndroidBack, wireAndroidFiles } from './android-app';

const plugin = () => ({ printHtml: vi.fn(() => Promise.resolve()), printPage: vi.fn(() => Promise.resolve()), saveFile: vi.fn(() => Promise.resolve()) });

describe('wireAndroidBack', () => {
  const page = (native: boolean | null) => {
    let handler: ((e: { canGoBack: boolean }) => void) | null = null;
    const app = { addListener: vi.fn((_: string, cb: (e: { canGoBack: boolean }) => void) => { handler = cb; }), exitApp: vi.fn() };
    const history = { back: vi.fn() };
    const win = { history, Capacitor: native == null ? undefined : { isNativePlatform: () => native, Plugins: { App: app } } } as never;
    return { win, app, history, press: (canGoBack: boolean) => handler!({ canGoBack }) };
  };

  it('does nothing in a browser', () => {
    expect(wireAndroidBack(page(null).win)).toBe(false);
    const web = page(false);
    expect(wireAndroidBack(web.win)).toBe(false);
    expect(web.app.addListener).not.toHaveBeenCalled();
  });

  it('goes back a page in the app, and closes it from the first page', () => {
    const p = page(true);
    expect(wireAndroidBack(p.win)).toBe(true);
    p.press(true);
    expect(p.history.back).toHaveBeenCalledTimes(1);
    expect(p.app.exitApp).not.toHaveBeenCalled();
    p.press(false);
    expect(p.app.exitApp).toHaveBeenCalledTimes(1);
  });
});

describe('PrintWindowStub', () => {
  it('prints what was written once the page is closed, with its title', () => {
    const p = plugin();
    const w = new PrintWindowStub(p, vi.fn());
    w.document.write('<!doctype html><title>Preparing print…</title><p>Preparing print…</p>');
    w.document.open();
    w.document.write('<html><head><title> Manifest MF-12 </title></head>', '<body>rows</body></html>');
    expect(p.printHtml).not.toHaveBeenCalled();
    w.document.close();
    w.print();
    expect(p.printHtml).toHaveBeenCalledTimes(1);
    expect(p.printHtml).toHaveBeenCalledWith({ html: '<html><head><title> Manifest MF-12 </title></head><body>rows</body></html>', title: 'Manifest MF-12' });
  });

  it('prints nothing when the window is closed first (Save only)', () => {
    const p = plugin();
    const w = new PrintWindowStub(p, vi.fn());
    w.document.write('<p>Preparing print…</p>');
    w.close();
    w.document.close();
    expect(w.closed).toBe(true);
    expect(p.printHtml).not.toHaveBeenCalled();
  });

  it('opens a file link set as its address', () => {
    const go = vi.fn();
    const w = new PrintWindowStub(plugin(), go);
    w.opener = null;
    w.location.href = 'https://files.example/invoice.pdf?sig=1';
    expect(go).toHaveBeenCalledWith('https://files.example/invoice.pdf?sig=1');
    expect(w.closed).toBe(true);
  });
});

describe('wireAndroidFiles', () => {
  const originals = {
    open: window.open, print: window.print, click: HTMLAnchorElement.prototype.click,
    create: URL.createObjectURL, revoke: URL.revokeObjectURL
  };
  afterEach(() => {
    window.open = originals.open;
    window.print = originals.print;
    HTMLAnchorElement.prototype.click = originals.click;
    URL.createObjectURL = originals.create;
    URL.revokeObjectURL = originals.revoke;
    delete (window as { Capacitor?: unknown }).Capacitor;
  });

  it('changes nothing in a browser', () => {
    expect(wireAndroidFiles(window as never)).toBe(false);
    expect(window.open).toBe(originals.open);
  });

  it('saves a download, prints print windows and the page, and opens links in the app', async () => {
    const p = plugin();
    let n = 0;
    URL.createObjectURL = () => `blob:http://localhost/${++n}`;
    URL.revokeObjectURL = () => undefined;
    (window as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true, Plugins: { CourierNative: p } };
    expect(wireAndroidFiles(window as never)).toBe(true);

    // An export, saved the way every page here does it: link, click, revoke at once.
    const url = URL.createObjectURL(new Blob(['a,b\n1,2'], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'partner-payments.csv';
    a.click();
    URL.revokeObjectURL(url);
    await vi.waitFor(() => expect(p.saveFile).toHaveBeenCalled());
    expect(p.saveFile).toHaveBeenCalledWith({ data: btoa('a,b\n1,2'), filename: 'partner-payments.csv', mimeType: 'text/csv' });

    const w = window.open('', '_blank', 'width=900')!;
    w.document.write('<title>DRS</title><p>x</p>');
    w.document.close();
    expect(p.printHtml).toHaveBeenCalledWith({ html: '<title>DRS</title><p>x</p>', title: 'DRS' });

    window.print();
    expect(p.printPage).toHaveBeenCalled();
  });

  it('reads a blob as base64', async () => {
    expect(await blobToBase64(new Blob(['hello']))).toBe(btoa('hello'));
  });
});
