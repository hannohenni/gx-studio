# GX Studio — STL to FlashForge GX

A static browser app that previews STL models, slices them with Cura Engine WebAssembly and wraps the resulting toolpaths in a FlashForge `.gx` container. The initial target profile is the FlashForge Creator Pro 2 using the right extruder (`T0`).

## Run

1. Install Node.js 20 or newer.
2. In this directory, run `npm install`.
3. Run `npm run dev` and open the local URL printed by Vite.
4. For a production build, run `npm run build`; publish the resulting `dist/` folder.

A GitHub Actions workflow in `.github/workflows/deploy.yml` publishes the `dist/` folder to GitHub Pages when pushed to `main`. In the repository settings, set Pages deployment source to **GitHub Actions**.

## Included features

- Binary and ASCII STL import, 3D preview, orbit/zoom/pan.
- Rotate the model around X/Y/Z, scale it, centre it on the plate and place it at Z=0.
- Creator Pro 2 build-volume checks (200 × 148 × 150 mm).
- Cura Engine WebAssembly slicing, including automatic supports.
- Editable layer height, walls, top/bottom layers, infill, temperatures, speeds, support placement/density/angle and bed adhesion.
- FlashForge GX container export with an 80 × 60 BMP thumbnail and raw G-code export.
- PWA-style shell caching for repeat/offline use after the first visit.

## Starting profile

The starting values mirror the provided FlashPrint example where identifiable: 0.12 mm layer height, 3 perimeter lines, 4 top/bottom solid layers, 15% honeycomb (hexagonal) infill as the closest Cura Engine equivalent to the sample “hexagon” setting, 50 mm/s base print speed, 70 mm/s travel speed, 210 °C nozzle, 40 °C bed, and raft adhesion. Automatic supports are enabled by default because the sample file contained support toolpaths.

## Safety and compatibility

This is an experimental independent slicer/export utility, not FlashPrint and not an official FlashForge product. The `.gx` wrapper uses the common FlashForge layout (58-byte header + 80 × 60 BMP + G-code) and a Creator Pro 2-oriented start/end sequence based on the supplied example. The exact interpretation of all reserved header bytes is not publicly documented; unknown fields are preserved in the same form as the sample. The Creator Pro 2 build envelope and hardware limits in this profile follow its user guide (0.4 mm nozzle, 1.75 mm filament, 10–100 mm/s and up to 240 °C nozzle temperature).

The first profile is a single-active-tool workflow for `T0`. It does not configure dual-material or IDEX printing. G-code compatibility should be validated in FlashPrint or a G-code viewer before a physical print. Check model orientation, build-volume fit, temperatures, homing, extrusion, support placement and first-layer behavior. Start with a supervised test print.

All model processing happens in the browser. The app does not upload STL or G-code files to a server. The first visit downloads the static application and its slicer dependencies; subsequent visits can use the service-worker cache.

## Dependencies and licenses

- `three` — MIT.
- `cura-wasm` — version 1.5.2, mixed MIT / LGPL-3.0-or-later / AGPL-3.0-or-later terms. It includes a Cura Engine WebAssembly build.
- `cura-wasm-definitions` — version 1.5.0, includes Cura printer definitions under LGPL-3.0-or-later.
- Cura Engine upstream — AGPL-3.0-or-later.

See `THIRD_PARTY_NOTICES.md` for source links and licensing notes. The complete application source is included in this repository so the corresponding source for the deployed app is available alongside the build.
