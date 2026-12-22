#!/usr/bin/env node
/**
 * Sync bundled Pi runtime from npm (@earendil-works/pi-coding-agent) or directly
 * from https://github.com/earendil-works/pi (main, tag, or commit SHA).
 *
 * Usage:
 *   npm run sync-pi                                 # Update to latest npm release
 *   npm run sync-pi -- --source github              # Pull & build main from GitHub
 *   npm run sync-pi -- --source github --ref v1.12.0
 *   npm run sync-pi -- --clean-vendor               # Remove vendor/pi-runtime override
 */

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');
const VENDOR_DIR = path.join(ROOT, 'vendor', 'pi-runtime');
const TMP_CLONE = path.join(ROOT, 'vendor', 'pi-source-tmp');
const UPSTREAM_REPO = 'https://github.com/earendil-works/pi.git';

function parseArgs(argv) {
  const opts = { source: 'npm', ref: 'main', cleanVendor: false, skipCheck: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--source' && argv[i + 1]) {
      opts.source = argv[++i];
    } else if (a === '--ref' && argv[i + 1]) {
      opts.ref = argv[++i];
    } else if (a === '--clean-vendor') {
      opts.cleanVendor = true;
    } else if (a === '--skip-check') {
      opts.skipCheck = true;
    }
  }
  return opts;
}

function run(cmd, args, cwd = ROOT) {
  console.log(`\n$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}

function runCapture(cmd, args, cwd = ROOT) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8' }).trim();
}

function cleanVendor() {
  if (fs.existsSync(VENDOR_DIR)) {
    fs.rmSync(VENDOR_DIR, { recursive: true, force: true });
    console.log('Removed vendor/pi-runtime override.');
  }
}

function syncFromNpm() {
  cleanVendor();
  const latest = runCapture('npm', ['view', '@earendil-works/pi-coding-agent', 'version']);
  console.log(`Latest @earendil-works/pi-coding-agent on npm: v${latest}`);

  const pkgPath = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  pkg.dependencies['@earendil-works/pi-coding-agent'] = `^${latest}`;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

  run('npm', ['install', '--ignore-scripts']);
  console.log(`Synced bundled Pi runtime to npm v${latest}.`);
}

function syncFromGithub(ref) {
  if (fs.existsSync(TMP_CLONE)) {
    fs.rmSync(TMP_CLONE, { recursive: true, force: true });
  }
  fs.mkdirSync(path.dirname(TMP_CLONE), { recursive: true });

  console.log(`Cloning ${UPSTREAM_REPO} (ref: ${ref})...`);
  run('git', ['clone', '--depth', '1', '--branch', ref, UPSTREAM_REPO, TMP_CLONE]);

  const commitSha = runCapture('git', ['rev-parse', 'HEAD'], TMP_CLONE);
  console.log(`Checked out earendil-works/pi @ ${commitSha}`);

  console.log('Installing & building upstream Pi coding-agent...');
  run('npm', ['install', '--ignore-scripts'], TMP_CLONE);
  run('npm', ['run', 'build'], TMP_CLONE);

  const codingAgentDir = path.join(TMP_CLONE, 'packages', 'coding-agent');
  const bundleDir = path.join(codingAgentDir, 'dist', 'bundle');
  if (!fs.existsSync(path.join(bundleDir, 'cli.js'))) {
    throw new Error(`Expected built bundle at ${bundleDir}/cli.js but it was not produced.`);
  }

  cleanVendor();
  fs.mkdirSync(path.join(VENDOR_DIR, 'dist'), { recursive: true });
  fs.cpSync(bundleDir, path.join(VENDOR_DIR, 'dist', 'bundle'), { recursive: true });

  const upstreamPkg = JSON.parse(fs.readFileSync(path.join(codingAgentDir, 'package.json'), 'utf8'));
  fs.copyFileSync(path.join(codingAgentDir, 'package.json'), path.join(VENDOR_DIR, 'package.json'));
  fs.writeFileSync(
    path.join(VENDOR_DIR, 'upstream-sync.json'),
    JSON.stringify(
      {
        repo: UPSTREAM_REPO,
        ref,
        commitSha,
        version: `${upstreamPkg.version}+git.${commitSha.slice(0, 7)}`,
        syncedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );

  fs.rmSync(TMP_CLONE, { recursive: true, force: true });
  console.log(`Staged GitHub upstream Pi runtime in vendor/pi-runtime (${commitSha.slice(0, 7)}).`);
}

const opts = parseArgs(process.argv.slice(2));

if (opts.cleanVendor) {
  cleanVendor();
} else if (opts.source === 'github') {
  syncFromGithub(opts.ref);
} else if (opts.source === 'npm') {
  syncFromNpm();
} else {
  console.error(`Unknown --source "${opts.source}". Expected "npm" or "github".`);
  process.exit(1);
}

if (!opts.skipCheck) {
  console.log('\nRunning RPC protocol compatibility smoke test...');
  run('node', ['scripts/check-rpc-compat.mjs']);
}
