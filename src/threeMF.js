import * as THREE from 'three';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { unzipSync } from 'three/addons/libs/fflate.module.js';

/**
 * Minimal 3MF support for GX Studio.
 *
 * A 3MF file is a ZIP archive (OPC package) whose main part is 3D/3dmodel.model,
 * an XML document describing meshes, objects, components and build items.
 * Parsing itself is delegated to three.js' bundled ThreeMFLoader, which
 * resolves components and applies build-item transforms. Two things it does
 * not do, so this module handles them:
 *
 * 1. Unit conversion: the loader reads the model's `unit` attribute but never
 *    applies it, so a model stored in inches would load 25.4x too small.
 *    The unit is read here from the model XML and the merged geometry is
 *    scaled to millimetres, the unit the rest of the app works in.
 * 2. Merging: the STL path hands the app a single BufferGeometry. A 3MF can
 *    contain several build items / objects, so all of their meshes are
 *    merged into one geometry (with their transforms baked in), positioned
 *    exactly as the 3MF describes them relative to each other. The app's
 *    existing centring/rotation/scale controls then apply to the whole
 *    merged model, just like for an STL.
 *
 * Deliberately not carried over: colours, textures, materials and any print
 * settings stored in the 3MF. Slicing always uses GX Studio's own profiles,
 * and the preview uses the app's single model material. Implicit-function /
 * lattice extension objects are not supported by the underlying loader.
 */

// 3MF core specification, section 4.2.1: model units and their size in mm.
const UNIT_TO_MM = {
  micrometer: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000
};

function readModelUnit(arrayBuffer) {
  let entries;
  try {
    entries = unzipSync(new Uint8Array(arrayBuffer));
  } catch {
    throw new Error('This file is not a valid 3MF file (the ZIP archive could not be read).');
  }
  const modelName = Object.keys(entries).find((name) => /^3D\/[^/]*\.model$/i.test(name));
  if (!modelName) {
    throw new Error('This 3MF file has no 3D model part (3D/3dmodel.model is missing).');
  }
  const xml = new TextDecoder().decode(entries[modelName]);
  const match = xml.match(/<model[^>]*\bunit\s*=\s*["']([^"']+)["']/i);
  const unit = (match?.[1] || 'millimeter').toLowerCase();
  const scale = UNIT_TO_MM[unit];
  if (scale === undefined) {
    return { unit, scale: 1, warnings: [`Unknown 3MF unit "${unit}" — assuming millimetres.`] };
  }
  return { unit, scale, warnings: [] };
}

/**
 * Parse a 3MF file into a single merged BufferGeometry in millimetres.
 * @param {ArrayBuffer} arrayBuffer - the raw .3mf file contents.
 * @returns {{ geometry: THREE.BufferGeometry, objectCount: number, meshCount: number,
 *   triangleCount: number, unit: string, warnings: string[] }}
 * @throws {Error} with a user-facing message when the file cannot be used.
 */
export function parse3MF(arrayBuffer) {
  if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 4) {
    throw new Error('This file is not a valid 3MF file.');
  }
  const header = new Uint8Array(arrayBuffer, 0, 4);
  // A 3MF file is a ZIP archive: local file header "PK\x03\x04" (or an empty
  // archive "PK\x05\x06"). Anything else is not a 3MF file at all.
  const isZip = header[0] === 0x50 && header[1] === 0x4b && (header[2] === 0x03 || header[2] === 0x05);
  if (!isZip) {
    throw new Error('This file is not a valid 3MF file (it is not a ZIP archive).');
  }

  const { unit, scale, warnings } = readModelUnit(arrayBuffer);

  let group;
  try {
    group = new ThreeMFLoader().parse(arrayBuffer);
  } catch (error) {
    console.error(error);
    throw new Error('This 3MF file could not be parsed. It may be corrupt or use features this app does not support.');
  }
  if (!group) {
    throw new Error('This 3MF file could not be parsed.');
  }

  group.updateMatrixWorld(true);
  const objectCount = group.children.length;
  const positions = [];
  let meshCount = 0;
  group.traverse((child) => {
    if (!child.isMesh || !child.geometry?.attributes?.position) return;
    meshCount += 1;
    // Bake the mesh's full transform (build-item and component transforms)
    // into the geometry, then expand to per-triangle positions so meshes can
    // be concatenated. Only positions are kept: the app recomputes normals
    // and uses its own single preview material, so colours/UVs are dropped.
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
    const expanded = geometry.index ? geometry.toNonIndexed() : geometry;
    positions.push(expanded.attributes.position.array);
    geometry.dispose();
    if (expanded !== geometry) expanded.dispose();
  });

  if (meshCount === 0 || positions.length === 0) {
    throw new Error('This 3MF file contains no printable mesh.');
  }
  const totalFloats = positions.reduce((sum, array) => sum + array.length, 0);
  const triangleCount = totalFloats / 9;
  if (!Number.isFinite(triangleCount) || triangleCount < 1) {
    throw new Error('This 3MF file contains no printable mesh.');
  }

  const merged = new Float32Array(totalFloats);
  let offset = 0;
  for (const array of positions) {
    merged.set(array, offset);
    offset += array.length;
  }
  if (scale !== 1) {
    for (let i = 0; i < merged.length; i += 1) merged[i] *= scale;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  geometry.computeVertexNormals();

  return { geometry, objectCount, meshCount, triangleCount, unit, warnings };
}
