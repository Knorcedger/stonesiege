import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import {
  mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

/**
 * Initial limits measured from the 2026-08-18 production build with roughly
 * 30% headroom. Change them only for an intentional, reviewed bundle increase.
 *
 * 2026-12-25: totals raised by about 10%. Main had used 96% of them, and the
 * combat, terrain, villager and campaign fixes added 4%. The per-file limits
 * stay: campaign scripts moved to a file of their own instead.
 */
export const BUNDLE_BUDGET = Object.freeze({
  totalRawBytes: 1_650_000,
  totalGzipBytes: 470_000,
  largestRawBytes: 600_000,
  largestGzipBytes: 150_000,
});

function javascriptFiles(dir) {
  const out = [];
  const visit = (current) => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      const stat = statSync(path);
      if (stat.isDirectory()) visit(path);
      else if (name.endsWith('.js')) out.push(path);
    }
  };
  visit(dir);
  return out;
}

// `import(` is left out: a file loaded on demand runs after its importer, so it cannot loop.
const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*(["'])(\.{1,2}\/[^"'\n]+\.js)\1/g;

function staticImports(path, source) {
  return [...source.matchAll(STATIC_IMPORT)].map((match) => resolve(dirname(path), match[2]));
}

/**
 * Finds chunks that statically import each other. Code in such a loop can run before the
 * chunk it depends on, which leaves the game at the start error screen.
 */
export function importLoops(dir) {
  const root = resolve(dir);
  const files = javascriptFiles(root);
  const imports = new Map(files.map((path) => (
    [path, staticImports(path, readFileSync(path, 'utf8')).filter((target) => files.includes(target))]
  )));
  const loops = [];
  const done = new Set();
  const visit = (path, trail) => {
    const start = trail.indexOf(path);
    if (start >= 0) {
      loops.push([...trail.slice(start), path].map((file) => relative(root, file)));
      return;
    }
    if (done.has(path)) return;
    for (const target of imports.get(path)) visit(target, [...trail, path]);
    done.add(path);
  };
  for (const path of files) visit(path, []);
  return loops;
}

export function inspectBundle(dir) {
  const root = resolve(dir);
  const chunks = javascriptFiles(root).map((path) => {
    const bytes = readFileSync(path);
    return {
      path: relative(root, path),
      rawBytes: bytes.length,
      gzipBytes: gzipSync(bytes, { level: 9 }).length,
    };
  });
  if (chunks.length === 0) throw new Error(`No JavaScript chunks found in ${root}. Run npm run build first.`);
  const largestRaw = [...chunks].sort((a, b) => b.rawBytes - a.rawBytes)[0];
  const largestGzip = [...chunks].sort((a, b) => b.gzipBytes - a.gzipBytes)[0];
  return {
    chunks,
    totalRawBytes: chunks.reduce((sum, chunk) => sum + chunk.rawBytes, 0),
    totalGzipBytes: chunks.reduce((sum, chunk) => sum + chunk.gzipBytes, 0),
    largestRaw,
    largestGzip,
  };
}

export function budgetViolations(report, budget = BUNDLE_BUDGET) {
  const checks = [
    ['Total raw JavaScript', report.totalRawBytes, budget.totalRawBytes],
    ['Total gzip JavaScript', report.totalGzipBytes, budget.totalGzipBytes],
    [`Largest raw chunk (${report.largestRaw.path})`, report.largestRaw.rawBytes, budget.largestRawBytes],
    [`Largest gzip chunk (${report.largestGzip.path})`, report.largestGzip.gzipBytes, budget.largestGzipBytes],
  ];
  return checks
    .filter(([, actual, limit]) => actual > limit)
    .map(([label, actual, limit]) => `${label}: ${formatBytes(actual)} exceeds ${formatBytes(limit)}`);
}

function formatBytes(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function printReport(report, budget) {
  console.log(`Bundle budget: ${report.chunks.length} JavaScript chunks`);
  console.log(`  total:   ${formatBytes(report.totalRawBytes)} raw / ${formatBytes(report.totalGzipBytes)} gzip`);
  console.log(`  largest: ${report.largestRaw.path} — ${formatBytes(report.largestRaw.rawBytes)} raw`);
  console.log(`  largest: ${report.largestGzip.path} — ${formatBytes(report.largestGzip.gzipBytes)} gzip`);
  console.log(`  limits:  ${formatBytes(budget.totalRawBytes)} raw total / ${formatBytes(budget.totalGzipBytes)} gzip total`);
}

function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), 'stonesiege-bundle-budget-'));
  try {
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'small.js'), 'export const small = 1;\n');
    writeFileSync(join(dir, 'assets', 'large.js'), `export const large = "${'x'.repeat(256)}";\n`);
    writeFileSync(join(dir, 'assets', 'ignored.css'), 'not javascript');
    const report = inspectBundle(dir);
    assert.equal(report.chunks.length, 2);
    assert.equal(report.largestRaw.path, 'assets/large.js');
    assert.equal(budgetViolations(report, {
      totalRawBytes: report.totalRawBytes,
      totalGzipBytes: report.totalGzipBytes,
      largestRawBytes: report.largestRaw.rawBytes,
      largestGzipBytes: report.largestGzip.gzipBytes,
    }).length, 0);
    assert.match(budgetViolations(report, {
      totalRawBytes: report.totalRawBytes - 1,
      totalGzipBytes: Number.MAX_SAFE_INTEGER,
      largestRawBytes: Number.MAX_SAFE_INTEGER,
      largestGzipBytes: Number.MAX_SAFE_INTEGER,
    })[0], /Total raw JavaScript/);
    // A dynamic import back to the importer is fine; a static one is a loop.
    writeFileSync(join(dir, 'assets', 'small.js'), 'import{large}from"./large.js";export const small=large;\n');
    writeFileSync(join(dir, 'assets', 'large.js'), 'export const large=()=>import("./small.js");\n');
    assert.deepEqual(importLoops(dir), []);
    writeFileSync(join(dir, 'assets', 'large.js'), 'import"./small.js";export const large=1;\n');
    assert.deepEqual(importLoops(dir), [['assets/large.js', 'assets/small.js', 'assets/large.js']]);
    console.log('Bundle-budget self-test passed.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    try {
      const report = inspectBundle(resolve('dist'));
      printReport(report, BUNDLE_BUDGET);
      const violations = budgetViolations(report);
      const loops = importLoops(resolve('dist'));
      if (loops.length > 0) {
        for (const loop of loops) console.error(`IMPORT LOOP ${loop.join(' -> ')}`);
        console.error('These files can run in the wrong order and stop the game from starting. Fix the code splitting groups in vite.config.ts.');
        process.exitCode = 1;
      }
      if (violations.length > 0) {
        for (const violation of violations) console.error(`BUDGET ${violation}`);
        console.error('Review the bundle change. If it is intentional, update BUNDLE_BUDGET with the rationale in the pull request.');
        process.exitCode = 1;
      } else {
        console.log('Bundle budget passed.');
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
