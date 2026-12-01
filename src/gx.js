const GX_HEADER_LENGTH = 58;
const GX_BMP_LENGTH = 14454;
const GX_GCODE_OFFSET = GX_HEADER_LENGTH + GX_BMP_LENGTH;

/**
 * Build the FlashPrint-style 58-byte GX header.
 * Unknown/reserved fields are kept aligned with the supplied Creator Pro 2 sample.
 */
export function buildGXHeader({ printTime = 0, material1Usage = 0, material2Usage = 0, settings }) {
  const buffer = new ArrayBuffer(GX_HEADER_LENGTH);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  bytes.set(new TextEncoder().encode('xgcode 1.0\n'), 0);

  // Common FlashForge GX container offsets: header at 0, BMP at 58, G-code at 14512.
  view.setUint32(16, 58, true);
  view.setUint32(20, GX_GCODE_OFFSET, true);
  view.setUint32(24, GX_GCODE_OFFSET, true);
  view.setUint32(28, Math.max(0, Math.round(printTime)), true);
  view.setUint32(32, Math.max(0, Math.round(material1Usage)), true);
  view.setUint32(36, Math.max(0, Math.round(material2Usage)), true);

  // Fields whose meaning is not fully documented are retained from the provided
  // FlashPrint Creator Pro 2 sample. The known setting fields are updated below.
  view.setUint16(40, 5, true);
  view.setUint16(42, Math.round(settings.layerHeight * 1000), true);
  view.setUint16(44, 0, true);
  view.setUint16(46, settings.wallCount, true);
  view.setUint16(48, settings.printSpeed, true);
  view.setUint16(50, settings.bedTemp, true);
  // GX header stores the right nozzle temperature at 0x34 and left at 0x36.
  view.setUint16(52, settings.extruder === 'T0' ? settings.nozzleTemp : 0, true);
  view.setUint16(54, settings.extruder === 'T1' ? settings.nozzleTemp : 0, true);
  bytes[56] = 1;
  bytes[57] = 1;
  return bytes;
}

/** Convert a canvas to the 80x60, 24-bit BMP used in a GX file. */
export function canvasToGXBitmap(sourceCanvas) {
  const width = 80;
  const height = 60;
  const rowBytes = width * 3;
  const imageBytes = rowBytes * height;
  const output = new Uint8Array(54 + imageBytes);
  const view = new DataView(output.buffer);

  // BITMAPFILEHEADER
  view.setUint8(0, 0x42); // B
  view.setUint8(1, 0x4d); // M
  view.setUint32(2, output.length, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // Positive means bottom-up rows.
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(30, 0, true); // BI_RGB
  view.setUint32(34, imageBytes, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(sourceCanvas, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;

  let destination = 54;
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = 0; x < width; x += 1) {
      const source = (y * width + x) * 4;
      output[destination++] = rgba[source + 2]; // B
      output[destination++] = rgba[source + 1]; // G
      output[destination++] = rgba[source];     // R
    }
  }
  return output;
}

export function createGXBlob({ gcode, thumbnailCanvas, metadata, settings }) {
  const header = buildGXHeader({
    printTime: metadata.printTime,
    material1Usage: metadata.material1Usage,
    material2Usage: metadata.material2Usage,
    settings
  });
  const bitmap = canvasToGXBitmap(thumbnailCanvas);
  const gcodeBytes = new TextEncoder().encode(gcode.endsWith('\n') ? gcode : `${gcode}\n`);
  const output = new Uint8Array(header.length + bitmap.length + gcodeBytes.length);
  output.set(header, 0);
  output.set(bitmap, header.length);
  output.set(gcodeBytes, header.length + bitmap.length);
  return new Blob([output], { type: 'application/octet-stream' });
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
}

export function parseGcodeStats(gcode) {
  const matchNumber = (pattern, fallback = 0) => {
    const match = gcode.match(pattern);
    if (!match) return fallback;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const printTime = matchNumber(/^;TIME:(\d+(?:\.\d+)?)/mi, 0);
  const layerCount = matchNumber(/^;LAYER_COUNT:(\d+)/mi, 0);
  const filamentMeters = matchNumber(/^;Filament used:\s*([\d.]+)\s*m/mi, 0);
  const filamentMillimeters = filamentMeters * 1000;
  const filamentVolume = filamentMillimeters * Math.PI * Math.pow(1.75 / 2, 2);
  return { printTime, layerCount, filamentMillimeters, filamentVolume };
}
