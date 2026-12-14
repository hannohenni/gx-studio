import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { parse3MF } from './threeMF.js';
import { createGXBlob, formatDuration, parseGcodeStats } from './gx.js';
import './styles.css';

const BUILD_VOLUME = { x: 200, y: 148, z: 150 };

// Fine is anchored to the user's supplied FlashPrint GX metadata.
// Standard and Fast are practical starting points, not FlashPrint profile clones.
const PRINT_PRESETS = {
  fine: {
    name: 'Fine',
    summary: 'Matches the settings recorded in your sample GX: 0.12 mm layers, 3 walls, 4 top/bottom layers, 15% hexagonal infill, 50/70 mm/s, and a raft. Supports are kept enabled.',
    values: {
      layerHeight: 0.12, wallCount: 3, topLayers: 4, bottomLayers: 4,
      infillDensity: 15, infillPattern: 'honeycomb',
      supportEnable: true, supportType: 'buildplate', supportAngle: 55, supportDensity: 15,
      adhesionType: 'raft', printSpeed: 50, travelSpeed: 70
    }
  },
  standard: {
    name: 'Standard',
    summary: 'A balanced everyday profile: 0.20 mm layers, 3 walls, 15% grid infill, 55 mm/s print speed, supports, and a brim.',
    values: {
      layerHeight: 0.20, wallCount: 3, topLayers: 4, bottomLayers: 4,
      infillDensity: 15, infillPattern: 'grid',
      supportEnable: true, supportType: 'buildplate', supportAngle: 55, supportDensity: 15,
      adhesionType: 'brim', printSpeed: 55, travelSpeed: 80
    }
  },
  fast: {
    name: 'Fast',
    summary: 'A quicker draft profile: 0.28 mm layers, 2 walls, 10% line infill, 70 mm/s print speed, lighter supports, and a skirt.',
    values: {
      layerHeight: 0.28, wallCount: 2, topLayers: 3, bottomLayers: 3,
      infillDensity: 10, infillPattern: 'lines',
      supportEnable: true, supportType: 'buildplate', supportAngle: 55, supportDensity: 10,
      adhesionType: 'skirt', printSpeed: 70, travelSpeed: 100
    }
  }
};
const PRESET_FIELD_IDS = [
  'layerHeight', 'wallCount', 'topLayers', 'bottomLayers', 'infillDensity', 'infillPattern',
  'supportEnable', 'supportType', 'supportAngle', 'supportDensity', 'adhesionType', 'printSpeed', 'travelSpeed'
];
const $ = (id) => document.getElementById(id);
const ui = {
  fileInput: $('fileInput'), chooseFile: $('chooseFile'), dropPrompt: $('dropPrompt'), viewerCard: $('viewerCard'),
  settingsScroll: $('settingsScroll'), easyModeButton: $('easyModeButton'), advancedModeButton: $('advancedModeButton'),
  easyProfileArea: $('easyProfileArea'), advancedModeHint: $('advancedModeHint'), presetSummary: $('presetSummary'),
  modelCanvas: $('modelCanvas'), modelActions: $('modelActions'), viewerHud: $('viewerHud'), viewerBottom: $('viewerBottom'),
  modelFileName: $('modelFileName'), modelDimensions: $('modelDimensions'), modelSummary: $('modelSummary'),
  dimX: $('dimX'), dimY: $('dimY'), dimZ: $('dimZ'), fitStatus: $('fitStatus'), fitWarning: $('fitWarning'),
  orientationPanel: $('orientationPanel'), rotateLeft: $('rotateLeft'), rotateRight: $('rotateRight'), resetView: $('resetView'),
  rotX: $('rotX'), rotY: $('rotY'), rotZ: $('rotZ'), scalePct: $('scalePct'), resetOrientation: $('resetOrientation'),
  supportEnable: $('supportEnable'), supportSettings: $('supportSettings'), extruder: $('extruder'), extruderChoiceLabel: $('extruderChoiceLabel'), material: $('material'), nozzleTemp: $('nozzleTemp'),
  bedTemp: $('bedTemp'), filamentDiameter: $('filamentDiameter'), layerHeight: $('layerHeight'), wallCount: $('wallCount'),
  topLayers: $('topLayers'), bottomLayers: $('bottomLayers'), infillDensity: $('infillDensity'), infillPattern: $('infillPattern'),
  supportType: $('supportType'), supportAngle: $('supportAngle'), supportDensity: $('supportDensity'), adhesionType: $('adhesionType'),
  raftAirGap: $('raftAirGap'), raftAirGapEasy: $('raftAirGapEasy'),
  printSpeed: $('printSpeed'), travelSpeed: $('travelSpeed'), sliceButton: $('sliceButton'), sliceState: $('sliceState'),
  sliceStateText: $('sliceStateText'), progressTrack: $('progressTrack'), progressBar: $('progressBar'), toast: $('toast'),
  resultPanel: $('resultPanel'), resultTime: $('resultTime'), resultMaterial: $('resultMaterial'), resultLayers: $('resultLayers'),
  resultFilename: $('resultFilename'), resultExtruder: $('resultExtruder'), downloadGX: $('downloadGX'), downloadGcode: $('downloadGcode'),
  previewLegend: $('previewLegend'), showToolpathPreview: $('showToolpathPreview'),
  loadProgress: $('loadProgress'), loadProgressLabel: $('loadProgressLabel'), loadProgressBar: $('loadProgressBar'),
  gxEditor: $('gxEditor'), gxEditorTitle: $('gxEditorTitle'), gxEditorInfo: $('gxEditorInfo'),
  gxExtruder: $('gxExtruder'), gxNozzleTemp: $('gxNozzleTemp'), gxFirstLayerTemp: $('gxFirstLayerTemp'),
  gxBedTemp: $('gxBedTemp'), gxFilamentDiameter: $('gxFilamentDiameter'), gxMaterial: $('gxMaterial'),
  downloadEditedGX: $('downloadEditedGX'), closeGxEditor: $('closeGxEditor'), gxEditorFilename: $('gxEditorFilename')
};

let renderer;
let scene;
let camera;
let controls;
let axesScene;
let axesCamera;
let modelMesh = null;
let modelEdges = null;
let baseGeometry = null;
let currentGeometry = null;
let currentFileName = '';
let currentBounds = null;
let rotation = { x: 0, y: 0, z: 0 };
let modelScale = 1;
let gxBlob = null;
let rawGcode = '';
let slicerModule = null;
let toastTimer;
let settingsMode = 'easy';
let selectedPreset = 'fine';
let settingsCustomized = false;
let toolpathGroup = null;
let toolpathModelBaseZ = 0;

