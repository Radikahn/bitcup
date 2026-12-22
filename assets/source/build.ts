// Renders every icon and splash asset from cup.svg and bit.svg: `bun assets/source/build.ts`.
// Rasterizes with macOS's `sips` so no image package is needed.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const assets = join(import.meta.dir, '..');
const work = mkdtempSync(join(tmpdir(), 'bitcup-icons-'));

// Palette from src/ui/theme.ts.
const accent = '#A8420C';
const accentDark = '#F59A62';
const background = '#F6F5F3';

const art = ['cup', 'bit']
  .map((name) => readFileSync(join(import.meta.dir, `${name}.svg`), 'utf8'))
  .map((svg) => svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>')))
  .join('');

type Options = { color: string; fill?: string; scale?: number; viewBox?: string };

function compose({ color, fill, scale = 1, viewBox = '0 0 1024 1024' }: Options) {
  const offset = 512 * (1 - scale);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="${viewBox}">${
    fill ? `<rect width="1024" height="1024" fill="${fill}"/>` : ''
  }<g transform="translate(${offset} ${offset}) scale(${scale})">${art.replaceAll(accent, color)}</g></svg>`;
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

emit('icon.png', { color: accent, fill: background }, false);
// Android masks adaptive icons to a circle of about 61% of the canvas.
emit('android-icon-foreground.png', { color: accent, scale: 0.72 });
emit('android-icon-monochrome.png', { color: '#FFFFFF', scale: 0.72 });
// Cropped to the artwork so `imageWidth` in app.json means the size you see.
const splash = { viewBox: '199 184 644 644' };
emit('splash-icon.png', { ...splash, color: accent });
emit('splash-icon-dark.png', { ...splash, color: accentDark });

mkdirSync(join(assets, 'BitCup.icon', 'Assets'), { recursive: true });
for (const name of ['cup.svg', 'bit.svg']) {
  copyFileSync(join(import.meta.dir, name), join(assets, 'BitCup.icon', 'Assets', name));
}
rmSync(work, { recursive: true, force: true });
