# Vendored workbench plugin

This package is a minimal fork of `dsh-desktop-workbenches@0.1.0` shipped in
DSH Desktop 0.16.0 (`app.asar/node_modules/dsh-desktop-workbenches`), licensed
under MIT. GAIA patches it to:

- point the catalog at a configurable HTTPS URL (default GAIA catalog);
- support internal catalog entries and `https-release` packages;
- make the workbench creation/submission entry a configurable URL and disable
  the official GitHub PR submission flow by default;
- adapt profile paths and Plugin Manager calls to DSH `0.3.0-rc.4`.

Upstream files remain under their original MIT license; see `LICENSE`.
