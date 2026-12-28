# Android TWA setup notes

Updated: 2026-12-28

## Current status

- Canonical production URL: `https://sriammanstore.netlify.app/`.
- The live manifest, service worker, and app icons returned HTTP 200 during the PWABuilder setup.
- PWABuilder generated a TWA package containing an unsigned APK and AAB. The APK was signed locally and verified with Android SDK Build Tools 36.0.0.
- Selected Android package ID: `app.netlify.sriammanstore.twa`. Keep this ID for future updates.
- `public/.well-known/assetlinks.json` now associates the site with the selected package ID and the local APK signing certificate. It still needs to be deployed and checked at the production URL.
- The local signing key is outside the repository. Do not commit or share the key or its password.
- No Google Play app has been uploaded, so the Play App Signing SHA-256 fingerprint is not available. The fingerprint currently in `assetlinks.json` is for the local sideloading key.

## Selected package ID

The user retained PWABuilder's default ID, `app.netlify.sriammanstore.twa`. Changing it later creates a different Android app; keep it unchanged for updates.

## Next steps

1. Deploy the current site changes.
2. Confirm `https://sriammanstore.netlify.app/.well-known/assetlinks.json` returns HTTP 200 with the expected package ID and signing fingerprint.
3. Install and test the signed APK on an Android device. If the app still shows browser UI, check the deployed Digital Asset Links association.
4. Before publishing through Google Play, configure Play App Signing and add its SHA-256 fingerprint to `assetlinks.json` as well.

## Rollback

If the Android package ID or signing key changes, regenerate the APK and update the matching Digital Asset Links entry. Do not remove the local signing key while relying on it for future APK updates.
