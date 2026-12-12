import { wireAndroidBack } from './android-app';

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
