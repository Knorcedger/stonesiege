import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

const web = join(import.meta.dirname, '..');

describe('web app manifest', () => {
  const manifest = JSON.parse(
    readFileSync(join(web, 'public/manifest.webmanifest'), 'utf8'),
  ) as { display: string; icons: { src: string; sizes: string }[] };

  it('is linked from the page', () => {
    const html = readFileSync(join(web, 'index.html'), 'utf8');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(manifest.display).toBe('standalone');
  });

  it('ships every icon at its declared size, including the two browsers require', () => {
    for (const icon of manifest.icons) {
      const png = PNG.sync.read(readFileSync(join(web, 'public', icon.src)));
      expect(`${png.width}x${png.height}`).toBe(icon.sizes);
    }
    const sizes = manifest.icons.map((icon) => icon.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  });
});