initViewer();
wireEvents();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => console.warn('Offline cache unavailable:', error)));
}

function initViewer() {
  const canvas = ui.modelCanvas;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(canvas.clientWidth || 900, canvas.clientHeight || 560, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x1a2531, 1);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a2531);
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
  camera.up.set(0, 0, 1);
  camera.position.set(190, -220, 180);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.target.set(0, 0, 18);
  controls.minDistance = 35;
  controls.maxDistance = 900;

  scene.add(new THREE.AmbientLight(0xffffff, 1.65));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
  keyLight.position.set(-80, -110, 180);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x78b8cf, 0.85);
  fillLight.position.set(120, 80, 85);
  scene.add(fillLight);

  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(BUILD_VOLUME.x, BUILD_VOLUME.y),
    new THREE.MeshStandardMaterial({ color: 0x263542, roughness: 0.92, metalness: 0.08, side: THREE.DoubleSide })
  );
  bed.position.z = -0.5;
  scene.add(bed);
  const grid = new THREE.GridHelper(200, 20, 0x566879, 0x354656);
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -0.42;
  scene.add(grid);

  const outlinePoints = [
    new THREE.Vector3(-100, -74, 0), new THREE.Vector3(100, -74, 0),
    new THREE.Vector3(100, 74, 0), new THREE.Vector3(-100, 74, 0),
    new THREE.Vector3(-100, -74, 0)
  ];
  const bedOutline = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(outlinePoints),
    new THREE.LineBasicMaterial({ color: 0x8398a7, transparent: true, opacity: 0.75 })
  );
  scene.add(bedOutline);

  // Axis gizmo in its own scene, drawn in the viewer corner so the model
  // can never cover it. Its camera mirrors the main camera direction.
  axesScene = new THREE.Scene();
  axesCamera = new THREE.OrthographicCamera(-38, 38, 38, -38, 0.1, 300);
  axesCamera.up.set(0, 0, 1);
  const axes = new THREE.AxesHelper(25);
  axesScene.add(axes);
  const axisLabel = (text, color, offset) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d');
    context.font = 'bold 88px Inter, ui-sans-serif, system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.shadowColor = 'rgba(0,0,0,.65)';
    context.shadowBlur = 10;
    context.fillStyle = color;
    context.fillText(text, 64, 68);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
    sprite.scale.set(11, 11, 1);
    sprite.position.copy(offset);
    sprite.renderOrder = 10;
    axesScene.add(sprite);
  };
  axisLabel('X', '#ff5a5a', new THREE.Vector3(30, 0, 0));
  axisLabel('Y', '#5aff7a', new THREE.Vector3(0, 30, 0));
  axisLabel('Z', '#5a8aff', new THREE.Vector3(0, 0, 30));

  const resizeObserver = new ResizeObserver(() => resizeViewer());
  resizeObserver.observe(ui.viewerCard);
  window.addEventListener('resize', resizeViewer);
  animate();
}

function resizeViewer() {
  const width = Math.max(1, ui.viewerCard.clientWidth);
  const height = Math.max(1, ui.viewerCard.clientHeight);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
  // Draw the axis gizmo in the bottom-left corner, always on top.
  const size = 172;
  const direction = camera.position.clone().sub(controls.target).normalize();
  axesCamera.position.copy(direction.multiplyScalar(120));
  axesCamera.up.copy(camera.up);
  axesCamera.lookAt(0, 0, 0);
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.setScissorTest(true);
  renderer.setViewport(8, 8, size, size);
  renderer.setScissor(8, 8, size, size);
  renderer.render(axesScene, axesCamera);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, ui.viewerCard.clientWidth, ui.viewerCard.clientHeight);
  renderer.autoClear = true;
}

function wireEvents() {
  ui.chooseFile.addEventListener('click', () => ui.fileInput.click());
  ui.fileInput.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (file) await loadModel(file);
    ui.fileInput.value = '';
  });

  for (const eventName of ['dragenter', 'dragover']) {
    ui.viewerCard.addEventListener(eventName, (event) => {
      event.preventDefault();
      ui.viewerCard.classList.add('dragover');
    });
  }
  for (const eventName of ['dragleave', 'drop']) {
    ui.viewerCard.addEventListener(eventName, (event) => {
      event.preventDefault();
      ui.viewerCard.classList.remove('dragover');
    });
  }
  ui.viewerCard.addEventListener('drop', async (event) => {
    const file = [...(event.dataTransfer?.files || [])].find((item) => {
      const name = item.name.toLowerCase();
      return name.endsWith('.stl') || name.endsWith('.3mf') || name.endsWith('.gx');
    });
    if (file) await loadModel(file);
    else showToast('Please drop an STL, 3MF or GX file.');
  });

  ui.rotateLeft.addEventListener('click', () => { rotation.z += Math.PI / 2; refreshTransformedModel(); });
  ui.rotateRight.addEventListener('click', () => { rotation.z -= Math.PI / 2; refreshTransformedModel(); });
  ui.rotX.addEventListener('click', () => { rotation.x += Math.PI / 2; refreshTransformedModel(); });
  ui.rotY.addEventListener('click', () => { rotation.y += Math.PI / 2; refreshTransformedModel(); });
  ui.rotZ.addEventListener('click', () => { rotation.z += Math.PI / 2; refreshTransformedModel(); });
  ui.resetOrientation.addEventListener('click', () => {
    rotation = { x: 0, y: 0, z: 0 };
    modelScale = 1;
    ui.scalePct.value = '100';
    refreshTransformedModel();
  });
  ui.scalePct.addEventListener('change', () => {
    const value = Number(ui.scalePct.value);
    if (!Number.isFinite(value) || value < 10 || value > 300) {
      ui.scalePct.value = String(Math.round(modelScale * 100));
      showToast('Scale must be between 10% and 300%.');
      return;
    }
    modelScale = value / 100;
    refreshTransformedModel();
  });
  ui.resetView.addEventListener('click', fitCamera);

  ui.easyModeButton.addEventListener('click', () => setSettingsMode('easy'));
  ui.advancedModeButton.addEventListener('click', () => setSettingsMode('advanced'));
  document.querySelectorAll('.quality-preset[data-preset]').forEach((button) => {
    button.addEventListener('click', () => applyPrintPreset(button.dataset.preset));
  });
  for (const id of PRESET_FIELD_IDS) {
    $(id).addEventListener('change', () => {
      if (settingsMode !== 'advanced') return;
      settingsCustomized = true;
      selectedPreset = null;
      updatePresetDisplay();
      invalidateSliceOutput('Print settings changed');
    });
  }
  for (const id of ['nozzleTemp', 'bedTemp', 'filamentDiameter']) {
    $(id).addEventListener('change', () => invalidateSliceOutput('Material settings changed'));
  }
  // Raft air gap is editable in both Easy and Advanced mode; keep the two inputs in sync.
  const syncRaftAirGap = (source, target) => {
    source.addEventListener('change', () => {
      target.value = source.value;
      invalidateSliceOutput('Raft air gap changed');
    });
  };
  syncRaftAirGap(ui.raftAirGap, ui.raftAirGapEasy);
  syncRaftAirGap(ui.raftAirGapEasy, ui.raftAirGap);
  const updateRaftAirGapEnabled = () => {
    const raftActive = ui.adhesionType.value === 'raft';
    ui.raftAirGap.disabled = !raftActive;
    ui.raftAirGapEasy.disabled = !raftActive;
  };
  ui.adhesionType.addEventListener('change', updateRaftAirGapEnabled);
  setSettingsMode('easy');
  applyPrintPreset('fine');
  updateRaftAirGapEnabled();

  ui.supportEnable.addEventListener('change', () => {
    ui.supportSettings.classList.toggle('disabled', !ui.supportEnable.checked);
  });
  ui.material.addEventListener('change', () => { applyMaterialPreset(); invalidateSliceOutput('Material changed'); });
  ui.extruder.addEventListener('change', () => {
    updateExtruderLabel();
    // Never leave an old GX download visible after changing its selected tool.
    gxBlob = null;
    rawGcode = '';
    ui.resultPanel.hidden = true;
    clearToolpathPreview();
    if (currentGeometry) setState('Extruder changed — slice again', '');
  });
  updateExtruderLabel();
  ui.sliceButton.addEventListener('click', sliceModel);
  ui.downloadGX.addEventListener('click', () => {
    if (!gxBlob) return;
    downloadBlob(gxBlob, outputFileName('.gx'));
  });
  ui.downloadGcode.addEventListener('click', () => {
    if (!rawGcode) return;
    downloadBlob(new Blob([rawGcode], { type: 'text/plain;charset=utf-8' }), outputFileName('.gcode'));
  });
  ui.showToolpathPreview.addEventListener('change', applyToolpathVisibility);
}

