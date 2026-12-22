# Syncing Upstream Changes from `earendil-works/pi`

`pi-vscode` is deliberately architected so that **zero patches are applied to Pi's source code**. All communication goes through Pi's official `--mode rpc` JSONL protocol and standard `~/.pi/agent` configuration files.

This makes pulling new Pi updates trivial.

## Option 1: Sync Latest Release from npm (Recommended)

```bash
npm run sync-pi
```

What this does:
1. Removes any `vendor/pi-runtime` GitHub override.
2. Fetches the latest `@earendil-works/pi-coding-agent` version from npm and updates `package.json`.
3. Runs `npm install --ignore-scripts`.
4. Runs `npm run check-pi-compat`, which spawns the newly bundled Pi in `--mode rpc --no-session` and verifies core RPC commands (`get_state`, `get_available_models`, `get_available_thinking_levels`, `get_commands`, `get_session_stats`, `get_messages`).

## Option 2: Pull & Build Directly from GitHub (`earendil-works/pi`)

Want unreleased features or fixes straight from `https://github.com/earendil-works/pi`?

```bash
# Latest main branch
npm run sync-pi -- --source github --ref main

# Specific tag or branch
npm run sync-pi -- --source github --ref v1.12.0
```

What this does:
1. Shallow-clones `https://github.com/earendil-works/pi.git` at the requested ref.
2. Installs dependencies and builds `packages/coding-agent`.
3. Stages `dist/bundle/` + `package.json` + `upstream-sync.json` into `vendor/pi-runtime/`.
4. `src/pi/runtimeResolver.ts` automatically prefers `vendor/pi-runtime/` over `node_modules/@earendil-works/pi-coding-agent/` when present.
5. Runs `npm run check-pi-compat` against the freshly built GitHub bundle.

To revert from a GitHub build back to the npm package:

```bash
npm run sync-pi -- --clean-vendor
```

## Protocol Compatibility Verification

Run the live smoke test at any time:

```bash
npm run check-pi-compat
```

If upstream Pi adds new RPC commands, events, or settings fields:
- Update `src/pi/types.ts` and `src/pi/rpcClient.ts` for any new RPC methods/events you want to expose in the UI.
- Existing settings in `settings.json`, `models.json`, and `mcp.json` are always merged non-destructively (unknown upstream fields are preserved automatically).
