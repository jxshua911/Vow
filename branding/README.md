# Approved VOW artwork

`vow-logo-approved.png` is the founder-supplied **VOW Logo.png**, received on
2026-12-06, copied byte for byte. Its SHA-256 is
`4819b80b2e7d4f4086b4cfac2e6abef9dda7200af173587a3e5b935e0dc863c0`.

The splash is the **full supplied image**, as explicitly clarified by the founder.
Launcher, adaptive, notification and existing app icon assets remain unchanged.
Their original hashes are recorded in `unchanged-icons.json` and regression-tested.
Do not replace the splash with a lone chevron, text or generated artwork.
Never stretch the wide logo to a square.

`public/vow-splash.png` is byte-identical to the supplied image. In-app splash
surfaces show it on white with aspect ratio preserved and no colour inversion.
`scripts/prepare-brand-assets.py` derives a trimmed full logo for headers and
scales the complete source image uniformly onto a padded native canvas. It
requires Pillow and is only needed when deliberately regenerating artwork.
`branding/manifest.json` records crop bounds and output hashes. Normal builds use
the checked-in assets, verify their hashes and generate the native XML wrappers
with `scripts/prepare-splash-resources.mjs`. No additional build dependency is needed.

Android controls the modern system splash dimensions. The full artwork fits
inside its circular safe area, with no fixed-size inner layer that can overflow.
See [Android splash specifications](https://developer.android.com/develop/ui/views/launch/splash-screen/).
Both native light and night modes show the same supplied black-on-white image.

## Regression provenance

- `0b90af9a` introduced `prepare-splash-resources.mjs`, reading the **wide**
  `public/vow-logo.svg` and writing a 256 x 76.46dp vector.
- `2220434c` explicitly selected a full wordmark for the Android system splash.
- `eb91494c` unified both native splash paths on that wordmark. Android's masked,
  square icon slot distorted/clipped it. The night variant was white while the
  night background remained white.
- Existing public square/circle icons and favicon contain older stroke wordmarks.
  They remain unchanged under the founder's explicit app-icon preservation request.
- Legacy supplied files are preserved under `branding/legacy`, outside Vite's
  public directory, so obsolete imagery is no longer shipped with the app.

The full app logo, splash and social preview now derive from the supplied PNG.
The original repository at `C:\Users\joshu\Vow` was not modified.
