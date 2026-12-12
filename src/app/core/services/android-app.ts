import { EnvironmentProviders, provideAppInitializer } from '@angular/core';

/** The parts of the Capacitor bridge the Android app injects into the page (mobile/ in this repo). */
interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  Plugins?: {
    App?: {
      addListener: (event: 'backButton', cb: (e: { canGoBack: boolean }) => void) => unknown;
      exitApp: () => void;
    };
  };
}

/**
 * Inside the Android app, the phone's back button goes back a page, and closes the app only from the first page. In a
 * browser there is no bridge and nothing happens. The bridge is read from the page, not imported, so the web bundle
 * does not depend on Capacitor.
 */
export function wireAndroidBack(win: Window & { Capacitor?: CapacitorBridge }): boolean {
  const cap = win.Capacitor;
  const app = cap?.Plugins?.App;
  if (!cap?.isNativePlatform?.() || !app) return false;
  app.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) win.history.back();
    else app.exitApp();
  });
  return true;
}

export function provideAndroidApp(): EnvironmentProviders {
  return provideAppInitializer(() => { wireAndroidBack(window); });
}
