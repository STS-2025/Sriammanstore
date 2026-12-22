# Change and rollback notes

Updated: 2026-12-22

This note tracks the router warning cleanup and PWA foundation currently in the working tree. Review the diff before rolling anything back so unrelated local edits in the same files are preserved.

## TanStack Router export warning cleanup

The named page component exports were changed to module-local functions so route files expose only the route definition to TanStack Router's code splitter. Tests now get the component from the route definition (`Route.options.component`, with a fallback to `Route.component` for the existing test mocks).

Route files changed:

- `src/routes/addresses.tsx` - `AddressesPage`
- `src/routes/cart.tsx` - `CartPage`
- `src/routes/checkout.tsx` - `CheckoutPage`
- `src/routes/help.tsx` - `HelpPage`
- `src/routes/login.tsx` - `LoginPage` (`extractOtpDigits` remains exported)
- `src/routes/notifications.tsx` - `NotificationsPage`
- `src/routes/orders.tsx` - `OrdersPage`
- `src/routes/policies.tsx` - `PoliciesPage`
- `src/routes/product.tsx` - `ProductDetailsPage`
- `src/routes/profile.tsx` - `ProfilePage`
- `src/routes/refer.tsx` - `ReferPage`
- `src/routes/reset-password.tsx` - `ResetPasswordPage`
- `src/routes/rewards.tsx` - `RewardsPage`
- `src/routes/settings.tsx` - `AccountSettingsPage`
- `src/routes/sign-up.tsx` - `SignUpPage`
- `src/routes/vip.tsx` - `VipPage`
- `src/routes/wishlist.tsx` - `WishlistPage`

Tests updated to read route components:

- `src/test/actionCompletionAnimations.test.tsx`
- `src/test/addressAutocomplete.test.tsx`
- `src/test/addressPopupAutofill.test.tsx`
- `src/test/backgroundPreloadActivity.test.tsx`
- `src/test/cartAddressExpress.test.tsx`
- `src/test/cartPinnedLandmark.test.tsx`
- `src/test/cartRecipientPhoneOtp.test.tsx`
- `src/test/checkoutAddressOpening.test.tsx`
- `src/test/checkoutStepsRefactor.test.tsx`
- `src/test/checkoutVaultAndCelebration.test.tsx`
- `src/test/customerDefaultsSafety.test.tsx`
- `src/test/deliveryPhoneOrderOnlyOtp.test.tsx`
- `src/test/liveProductionSessionRefresh.test.tsx`
- `src/test/liveStockCacheRevalidation.test.tsx`
- `src/test/loginOtpPaste.test.tsx`
- `src/test/mobileNumberFields.test.tsx`
- `src/test/orderDetailsLiveUpdates.test.tsx`
- `src/test/orderRatingFlow.test.tsx`
- `src/test/pageLoadingScreens.test.tsx`
- `src/test/productPageMobile.test.tsx`
- `src/test/productionCartIntegration.test.tsx`
- `src/test/productionLoginUi.test.tsx`
- `src/test/productionNotificationsIntegration.test.tsx`
- `src/test/productionOrdersPageIntegration.test.tsx`
- `src/test/productionReferralsIntegration.test.tsx`
- `src/test/rewardsPageLoadingLifecycle.test.tsx`
- `src/test/skuVariantGrouping.test.tsx`
- `src/test/smartLoading.test.tsx`
- `src/test/wishlistImageLottieOverlay.test.tsx`

To roll back this part, restore the component exports in the route files and restore the corresponding test imports from the diff. This will bring back the original router bundle warnings.

## PWA foundation

- `src/routes/__root.tsx` links the manifest, sets the browser theme color, and registers `/sw.js` in production.
- `public/manifest.webmanifest` defines the Sriman Smart Store app name, start URL, display mode, and icon set.
- `public/icons/icon-192.png`, `public/icons/icon-512.png`, and `public/icons/icon-maskable-512.png` were generated from `src/assests/logo.png` on white backgrounds.
- `public/sw.js` caches only same-origin GET requests under `/assets/` and `/icons/`. Navigations and API/data requests are not intercepted or cached.
- `netlify.toml` sets manifest and service-worker content types and disables stale caching for those two files.

To roll back the PWA foundation, remove the PWA metadata and registration additions from `src/routes/__root.tsx`, remove the two header blocks from `netlify.toml`, and delete `public/manifest.webmanifest`, `public/sw.js`, and the three generated files in `public/icons/`.

## Verification and remaining work

- `npm run build` passed after the router and PWA changes. The TanStack Router export warnings no longer appeared.
- `node --check public/sw.js` passed, and `public/manifest.webmanifest` parsed as JSON.
- The build still reports a separate large JavaScript chunk warning.
- These changes have not been deployed or checked on the live Netlify domain. Android package setup and Digital Asset Links are not configured; they require the final site origin, package ID, and signing certificate fingerprint.
- The test suite was not run.