function setLoadProgress(fraction, label) {
  if (fraction === null && !label) {
    ui.loadProgress.hidden = true;
    ui.loadProgressBar.classList.remove('indeterminate');
    ui.loadProgressBar.style.width = '0%';
    return;
  }
  ui.loadProgress.hidden = false;
  ui.loadProgressLabel.textContent = label;
  if (fraction === null) {
    ui.loadProgressBar.classList.add('indeterminate');
  } else {
    ui.loadProgressBar.classList.remove('indeterminate');
    ui.loadProgressBar.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
  }
}

async function readFileWithProgress(file, label) {
  if (!file.stream || !file.size) {
    setLoadProgress(null, `Loading ${label}…`);
    return file.arrayBuffer();
  }
  const reader = file.stream().getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    setLoadProgress(received / file.size, `Loading ${label}… ${Math.round(received / file.size * 100)}%`);
  }
  const buffer = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
  return buffer.buffer;
}

async function loadModel(file) {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.gx')) {
    await loadGXFile(file);
    return;
  }
  const isSTL = lowerName.endsWith('.stl');
  const is3MF = lowerName.endsWith('.3mf');
  if (!isSTL && !is3MF) {
    showToast('Only STL, 3MF and GX files are supported.');
    return;
  }
  const label = is3MF ? '3MF' : 'STL';
  try {
    setState(`Loading ${label}…`, 'working');
    setLoadProgress(0, `Loading ${label}… 0%`);
    const input = await readFileWithProgress(file, label);
    setLoadProgress(null, `Preparing ${label}…`);
    // Let the progress bar paint before the synchronous parse blocks the UI.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    let geometry;
    let loadNote = '';
    if (is3MF) {
      const result = parse3MF(input);
      geometry = result.geometry;
      const objects = result.objectCount > 1 ? `, ${result.objectCount} objects merged` : '';
      const unitNote = result.unit !== 'millimeter' ? `, units converted from ${result.unit}` : '';
      loadNote = ` (${result.triangleCount} triangles${objects}${unitNote})`;
      for (const warning of result.warnings) showToast(warning);
    } else {
      geometry = new STLLoader().parse(input);
    }
    if (!geometry?.attributes?.position || geometry.attributes.position.count < 3) {
      throw new Error(`This ${label} file does not contain a readable triangle mesh.`);
    }
    geometry.computeVertexNormals();
    baseGeometry?.dispose();
    baseGeometry = geometry;
    currentFileName = file.name.replace(/\.(stl|3mf)$/i, '');
    rotation = { x: 0, y: 0, z: 0 };
    modelScale = 1;
    ui.scalePct.value = '100';
    ui.dropPrompt.hidden = true;
    ui.viewerHud.hidden = false;
    ui.viewerBottom.hidden = false;
    ui.modelActions.hidden = false;
    ui.modelSummary.hidden = false;
    ui.orientationPanel.hidden = false;
    ui.modelFileName.textContent = file.name;
    ui.resultPanel.hidden = true;
    gxBlob = null;
    rawGcode = '';
    clearToolpathPreview();
    ui.sliceButton.disabled = false;
    refreshTransformedModel();
    setLoadProgress(null, '');
    if (fitsBuildVolume(currentBounds)) setState('Ready to slice', '');
    showToast(`${label} loaded${loadNote}. Check the build-volume fit, then slice.`);
  } catch (error) {
    console.error(error);
    setLoadProgress(null, '');
    setState(`Could not load ${label}`, 'error');
    showToast(error.message || `The ${label} could not be loaded.`);
  }
}

function refreshTransformedModel() {
  if (!baseGeometry) return;
  clearToolpathPreview();
  const geometry = baseGeometry.clone();
  geometry.scale(modelScale, modelScale, modelScale);
  geometry.rotateX(rotation.x);
  geometry.rotateY(rotation.y);
  geometry.rotateZ(rotation.z);
  geometry.computeBoundingBox();
  let bounds = geometry.boundingBox;
  const centerX = (bounds.min.x + bounds.max.x) / 2;
  const centerY = (bounds.min.y + bounds.max.y) / 2;
  const minZ = bounds.min.z;
  geometry.translate(-centerX, -centerY, -minZ);
  geometry.computeBoundingBox();
  geometry.computeVertexNormals();

  if (currentGeometry) currentGeometry.dispose();
  currentGeometry = geometry;
  currentBounds = geometry.boundingBox.clone();

  if (!modelMesh) {
    const material = new THREE.MeshStandardMaterial({ color: 0xa6c9d0, metalness: 0.12, roughness: 0.48 });
    modelMesh = new THREE.Mesh(geometry, material);
    scene.add(modelMesh);
  } else {
    modelMesh.geometry = geometry;
  }
  if (modelEdges) {
    scene.remove(modelEdges);
    modelEdges.geometry.dispose();
    modelEdges.material.dispose();
  }
  modelEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry, 28),
    new THREE.LineBasicMaterial({ color: 0xd8eef0, transparent: true, opacity: 0.24 })
  );
  scene.add(modelEdges);
  fitCamera(false);
  updateDimensions();
  renderer.render(scene, camera);
}

