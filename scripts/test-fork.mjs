#!/usr/bin/env node
// npm run test:fork — start scripts/fork-proxy.mjs, run the Foundry fork tests against live Atlantic, stop the proxy.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.FORK_PROXY_PORT ?? '8546';
const url = `http://127.0.0.1:${port}`;
const proxy = spawn(process.execPath, [path.join(ROOT, 'scripts', 'fork-proxy.mjs'), port], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, fail) => { proxy.stdout.once('data', ok); proxy.once('exit', () => fail(new Error('proxy exited'))); });

const head = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) })).json();
const block = String(Number(head.result));
console.log(`forking Atlantic at block ${block}`);
const r = spawnSync('forge', ['test', '--match-contract', 'Fork', '--fork-url', url, '--fork-block-number', block, '-vv'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
proxy.kill();
process.exit(r.status ?? 1);
