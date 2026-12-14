# GX Studio 1.7

Browser-based STL- and 3MF-to-GX slicer for the FlashForge Creator Pro 2. Choose either the right extruder (T0) or left extruder (T1), preview and position a model, generate supports, slice locally with Cura WebAssembly, and export a FlashForge GX file.

## Supported model formats

- **STL** (binary and ASCII), as before.
- **3MF**: drop a `.3mf` file just like an STL. All build items and objects in the file are merged into a single model on the build plate, with their relative positions and transforms kept, and the model unit (millimetre, centimetre, inch, foot, metre, micrometre) is converted to millimetres. Colours, textures, materials and any print settings stored in the 3MF are ignored — slicing always uses GX Studio's own profiles, and the preview uses the app's single model material. Implicit-function / lattice extension objects are not supported.

## Easy and Advanced modes

Easy mode offers three one-click print profiles:

| Profile | Layer height | Walls | Top / bottom | Infill | Print / travel speed | Adhesion |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Fine | 0.12 mm | 3 | 4 / 4 | 15% hexagonal | 50 / 70 mm/s | Raft |
| Standard | 0.20 mm | 3 | 4 / 4 | 15% grid | 55 / 80 mm/s | Brim |
| Fast | 0.28 mm | 2 | 3 / 3 | 10% lines | 70 / 100 mm/s | Skirt |

**Fine** is based on the metadata in the sample GX supplied with the project: PLA, 1.75 mm filament, 210 °C nozzle, 40 °C bed, 0.12 mm layer height, 3 perimeter shells, 4 top and bottom solid layers, 15% hexagon infill, 50 mm/s base print speed, 70 mm/s travel speed, and raft adhesion. The sample G-code contains support sections. It does not record support angle or density in its header, so those remain the app's original defaults (55° and 15%).

Standard and Fast are practical profiles created for this app; they are not claimed to be exact copies of named FlashPrint presets. Support generation remains enabled in all three presets. Switch to Advanced to edit individual slicer settings. Advanced edits are preserved as custom settings until an Easy preset is selected.

## GitHub Pages

The **Deploy GX Studio** workflow builds the app with Vite and deploys the `dist/` directory to GitHub Pages on each push to `main`.

Check the repository's **Actions** tab for build and deployment status. The app is published at:

https://hannohenni.github.io/gx-studio/

## Local development

1. Install Node.js 20 or newer.
2. Run `npm install` in the repository root.
3. Run `npm run dev` and open the local URL printed by Vite.

STL, 3MF and G-code processing runs locally in the browser. Review generated G-code in a viewer before printing, and supervise the first print.
