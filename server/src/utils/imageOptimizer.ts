import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { logger } from './logger.js';

const MAX_DIMENSION = 2000;
const OPTIMIZABLE = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export async function optimizeUploadedImage(filePath: string): Promise<void> {
  const ext = path.extname(filePath).toLowerCase();
  if (!OPTIMIZABLE.has(ext)) return;

  try {
    const input = await fs.readFile(filePath);
    const pipeline = sharp(input, { failOn: 'none' })
      .rotate()
      .resize({
        width: MAX_DIMENSION,
        height: MAX_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      });

    let output: Buffer;
    if (ext === '.png') {
      output = await pipeline
        .png({ compressionLevel: 9, palette: true, quality: 85, effort: 10, dither: 1 })
        .toBuffer();
    } else if (ext === '.webp') {
      output = await pipeline.webp({ quality: 82, effort: 6 }).toBuffer();
    } else {
      output = await pipeline.jpeg({ quality: 82, mozjpeg: true, progressive: true }).toBuffer();
    }

    if (output.length >= input.length) return;

    const tmp = `${filePath}.opt-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmp, output);
    await fs.rename(tmp, filePath);
    logger.info('image optimized', {
      file: path.basename(filePath),
      before: input.length,
      after: output.length,
    });
  } catch (err) {
    logger.warn('image optimization skipped', {
      file: path.basename(filePath),
      error: (err as Error).message,
    });
  }
}
