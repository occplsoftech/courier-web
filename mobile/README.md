# OCCPL Courier: Android app

A Capacitor shell that opens the courier web app (`COURIER_URL` of the GitHub environment) in its WebView. Everyone
installs the same app; the web app shows each user the menus of their role. Web releases reach phones without a new APK.

- `make-config.mjs`: writes `capacitor.config.json` from `COURIER_URL`.
- `www/offline.html`: shown when the server cannot be reached.
- `android/`: the Android project. `CourierNativePlugin.java` prints (Android's print dialog) and saves downloads
  (Downloads folder) for the web app; the web side is `src/app/core/services/android-app.ts`.
- `icon/make-icons.py`: launcher icons and splash screens (see below).

## Getting an APK

GitHub → Actions → **Android app** → Run workflow (target `dev` or `production`), or push a change under `mobile/`.
The APK is attached to the run (bottom of the run page). Each run's version is `1.0.<run number>`, so a newer APK
installs over an older one signed with the same key.

## Release signing (once, before the app goes to everyone)

Until the four secrets below exist, builds are test builds (debug-signed, named `-test`): a phone may have to remove
the old app before installing a newer one. With them, every build is signed with OCCPL's key.

On a computer with Java installed (never share the passwords or the file in chat or email):

```bash
keytool -genkeypair -v -keystore occpl-courier-release.jks -alias occpl-courier -keyalg RSA -keysize 2048 -validity 10000
```

```bash
base64 -w0 occpl-courier-release.jks > occpl-courier-release.b64
```

Then in GitHub → courier-web → Settings → Secrets and variables → Actions → New repository secret, add:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the contents of `occpl-courier-release.b64` |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password chosen above |
| `ANDROID_KEY_ALIAS` | `occpl-courier` |
| `ANDROID_KEY_PASSWORD` | the key password chosen above (the same as the keystore's if keytool did not ask) |

Keep `occpl-courier-release.jks` and its passwords backed up somewhere safe and private: an app signed with a lost key
can never be updated; everyone would have to uninstall and install a new app. Do not commit it.

Phones with a test build installed remove it once before installing the first signed build.

## Icon

`python3 mobile/icon/make-icons.py` (needs Pillow) writes every launcher icon and splash screen. Without a logo it draws
an "OCCPL" lettermark on the brand gradient. To use OCCPL's logo, add it as `mobile/icon/logo.png` (square, at least
512 px) and run the script again.
