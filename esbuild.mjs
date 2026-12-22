import * as esbuild from 'esbuild';
import * as fs from 'fs';
import * as path from 'path';

const isWatch = process.argv.includes('--watch');
const isProd = process.argv.includes('--production');

/**
 * Copies any runtime assets needed when packaging the extension cleanly.
 * Note: @earendil-works/pi-coding-agent lives in node_modules (or vendor/pi-runtime when
 * synced directly from GitHub) and is resolved at runtime by runtimeResolver.ts.
 */
function ensureDistDir() {
  fs.mkdirSync(path.resolve('dist'), { recursive: true });
}

/** @type {import('esbuild').BuildOptions} */
const buildOptions = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  sourcemap: !isProd,
  minify: isProd,
  logLevel: 'info',
};

ensureDistDir();

if (isWatch) {
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();
  console.log('[esbuild] watching extension host...');
} else {
  await esbuild.build(buildOptions);
}
