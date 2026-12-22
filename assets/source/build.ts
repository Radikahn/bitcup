// Renders every icon and splash asset from the SVG layers beside it: `bun assets/source/build.ts`.
// Rasterizes with macOS's `sips` so no image package is needed.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

import { hsvToHex } from '../../src/ui/color';

const assets = join(import.meta.dir, '..');
const work = mkdtempSync(join(tmpdir(), 'bitcup-icons-'));

// Every layer is drawn in this colour in its source file; icon.json and the palettes below recolour it.
const ink = '#A8420C';
const background = '#F8F1E3';

// Back to front, as in icon.json.
const layers = ['handle', 'mouth', 'liquid-light', 'liquid', 'cup', 'bits-light', 'bits-mid', 'bits'] as const;
type Palette = Partial<Record<(typeof layers)[number], string>>;
const shades = (full: string, mid: string, pale: string): Palette => ({
  handle: full,
  cup: full,
  bits: full,
  'bits-mid': mid,
  'bits-light': pale,
  liquid: mid,
  'liquid-light': pale,
});
const light: Palette = { ...shades(ink, '#C9652B', '#E9A070'), mouth: '#FDF1E2' };
const dark: Palette = { ...shades('#F59A62', '#C5763F', '#8A4E2C'), mouth: '#3A1D0C' };
// Android tints this by its alpha alone, so the mouth stays a hole.
const mono = shades('#FFFFFF', '#FFFFFF', '#FFFFFF');

const art = Object.fromEntries(
  layers.map((name) => {
    const svg = readFileSync(join(import.meta.dir, `${name}.svg`), 'utf8');
    return [name, svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'))];
  }),
);

type Options = { palette: Palette; fill?: string; scale?: number; viewBox?: string };

function compose({ palette, fill, scale = 1, viewBox = '0 0 1024 1024' }: Options) {
  const offset = 512 * (1 - scale);
  const drawing = layers.map((name) => (palette[name] ? art[name].replaceAll(ink, palette[name]) : '')).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="${viewBox}">${
    fill ? `<rect width="1024" height="1024" fill="${fill}"/>` : ''
  }<g transform="translate(${offset} ${offset}) scale(${scale})">${drawing}</g></svg>`;
}

function rasterize(svg: string) {
  const source = join(work, 'in.svg');
  const output = join(work, 'out.bmp');
  writeFileSync(source, svg);
  const result = Bun.spawnSync(['sips', '-s', 'format', 'bmp', source, '--out', output]);
  if (!result.success) throw new Error(result.stderr.toString());
  return readFileSync(output);
}

function chunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** App Store Connect rejects an icon with an alpha channel, so opaque images are written as RGB. */
function toPng(bmp: Buffer, alpha: boolean) {
  const start = bmp.readUInt32LE(10);
  const width = bmp.readInt32LE(18);
  const height = bmp.readInt32LE(22);
  if (bmp.readUInt16LE(28) !== 32) throw new Error('expected a 32-bit bitmap from sips');
  // BI_BITFIELDS: the header says which byte of each pixel holds which channel.
  const shifts = [54, 58, 62, 66].map((at) => Math.log2(bmp.readUInt32LE(at) & -bmp.readUInt32LE(at)) / 8);
  const channels = alpha ? 4 : 3;
  const rows = Math.abs(height);
  const raw = Buffer.alloc(rows * (width * channels + 1));
  for (let y = 0; y < rows; y++) {
    const line = height < 0 ? y : rows - 1 - y;
    for (let x = 0; x < width; x++) {
      const pixel = start + (line * width + x) * 4;
      const target = y * (width * channels + 1) + 1 + x * channels;
      for (let c = 0; c < channels; c++) raw[target + c] = bmp[pixel + shifts[c]];
    }
  }
  return encode(raw, width, rows, alpha);
}

/** `raw` has one filter byte before each row, as PNG wants it. */
function encode(raw: Buffer, width: number, rows: number, alpha: boolean) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows, 4);
  header.set([8, alpha ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('sRGB', Buffer.from([0])),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function emit(name: string, options: Options, alpha = true) {
  writeFileSync(join(assets, 'images', name), toPng(rasterize(compose(options)), alpha));
  console.log(`assets/images/${name}`);
}

emit('icon.png', { palette: light, fill: background }, false);
// Android masks adaptive icons to a circle of about 61% of the canvas.
emit('android-icon-foreground.png', { palette: light, scale: 0.68 });
emit('android-icon-monochrome.png', { palette: mono, scale: 0.68 });
// Cropped to the artwork so `imageWidth` in app.json means the size you see.
const splash = { viewBox: '98 91 800 800' };
emit('splash-icon.png', { ...splash, palette: light });
emit('splash-icon-dark.png', { ...splash, palette: dark });

/**
 * The colour wheel in Settings: hue around it, saturation outwards, full brightness. The app darkens it
 * with a black layer, which is exactly what lowering the brightness does.
 */
function wheel(size: number) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(size * stride);
  const middle = size / 2;
  for (let y = 0; y < size; y++) {
    // Neighbours are nearly equal, so storing differences from the left makes the file far smaller.
    raw[y * stride] = 1;
    const left = [0, 0, 0, 0];
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - middle;
      const dy = y + 0.5 - middle;
      const distance = Math.hypot(dx, dy);
      const hue = (Math.atan2(dy, dx) * 180) / Math.PI + 360;
      const hex = hsvToHex({ h: hue % 360, s: Math.min(1, distance / middle), v: 1 });
      const alpha = Math.round(255 * Math.min(1, Math.max(0, middle - distance)));
      const pixel = alpha ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(alpha) : [0, 0, 0, 0];
      for (let c = 0; c < 4; c++) raw[y * stride + 1 + x * 4 + c] = pixel[c] - left[c];
      left.splice(0, 4, ...pixel);
    }
  }
  return encode(raw, size, size, true);
}
writeFileSync(join(assets, 'images', 'color-wheel.png'), wheel(720));
console.log('assets/images/color-wheel.png');

mkdirSync(join(assets, 'BitCup.icon', 'Assets'), { recursive: true });
for (const name of layers) {
  copyFileSync(join(import.meta.dir, `${name}.svg`), join(assets, 'BitCup.icon', 'Assets', `${name}.svg`));
}
rmSync(work, { recursive: true, force: true });
