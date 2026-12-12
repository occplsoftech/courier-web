// Writes capacitor.config.json for the Android app: the app opens the courier web app at COURIER_URL in its WebView,
// so every web release reaches phones without a new APK. Run before `cap sync`; CI passes the dev (later production) URL.
import { writeFileSync } from 'node:fs';

const raw = process.env.COURIER_URL ?? '';
let url;
try { url = new URL(raw); } catch { url = null; }
if (!url || url.protocol !== 'https:') {
  console.error(`COURIER_URL must be the https address of the courier web app (got "${raw}").`);
  process.exit(1);
}

const config = {
  appId: 'com.occpl.courier',
  appName: 'OCCPL Courier',
  webDir: 'www',
  server: {
    url: url.origin,
    // Links to any other site open in the phone's browser, not inside the app.
    allowNavigation: [url.host],
    // Shown when the server cannot be reached (no signal, server down).
    errorPath: 'offline.html'
  },
  android: { allowMixedContent: false }
};
writeFileSync(new URL('./capacitor.config.json', import.meta.url), JSON.stringify(config, null, 2) + '\n');
console.log(`capacitor.config.json: ${config.appName} (${config.appId}) opens ${url.origin}`);
