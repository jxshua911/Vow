# Approved VOW artwork

The light and dark splash screens are the founder-supplied full-screen references
received on 2026-12-21. Their source WebP files are preserved byte-for-byte in
`assets/branding/` and copied to the public app assets without recompression.

- `vow-splash-light-approved.webp`: light background with the black VOW wordmark.
- `vow-splash-dark-approved.webp`: dark background with the white VOW wordmark.

The web/native splash and the in-app theme-switch transition use these same
full-screen images. They are displayed with `object-fit: contain` so the artwork
keeps its original proportions on different phone aspect ratios; the solid
background naturally fills any small unused edge area.

Android's Android 12+ system splash has a separate masked icon requirement. The
transparent light/dark wordmark assets in `drawable-nodpi` and
`drawable-night-nodpi` are derived directly from the supplied screenshots. The
full-screen WebP references are used by the subsequent Capacitor splash layer.
The system background colours match the corresponding reference images.

`branding/manifest.json` records the approved source and generated resource
hashes. `scripts/prepare-splash-resources.mjs` verifies them and generates the
native XML wrappers during the normal build. Launcher, adaptive, notification,
and existing app icon assets are not changed.
