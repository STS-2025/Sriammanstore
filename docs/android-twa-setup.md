# Android TWA setup notes

Updated: 2026-12-22

## Current status

- The web app has a manifest and service worker in the source tree, but the PWA changes have not been confirmed on a production URL yet.
- Canonical production URL provided by the user: `https://sriammanstore.netlify.app/`.
- The user confirmed that `https://sriammanstore.netlify.app/manifest.webmanifest` and `https://sriammanstore.netlify.app/sw.js` load in a browser.
- No Android wrapper project exists in this repository.
- Java 26 is available locally. Bubblewrap's current setup guidance calls for JDK 17 for Android command-line builds, so Java 26 should not be used as the Android build JDK. `bubblewrap`, `adb`, and `gradle` were not found on PATH during the setup check. Android SDK/build tools may still need installation and configuration.
- No Google Play app has been uploaded, so the Play App Signing SHA-256 fingerprint is not available.
- No `assetlinks.json` has been created. Do not deploy one until its package ID and certificate fingerprint are real.

## Package ID candidate

Suggested candidate: `com.sriammanstore.app`.

This follows the store domain referenced in the website source. A public search returned no indexed result for the exact ID, but that does not prove availability. Google Play Console is the authoritative place to check package ID availability when creating the app. Treat this as a candidate until Play Console accepts it, then keep the selected ID unchanged once the Android application is initialized.

## Next steps

1. Deploy the PWA changes to `https://sriammanstore.netlify.app/` and confirm that `/manifest.webmanifest`, `/sw.js`, and the icons return the expected files.
2. Check and reserve the package ID in Play Console before initializing the wrapper.
3. Install/configure Bubblewrap and Android SDK/build tools, then initialize from the live manifest URL.
4. Build and upload the first AAB to an internal testing track with Play App Signing enabled.
5. Copy the production app-signing SHA-256 fingerprint from Play Console into `/.well-known/assetlinks.json`, deploy it, and verify the association.

## Rollback

This note does not create Android project files or change signing configuration. If the PWA work is rolled back, update this note's status and do not continue TWA initialization from a stale or missing manifest.
