#!/usr/bin/env node
/**
 * Image optimizer for CAVERO.
 *
 * - Minifies every committed SVG (site images, product/article/fabric artwork).
 * - Re-encodes committed raster assets (logos) with sharp using strong settings.
 * - Optionally optimizes runtime uploads (receipts / admin product images) in
 *   place. Use `--uploads` for that, since those files are customer data.
 *
 * Usage:
 *   node scripts/optimize-images.mjs            # optimize tracked site assets
 *   node scripts/optimize-images.mjs --dry-run  # report potential savings only
 *   node scripts/optimize-images.mjs --uploads  # also optimize server/public/uploads
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { optimize as optimizeSvg } from 'svgo';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const argv = new Set(process.argv.slice(2));
const dryRun = argv.has('--dry-run');
const includeUploads = argv.has('--uploads');

const SITE_DIRS = [
  path.join(root, 'client', 'public'),
  path.join(root, 'server', 'public', 'images'),
];
const UPLOAD_DIRS = [path.join(root, 'server', 'public', 'uploads')];

const RASTER_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif']);
const SVG_EXTENSIONS = new Set(['.svg']);

const SVGO_CONFIG = {
  multipass: true,
  plugins: ['preset-default'],
};

const stats = { files: 0, optimized: 0, before: 0, after: 0, skipped: 0 };
const uploadLimits = { width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true };

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

async function writeIfSmaller(file, buffer, originalSize) {
  stats.optimized += 1;
  if (dryRun) return;
  const tmp = `${file}.opt-${process.pid}`;
  await fs.writeFile(tmp, buffer);
  await fs.rename(tmp, file);
}

async function optimizeSvgFile(file) {
  const input = await fs.readFile(file, 'utf8');
  const before = Buffer.byteLength(input);
  const { data } = optimizeSvg(input, { ...SVGO_CONFIG, path: file });
  const after = Buffer.byteLength(data);
  stats.before += before;
  stats.after += after;
  stats.files += 1;
  if (after < before) {
    await writeIfSmaller(file, Buffer.from(data), before);
  } else {
    stats.skipped += 1;
  }
}

async function optimizeRasterFile(file, { upload = false } = {}) {
  const ext = path.extname(file).toLowerCase();
  const input = await fs.readFile(file);
  const before = input.length;

  let pipeline = sharp(input, { failOn: 'none' }).rotate();
  if (upload) {
    pipeline = pipeline.resize(uploadLimits);
  }

  let output;
  if (ext === '.png') {
    // Palette PNG is ideal for flat artwork/logos and text-heavy receipts.
    output = await pipeline
      .png({ compressionLevel: 9, palette: true, quality: 90, effort: 10, dither: 1 })
      .toBuffer();
  } else if (ext === '.jpg' || ext === '.jpeg') {
    output = await pipeline.jpeg({ quality: 82, mozjpeg: true, progressive: true }).toBuffer();
  } else if (ext === '.webp') {
    output = await pipeline.webp({ quality: 82, effort: 6 }).toBuffer();
  } else if (ext === '.avif') {
    output = await pipeline.avif({ quality: 55, effort: 6 }).toBuffer();
  } else {
    return;
  }

  stats.before += before;
  stats.after += output.length;
  stats.files += 1;

  if (output.length < before) {
    await writeIfSmaller(file, output, before);
  } else {
    stats.skipped += 1;
  }
}

async function processDirs(dirs, { upload = false } = {}) {
  for (const dir of dirs) {
    let exists = true;
    try {
      await fs.access(dir);
    } catch {
      exists = false;
    }
    if (!exists) continue;

    const files = await walk(dir);
    for (const file of files) {
      const ext = path.extname(file).toLowerCase();
      try {
        if (SVG_EXTENSIONS.has(ext)) {
          if (upload) continue; // keep uploaded SVGs/vendor files untouched
          await optimizeSvgFile(file);
        } else if (RASTER_EXTENSIONS.has(ext)) {
          await optimizeRasterFile(file, { upload });
        }
      } catch (err) {
        console.warn(`  ! skipped ${path.relative(root, file)}: ${err.message}`);
        stats.skipped += 1;
      }
    }
  }
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

await processDirs(SITE_DIRS);
if (includeUploads) {
  await processDirs(UPLOAD_DIRS, { upload: true });
}

const saved = stats.before - stats.after;
const pct = stats.before > 0 ? ((saved / stats.before) * 100).toFixed(1) : '0';
console.log(
  `${dryRun ? '[dry-run] ' : ''}Processed ${stats.files} file(s): ` +
    `${formatBytes(stats.before)} -> ${formatBytes(stats.after)} ` +
    `(${stats.skipped} kept as-is, ${pct}% saved).`
);
