import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const publicDirectory = new URL('../public/', import.meta.url);
const sourceDirectory = new URL('../src/', import.meta.url);
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function sourceFiles(directory: URL): readonly URL[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = new URL(entry.isDirectory() ? `${entry.name}/` : entry.name, directory);
    if (entry.isDirectory()) return sourceFiles(child);
    return /\.tsx?$/.test(entry.name) ? [child] : [];
  });
}

/** Every absolute asset URL the shipped app asks the web server for. */
function referencedAssetPaths(): readonly string[] {
  const documents = [indexHtml, ...sourceFiles(sourceDirectory).map((file) => readFileSync(file, 'utf8'))];
  const paths = new Set<string>();
  for (const document of documents) {
    for (const [, assetPath] of document.matchAll(/["'](\/[\w./-]+\.(?:png|svg|ico|webp))["']/gu)) {
      paths.add(assetPath);
    }
  }
  return [...paths].sort();
}

describe('web document identity', () => {
  it('gives the browser tab a product title and a resolvable icon', () => {
    expect(indexHtml).toMatch(/<title>TIDE<\/title>/);
    const icon = indexHtml.match(/<link rel="icon" href="([^"]+)"/u)?.[1];
    expect(icon).toBeDefined();
    const bytes = readFileSync(new URL(`.${icon}`, publicDirectory));
    expect(bytes.subarray(0, PNG_SIGNATURE.length)).toEqual(PNG_SIGNATURE);
  });

  // nginx serves this SPA with `try_files $uri $uri/ /index.html`, so a brand
  // file that is referenced but not shipped comes back as the HTML document
  // with a 200 — a broken image, never a 404 anyone would notice.
  it('ships every asset the document and the app reference by absolute path', () => {
    const referenced = referencedAssetPaths();
    expect(referenced).toContain('/brand/tide-logo.png');
    expect(referenced).toContain('/brand/tide-mark.png');
    for (const assetPath of referenced) {
      expect(statSync(new URL(`.${assetPath}`, publicDirectory)).size).toBeGreaterThan(0);
    }
  });
});
