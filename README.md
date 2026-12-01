# GX Studio 1.1

STL-to-GX slicer for the FlashForge Creator Pro 2. Choose either the right extruder (T0) or left extruder (T1) for each single-nozzle job. The app includes STL preview and positioning, Cura WebAssembly slicing, automatic supports, configurable print settings, and FlashForge GX export.

## GitHub Pages

The **Deploy GX Studio** workflow applies the checked-in v1.1 source update to the original source files, commits the update back to `main`, builds the app with Vite, and deploys the `dist/` directory to GitHub Pages. It also runs the official Pages configuration action.

Check the repository's **Actions** tab for the build and deployment status. Once successful, the app is available at:

https://hannohenni.github.io/gx-studio/

## Local development

1. Install Node.js 20 or newer.
2. Run `npm install` in the repository root.
3. Run `npm run dev` and open the local URL printed by Vite.

STL and G-code processing runs locally in the browser. Review generated G-code in a viewer before printing, and supervise the first print.