function updateDimensions() {
  const size = currentBounds.getSize(new THREE.Vector3());
  const x = size.x;
  const y = size.y;
  const z = size.z;
  const fits = x <= BUILD_VOLUME.x && y <= BUILD_VOLUME.y && z <= BUILD_VOLUME.z;
  ui.dimX.textContent = `${x.toFixed(1)} mm`;
  ui.dimY.textContent = `${y.toFixed(1)} mm`;
  ui.dimZ.textContent = `${z.toFixed(1)} mm`;
  ui.modelDimensions.textContent = `${x.toFixed(1)} × ${y.toFixed(1)} × ${z.toFixed(1)} mm`;
  ui.fitStatus.textContent = fits ? 'Fits build volume' : 'Too large';
  ui.fitStatus.parentElement.classList.toggle('outside', !fits);
  ui.fitWarning.hidden = fits;
  ui.sliceButton.disabled = !fits;
  if (!fits) setState('Model exceeds build volume', 'error');
  else setState('Ready to slice', '');
}

function fitCamera(reset = true) {
  if (!currentBounds) {
    controls.target.set(0, 0, 18);
    camera.position.set(190, -220, 180);
    controls.update();
    return;
  }
  const size = currentBounds.getSize(new THREE.Vector3());
  const maxDimension = Math.max(size.x, size.y, size.z, 20);
  const distance = Math.max(90, maxDimension * 2.35);
  const targetZ = Math.max(4, size.z / 2);
  controls.target.set(0, 0, targetZ);
  if (reset) {
    camera.position.set(distance * 0.82, -distance, distance * 0.76 + targetZ);
  } else {
    camera.position.set(distance * 0.82, -distance, distance * 0.76 + targetZ);
  }
  camera.near = Math.max(0.1, distance / 1000);
  camera.far = Math.max(2000, distance * 20);
  camera.updateProjectionMatrix();
  controls.update();
}

function setSettingsMode(mode) {
  settingsMode = mode === 'advanced' ? 'advanced' : 'easy';
  const advanced = settingsMode === 'advanced';
  ui.settingsScroll.classList.toggle('easy-mode', !advanced);
  ui.settingsScroll.classList.toggle('advanced-mode', advanced);
  ui.easyModeButton.classList.toggle('active', !advanced);
  ui.advancedModeButton.classList.toggle('active', advanced);
  ui.easyModeButton.setAttribute('aria-pressed', String(!advanced));
  ui.advancedModeButton.setAttribute('aria-pressed', String(advanced));
  ui.easyProfileArea.hidden = advanced;
  ui.advancedModeHint.hidden = !advanced;
}

function updatePresetDisplay() {
  document.querySelectorAll('.quality-preset[data-preset]').forEach((button) => {
    const active = !settingsCustomized && button.dataset.preset === selectedPreset;
    button.classList.toggle('selected', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (settingsCustomized || !selectedPreset) {
    ui.presetSummary.textContent = 'Custom advanced settings are active. Choose Fine, Standard, or Fast to replace them with a preset.';
  } else {
    ui.presetSummary.textContent = PRINT_PRESETS[selectedPreset].summary;
  }
}

function invalidateSliceOutput(reason) {
  const hadOutput = Boolean(gxBlob || rawGcode || !ui.resultPanel.hidden);
  gxBlob = null;
  rawGcode = '';
  ui.resultPanel.hidden = true;
  clearToolpathPreview();
  if (currentGeometry && hadOutput) setState(`${reason} — slice again`, '');
}

// --- Supports & raft preview -------------------------------------------------
// Cura labels raft layers as negative ;LAYER: numbers with TYPE:SUPPORT, and
// real supports as TYPE:SUPPORT / SUPPORT-INTERFACE in layers >= 0. Skirt and
// brim get their own TYPE names. Extrusion moves of those types become colored
// line segments over the model, and the model is lifted onto the raft so the
// preview matches the printed stack.
function clearToolpathPreview() {
  if (toolpathGroup) {
    scene.remove(toolpathGroup);
    toolpathGroup.traverse((child) => {
      child.geometry?.dispose();
      child.material?.dispose();
    });
    toolpathGroup = null;
  }
  toolpathModelBaseZ = 0;
  if (modelMesh) modelMesh.position.z = 0;
  if (modelEdges) modelEdges.position.z = 0;
  ui.previewLegend.hidden = true;
}

function buildToolpathPreview(gcode, settings) {
  clearToolpathPreview();
  const raftPoints = [];
  const supportPoints = [];
  let layer = 0;
  let type = '';
  let x = 0, y = 0, z = 0, e = 0;
  let modelBaseZ = null;
  const num = (line, letter) => {
    const match = line.match(new RegExp(`\\b${letter}(-?[0-9.]+)`));
    return match ? Number(match[1]) : null;
  };
  for (const rawLine of gcode.split('\n')) {
    const line = rawLine.trim();
    if (line.startsWith(';LAYER:')) { layer = Number(line.slice(7)) || 0; continue; }
    if (line.startsWith(';TYPE:')) { type = line.slice(6).trim(); continue; }
    if (!/^G[01]\b/.test(line)) continue;
    const nx = num(line, 'X'), ny = num(line, 'Y'), nz = num(line, 'Z'), ne = num(line, 'E');
    const px = x, py = y, pz = z;
    if (nx !== null) x = nx;
    if (ny !== null) y = ny;
    if (nz !== null) z = nz;
    const extruding = ne !== null && ne > e && (nx !== null || ny !== null);
    if (ne !== null) e = ne;
    if (!extruding) continue;
    const isRaft = layer < 0 || type === 'RAFT' || type === 'BRIM' || type === 'SKIRT';
    const isSupport = !isRaft && type.startsWith('SUPPORT');
    if (isRaft) raftPoints.push(px, py, pz, x, y, z);
    else if (isSupport) supportPoints.push(px, py, pz, x, y, z);
    else if (modelBaseZ === null && layer === 0) modelBaseZ = Math.max(0, z - settings.layerHeight);
  }
  const makeLines = (points, color) => {
    if (!points.length) return null;
    const maxPoints = 900000;
    let data = points;
    if (points.length > maxPoints) {
      const stride = Math.ceil(points.length / maxPoints / 6) * 6;
      data = [];
      for (let i = 0; i < points.length; i += stride) data.push(...points.slice(i, i + 6));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
    return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.92 }));
  };
  toolpathGroup = new THREE.Group();
  const raftLines = makeLines(raftPoints, 0xe8a13a);
  const supportLines = makeLines(supportPoints, 0xe4572e);
  if (raftLines) toolpathGroup.add(raftLines);
  if (supportLines) toolpathGroup.add(supportLines);
  if (!toolpathGroup.children.length) { toolpathGroup = null; return; }
  toolpathModelBaseZ = modelBaseZ ?? 0;
  scene.add(toolpathGroup);
  applyToolpathVisibility();
}

function applyToolpathVisibility() {
  const show = Boolean(toolpathGroup) && ui.showToolpathPreview.checked;
  if (toolpathGroup) toolpathGroup.visible = show;
  ui.previewLegend.hidden = !show;
  const lift = show ? toolpathModelBaseZ : 0;
  if (modelMesh) modelMesh.position.z = lift;
  if (modelEdges) modelEdges.position.z = lift;
}

function applyPrintPreset(name) {
  const preset = PRINT_PRESETS[name];
  if (!preset) return;
  for (const [id, value] of Object.entries(preset.values)) {
    const control = $(id);
    if (control.type === 'checkbox') control.checked = Boolean(value);
    else control.value = String(value);
  }
  ui.supportSettings.classList.toggle('disabled', !ui.supportEnable.checked);
  const raftActive = ui.adhesionType.value === 'raft';
  ui.raftAirGap.disabled = !raftActive;
  ui.raftAirGapEasy.disabled = !raftActive;
  selectedPreset = name;
  settingsCustomized = false;
  updatePresetDisplay();
  invalidateSliceOutput(`${preset.name} preset selected`);
}

function updateExtruderLabel() {
  const label = ui.extruder.value === 'T1' ? 'Left · T1' : 'Right · T0';
  ui.extruderChoiceLabel.textContent = label;
}

function applyMaterialPreset() {
  const presets = {
    PLA: { nozzle: 210, bed: 40 },
    PETG: { nozzle: 235, bed: 75 },
    ABS: { nozzle: 240, bed: 100 }
  };
  const preset = presets[ui.material.value];
  ui.nozzleTemp.value = String(preset.nozzle);
  ui.bedTemp.value = String(preset.bed);
}

function readSettings() {
  const n = (element, fallback) => {
    const value = Number(element.value);
    return Number.isFinite(value) ? value : fallback;
  };
  const settings = {
    extruder: ui.extruder.value === 'T1' ? 'T1' : 'T0',
    nozzleTemp: n(ui.nozzleTemp, 210),
    bedTemp: n(ui.bedTemp, 40),
    filamentDiameter: n(ui.filamentDiameter, 1.75),
    layerHeight: n(ui.layerHeight, 0.12),
    wallCount: n(ui.wallCount, 3),
    topLayers: n(ui.topLayers, 4),
    bottomLayers: n(ui.bottomLayers, 4),
    infillDensity: n(ui.infillDensity, 15),
    infillPattern: ui.infillPattern.value,
    supportEnable: ui.supportEnable.checked,
    supportType: ui.supportType.value,
    supportAngle: n(ui.supportAngle, 55),
    supportDensity: n(ui.supportDensity, 15),
    adhesionType: ui.adhesionType.value,
    raftAirGap: n(ui.raftAirGap, 0.15),
    printSpeed: n(ui.printSpeed, 50),
    travelSpeed: n(ui.travelSpeed, 70),
    material: ui.material.value
  };
  if (settings.layerHeight < 0.1 || settings.layerHeight > 0.4) throw new Error('Layer height must be between 0.10 and 0.40 mm.');
  if (settings.filamentDiameter < 1.5 || settings.filamentDiameter > 3) throw new Error('Filament diameter is outside the supported range.');
  if (settings.nozzleTemp < 170 || settings.nozzleTemp > 240) throw new Error('Nozzle temperature must be between 170 and 240 °C for this printer profile.');
  if (settings.bedTemp < 0 || settings.bedTemp > 120) throw new Error('Bed temperature must be between 0 and 120 °C.');
  if (settings.raftAirGap < 0 || settings.raftAirGap > 0.6) throw new Error('Raft air gap must be between 0 and 0.60 mm.');
  return settings;
}

function makeCreatorPro2StartGcode(settings) {
  const maxX = Math.max(Math.abs(currentBounds.min.x), Math.abs(currentBounds.max.x));
  const maxY = Math.max(Math.abs(currentBounds.min.y), Math.abs(currentBounds.max.y));
  const maxZ = currentBounds.max.z;
  const fmt = (value) => Number(value).toFixed(2);
  const activeTool = settings.extruder;
  const inactiveTool = activeTool === 'T0' ? 'T1' : 'T0';
  const firstLayerTemp = settings.adhesionType === 'raft' ? settings.nozzleTemp + 5 : settings.nozzleTemp;
  return [
    `M118 X${fmt(maxX)} Y${fmt(maxY)} Z${fmt(maxZ)} ${activeTool}`,
    `M140 S${settings.bedTemp} T0`,
    `M104 S${firstLayerTemp} ${activeTool}`,
    `M104 S0 ${inactiveTool}`,
    'M107',
    'G90',
    'G28',
    'M132 X Y Z A B',
    'G1 Z50.000 F420',
    'G161 X Y F3300',
    'M7 T0',
    `M6 ${activeTool}`,
    'M651 S255',
    // FlashForge Creator Pro 2 uses M108 (not a plain T0/T1 line) to activate a tool.
    `M108 ${activeTool}`
  ].join('\n');
}

function makeCreatorPro2EndGcode(settings) {
  return [
    'M107',
    `M104 S0 ${settings.extruder}`,
    'M140 S0 T0',
    'G162 Z F1800',
    'G28 X Y',
    'M132 X Y A B',
    'M652',
    'G91',
    'M18'
  ].join('\n');
}

function makeOverrides(settings) {
  const overrides = [];
  const add = (key, value, scope = undefined) => {
    const entry = { key, value: String(value) };
    if (scope) entry.scope = scope;
    overrides.push(entry);
  };

  // Creator Pro 2: centered coordinate system with one active nozzle (right T0 or left T1).
  add('machine_width', BUILD_VOLUME.x);
  add('machine_depth', BUILD_VOLUME.y);
  add('machine_height', BUILD_VOLUME.z);
  add('machine_center_is_zero', 'true');
  add('machine_gcode_flavor', 'RepRap (Marlin/Sprinter)');
  add('machine_heated_bed', 'true');
  add('machine_start_gcode', makeCreatorPro2StartGcode(settings));
  add('machine_end_gcode', makeCreatorPro2EndGcode(settings));

  // General slicing settings.
  add('layer_height', settings.layerHeight);
  add('wall_line_count', settings.wallCount);
  add('top_layers', settings.topLayers);
  add('bottom_layers', settings.bottomLayers);
  add('infill_sparse_density', settings.infillDensity);
  add('infill_pattern', settings.infillPattern);
  add('speed_print', settings.printSpeed);
  add('speed_travel', settings.travelSpeed);
  add('support_enable', settings.supportEnable ? 'true' : 'false');
  add('support_type', settings.supportType);
  add('support_angle', settings.supportAngle);
  add('support_infill_rate', settings.supportDensity);
  add('support_interface_enable', settings.supportEnable ? 'true' : 'false');
  add('support_z_distance', Math.max(settings.layerHeight, 0.2));
  add('adhesion_type', settings.adhesionType);
  add('raft_airgap', settings.raftAirGap);
  add('initial_layer_print_speed', Math.min(25, settings.printSpeed));

  // Cura slices with one logical extruder; Creator Pro 2's start code activates
  // the selected physical nozzle (T0=right, T1=left) for this single-tool job.
  add('machine_nozzle_size', 0.4, 'e0');
  add('material_diameter', settings.filamentDiameter, 'e0');
  add('material_print_temperature', settings.nozzleTemp, 'e0');
  add('material_print_temperature_layer_0', settings.adhesionType === 'raft' ? settings.nozzleTemp + 5 : settings.nozzleTemp, 'e0');
  add('material_bed_temperature', settings.bedTemp, 'e0');
  add('material_bed_temperature_layer_0', settings.bedTemp, 'e0');
  add('retraction_enable', 'true', 'e0');
  add('retraction_amount', 2.0, 'e0');
  add('retraction_speed', 25, 'e0');
  add('material_flow', 100, 'e0');
  return overrides;
}

async function sliceModel() {
  if (!currentGeometry) return;
  let settings;
  try {
    settings = readSettings();
  } catch (error) {
    showToast(error.message);
    return;
  }
  if (ui.sliceButton.disabled) {
    showToast('The model must fit inside the build volume before slicing.');
    return;
  }

  ui.sliceButton.disabled = true;
  ui.resultPanel.hidden = true;
  ui.progressTrack.hidden = false;
  ui.progressBar.style.width = '0%';
  setState('Starting Cura Engine…', 'working');
  try {
    const meshForExport = new THREE.Mesh(currentGeometry, new THREE.MeshBasicMaterial());
    meshForExport.updateMatrixWorld(true);
    const exported = new STLExporter().parse(meshForExport, { binary: true });
    meshForExport.material.dispose();
    const stlBuffer = exported.buffer.slice(exported.byteOffset, exported.byteOffset + exported.byteLength);

    const [{ CuraWASM }, { resolveDefinition }] = await Promise.all([
      import('cura-wasm'),
      import('cura-wasm-definitions')
    ]);
    setState('Loading slicer engine…', 'working');
    const slicer = new CuraWASM({
      definition: resolveDefinition('ultimaker2'),
      overrides: makeOverrides(settings),
      transfer: true,
      verbose: false
    });
    slicer.on('progress', (percent) => {
      const safe = Math.max(0, Math.min(100, Number(percent) || 0));
      ui.progressBar.style.width = `${safe}%`;
      setState(`Slicing model… ${safe}%`, 'working');
    });

    let sliceResult;
    try {
      sliceResult = await slicer.slice(stlBuffer, 'stl');
    } finally {
      try { await slicer.destroy(); } catch (destroyError) { console.warn('Slicer cleanup warning:', destroyError); }
    }

    const gcode = new TextDecoder().decode(sliceResult.gcode);
    if (!gcode.trim() || !/\bG[01]\b/i.test(gcode)) throw new Error('The slicer returned an empty or invalid G-code file.');
    const sourceStats = parseGcodeStats(gcode);
    const wasmMeta = sliceResult.metadata || {};
    const activeMaterialUsage = Number(wasmMeta.material1Usage) || Math.round(sourceStats.filamentVolume) || 0;
    const metadata = {
      printTime: Number(wasmMeta.printTime) || sourceStats.printTime || 0,
      // GX stores right-nozzle usage at offset 0x20 and left-nozzle usage at 0x24.
      material1Usage: settings.extruder === 'T0' ? activeMaterialUsage : 0,
      material2Usage: settings.extruder === 'T1' ? activeMaterialUsage : 0,
      activeMaterialUsage
    };
    const headerComments = makeGXComments(settings, metadata, sourceStats);
    const finalGcode = `${headerComments}\n${gcode}`;
    const thumbCanvas = createThumbnailCanvas();
    gxBlob = createGXBlob({ gcode: finalGcode, thumbnailCanvas: thumbCanvas, metadata, settings });
    rawGcode = finalGcode;
    buildToolpathPreview(gcode, settings);

    ui.resultTime.textContent = formatDuration(metadata.printTime);
    ui.resultMaterial.textContent = metadata.activeMaterialUsage ? `${(metadata.activeMaterialUsage / 1000).toFixed(2)} cm³` : 'See G-code';
    const layers = sourceStats.layerCount || Math.ceil(currentBounds.max.z / settings.layerHeight);
    ui.resultLayers.textContent = String(layers);
    ui.resultExtruder.textContent = settings.extruder === 'T1' ? 'Left · T1' : 'Right · T0';
    ui.resultFilename.textContent = outputFileName('.gx');
    ui.resultPanel.hidden = false;
    ui.progressBar.style.width = '100%';
    setState('GX file generated', '');
    showToast('GX file is ready. Review it before printing.');
    ui.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) {
    console.error(error);
    setState('Slicing failed', 'error');
    showToast(error?.message || 'Slicing failed. Check the console for details.');
  } finally {
    ui.sliceButton.disabled = !currentBounds || !fitsBuildVolume(currentBounds);
    window.setTimeout(() => { ui.progressTrack.hidden = true; }, 900);
  }
}

function makeGXComments(settings, metadata, stats) {
  const now = new Date();
  const timestamp = `${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}/${String(now.getFullYear()).slice(-2)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const density = settings.material === 'PLA' ? '1.24' : settings.material === 'PETG' ? '1.27' : '1.04';
  const side = settings.extruder === 'T1' ? 'left' : 'right';
  const filamentIndex = settings.extruder === 'T1' ? 1 : 0;
  const firstLayerTemp = settings.nozzleTemp + (settings.adhesionType === 'raft' ? 5 : 0);
  const lines = [
    `;generated by GX Studio 1.9 ${timestamp}`,
    ';machine_type: Creator Pro 2',
    `;selected_extruder: ${side} (${settings.extruder})`,
    `;${side}_extruder_material: ${settings.material}`,
    `;${side}_extruder_material_density: ${density}`,
    `;filament_diameter${filamentIndex}: ${settings.filamentDiameter}`,
    `;${side}_extruder_temperature: ${settings.nozzleTemp}`,
    `;${side}_extruder_temperature_raft0: ${firstLayerTemp}`,
    ';right_extruder_temperature_reset:',
    ';left_extruder_temperature_reset:',
    `;layer_height: ${settings.layerHeight}`,
    `;perimeter_shells: ${settings.wallCount}`,
    `;top_solid_layers: ${settings.topLayers}`,
    `;bottom_solid_layers: ${settings.bottomLayers}`,
    `;fill_density: ${settings.infillDensity}%`,
    `;fill_pattern: ${settings.infillPattern}`,
    `;base_print_speed: ${settings.printSpeed}`,
    `;travel_speed: ${settings.travelSpeed}`,
    `;platform_temperature: ${settings.bedTemp}`,
    `;layer_count: ${stats.layerCount || Math.ceil(currentBounds.max.z / settings.layerHeight)}`,
    `;estimated_print_time_seconds: ${Math.round(metadata.printTime || 0)}`,
    `;support_enabled: ${settings.supportEnable ? 'true' : 'false'}`,
    `;adhesion_type: ${settings.adhesionType}`,
    `;raft_air_gap: ${settings.raftAirGap}`,
    ';start gcode'
  ];
  return lines.join('\n');
}

function createThumbnailCanvas() {
  // Render once before copying so the preserved WebGL drawing buffer is current.
  renderer.render(scene, camera);
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 120;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function fitsBuildVolume(bounds) {
  const size = bounds.getSize(new THREE.Vector3());
  return size.x <= BUILD_VOLUME.x && size.y <= BUILD_VOLUME.y && size.z <= BUILD_VOLUME.z;
}

function outputFileName(extension) {
  const safeName = (currentFileName || 'model').replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'model';
  return `${safeName}${extension}`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function setState(message, mode) {
  ui.sliceState.classList.remove('working', 'error');
  if (mode) ui.sliceState.classList.add(mode);
  ui.sliceStateText.textContent = message;
}

function showToast(message) {
  ui.toast.textContent = message;
  ui.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), 3200);
}

// ---- GX parameter editor -------------------------------------------------
// Reads an existing .gx file and lets the user change print parameters
// (extruder, temperatures, filament diameter, material) without touching
// the sliced model. The BMP preview and toolpaths stay as they are.
let gxEditState = null;

async function loadGXFile(file) {
  try {
    setState('Loading GX…', 'working');
    setLoadProgress(0, 'Loading GX… 0%');
    const input = await readFileWithProgress(file, 'GX');
    setLoadProgress(null, 'Reading GX parameters…');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bytes = new Uint8Array(input);
    const magic = new TextDecoder().decode(bytes.slice(0, 9));
    if (!magic.startsWith('xgcode')) throw new Error('Not a GX file (missing xgcode header).');
    const view = new DataView(input);
    let gcodeOffset = view.getUint32(20, true);
    if (gcodeOffset <= 58 || gcodeOffset >= bytes.length) gcodeOffset = 14512;
    const gcode = new TextDecoder().decode(bytes.slice(gcodeOffset));
    const params = parseGXParams(gcode, view);
    gxEditState = { fileName: file.name, header: bytes.slice(0, gcodeOffset), gcode, params };
    ui.gxExtruder.value = params.extruder;
    ui.gxNozzleTemp.value = params.nozzleTemp;
    ui.gxFirstLayerTemp.value = params.firstLayerTemp;
    ui.gxBedTemp.value = params.bedTemp;
    ui.gxFilamentDiameter.value = params.filamentDiameter;
    ui.gxMaterial.value = params.material;
    ui.gxEditorTitle.textContent = `Edit parameters · ${file.name}`;
    const info = [
      params.machine ? `Machine: ${params.machine}` : null,
      params.layerHeight ? `Layer height: ${params.layerHeight} mm` : null,
      params.layerCount ? `Layers: ${params.layerCount}` : null,
      params.printTime ? `Print time: ${formatDuration(params.printTime)}` : null,
      `Currently: ${params.extruder === 'T0' ? 'right' : 'left'} extruder (${params.extruder}), nozzle ${params.nozzleTemp} °C, bed ${params.bedTemp} °C, filament ${params.filamentDiameter} mm`
    ].filter(Boolean).join(' · ');
    ui.gxEditorInfo.textContent = info;
    ui.gxEditorFilename.textContent = editedGXFilename(file.name);
    ui.gxEditor.hidden = false;
    ui.gxEditor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setLoadProgress(null, '');
    setState('GX loaded — edit parameters below', '');
    showToast(`GX file loaded: ${file.name}`);
  } catch (error) {
    console.error(error);
    setLoadProgress(null, '');
    setState('Could not load GX file', 'error');
    showToast(error.message || 'Could not read this GX file.');
  }
}

function parseGXParams(gcode, headerView) {
  const comment = (key) => {
    const match = gcode.match(new RegExp(`^;${key}:\\s*(.*)$`, 'mi'));
    return match ? match[1].trim() : '';
  };
  const toolMatch = gcode.match(/^M108\s+T([01])/mi) || gcode.match(/^M104\s+S\d+\s+T([01])/mi);
  const extruder = toolMatch ? `T${toolMatch[1]}` : 'T0';
  const side = extruder === 'T0' ? 'right' : 'left';
  const num = (value, fallback) => {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const m104 = [...gcode.matchAll(new RegExp(`^M104\\s+S(\\d+(?:\\.\\d+)?)\\s+${extruder}`, 'gmi'))]
    .map((match) => Number.parseFloat(match[1])).filter((value) => value > 0);
  const nozzleTemp = num(comment(`${side}_extruder_temperature`), m104.length ? Math.min(...m104) : 210);
  const firstLayerTemp = num(comment(`${side}_extruder_temperature_raft0`), m104.length ? Math.max(...m104) : nozzleTemp);
  const bedMatch = gcode.match(/^M140\s+S(\d+(?:\.\d+)?)/mi);
  const bedTemp = num(comment('platform_temperature'), bedMatch ? Number.parseFloat(bedMatch[1]) : 40);
  const filamentDiameter = num(comment(`filament_diameter${extruder === 'T0' ? 0 : 1}`), 1.75);
  return {
    extruder,
    nozzleTemp,
    firstLayerTemp,
    bedTemp,
    filamentDiameter,
    material: comment(`${side}_extruder_material`) || 'PLA',
    machine: comment('machine_type'),
    layerHeight: comment('layer_height'),
    layerCount: comment('layer_count'),
    printTime: headerView.getUint32(28, true)
  };
}

function editedGXFilename(name) {
  return name.replace(/\.gx$/i, '') + '_edited.gx';
}

function buildEditedGX() {
  const { header, gcode, params } = gxEditState;
  const next = {
    extruder: ui.gxExtruder.value,
    nozzleTemp: Math.round(Number(ui.gxNozzleTemp.value)),
    firstLayerTemp: Math.round(Number(ui.gxFirstLayerTemp.value)),
    bedTemp: Math.round(Number(ui.gxBedTemp.value)),
    filamentDiameter: Number(ui.gxFilamentDiameter.value),
    material: ui.gxMaterial.value.trim() || params.material
  };
  if (!(next.nozzleTemp >= 150 && next.nozzleTemp <= 280)) throw new Error('Nozzle temperature must be between 150 and 280 °C.');
  if (!(next.firstLayerTemp >= 150 && next.firstLayerTemp <= 280)) throw new Error('First layer temperature must be between 150 and 280 °C.');
  if (!(next.bedTemp >= 0 && next.bedTemp <= 130)) throw new Error('Bed temperature must be between 0 and 130 °C.');
  if (!(next.filamentDiameter >= 1 && next.filamentDiameter <= 3.5)) throw new Error('Filament diameter must be between 1 and 3.5 mm.');

  let out = gcode;
  const oldSide = params.extruder === 'T0' ? 'right' : 'left';
  const newSide = next.extruder === 'T0' ? 'right' : 'left';
  const inactive = next.extruder === 'T0' ? 'T1' : 'T0';

  // Extruder switch: rewrite tool references and side-specific comments.
  if (next.extruder !== params.extruder) {
    out = out.replace(/^(M(?:104|108|118|7|6)\b[^\n;]*?)\bT([01])\b/gmi,
      (line, prefix, tool) => `${prefix}T${tool === '0' ? '1' : '0'}`);
    out = out.replace(new RegExp(`^;${oldSide}_extruder_(material|temperature)`, 'gmi'), `;${newSide}_extruder_$1`);
    out = out.replace(new RegExp(`^;filament_diameter${params.extruder === 'T0' ? 0 : 1}:`, 'mi'),
      `;filament_diameter${next.extruder === 'T0' ? 0 : 1}:`);
  }

  // Temperatures in header comments.
  out = out.replace(new RegExp(`^;${newSide}_extruder_temperature:.*$`, 'mi'),
    `;${newSide}_extruder_temperature: ${next.nozzleTemp}`);
  out = out.replace(new RegExp(`^;${newSide}_extruder_temperature_raft0:.*$`, 'mi'),
    `;${newSide}_extruder_temperature_raft0: ${next.firstLayerTemp}`);
  out = out.replace(/^;platform_temperature:.*$/mi, `;platform_temperature: ${next.bedTemp}`);
  out = out.replace(new RegExp(`^;${newSide}_extruder_material:.*$`, 'mi'),
    `;${newSide}_extruder_material: ${next.material}`);
  out = out.replace(new RegExp(`^;filament_diameter${next.extruder === 'T0' ? 0 : 1}:.*$`, 'mi'),
    `;filament_diameter${next.extruder === 'T0' ? 0 : 1}: ${next.filamentDiameter}`);

  // Temperatures in commands. The first M104 for the active tool is the
  // first-layer/raft temperature; later ones use the nozzle temperature.
  let firstM104Seen = false;
  out = out.replace(new RegExp(`^M104\\s+S\\d+(?:\\.\\d+)?\\s+${next.extruder}\\b`, 'gmi'), (line) => {
    const isOff = /^M104\s+S0(?:\.0+)?\b/i.test(line);
    if (isOff) return line;
    if (!firstM104Seen) { firstM104Seen = true; return `M104 S${next.firstLayerTemp} ${next.extruder}`; }
    return `M104 S${next.nozzleTemp} ${next.extruder}`;
  });
  out = out.replace(/^M140\s+S\d+(?:\.\d+)?(\s+T[01])?/gmi, (line, tool) => {
    const isOff = /^M140\s+S0(?:\.0+)?\b/i.test(line);
    return isOff ? line : `M140 S${next.bedTemp}${tool || ' T0'}`;
  });

  // Filament diameter: rescale extrusion so printed volume stays identical.
  if (Math.abs(next.filamentDiameter - params.filamentDiameter) > 0.0001) {
    const factor = (params.filamentDiameter / next.filamentDiameter) ** 2;
    out = out.replace(/^([^\n;]*?)\bE(-?\d*\.?\d+)/gmi, (line, prefix, value) => {
      if (!/^(?:G0|G1|G2|G3)\b/i.test(line.trim())) return line;
      const scaled = Number.parseFloat(value) * factor;
      return `${prefix}E${scaled.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0')}`;
    });
  }

  // Binary header: bed temp at 50, right nozzle temp at 52, left at 54.
  const newHeader = new Uint8Array(header);
  const headerView = new DataView(newHeader.buffer, newHeader.byteOffset, newHeader.byteLength);
  if (newHeader.length >= 58) {
    headerView.setUint16(50, next.bedTemp, true);
    headerView.setUint16(52, next.extruder === 'T0' ? next.nozzleTemp : 0, true);
    headerView.setUint16(54, next.extruder === 'T1' ? next.nozzleTemp : 0, true);
  }

  const gcodeBytes = new TextEncoder().encode(out.endsWith('\n') ? out : `${out}\n`);
  const output = new Uint8Array(newHeader.length + gcodeBytes.length);
  output.set(newHeader, 0);
  output.set(gcodeBytes, newHeader.length);
  return new Blob([output], { type: 'application/octet-stream' });
}

ui.downloadEditedGX.addEventListener('click', () => {
  if (!gxEditState) return;
  try {
    downloadBlob(buildEditedGX(), editedGXFilename(gxEditState.fileName));
    showToast('Edited GX downloaded. Review it in a G-code viewer before printing.');
  } catch (error) {
    showToast(error.message || 'Could not build the edited GX file.');
  }
});
ui.closeGxEditor.addEventListener('click', () => {
  ui.gxEditor.hidden = true;
  gxEditState = null;
});
