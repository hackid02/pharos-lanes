#!/usr/bin/env node
// JSON-RPC proxy that lets Foundry (forge --fork-url / anvil --fork-url) fork Pharos Atlantic.
// Foundry pins state with EIP-1898 block objects ({"blockHash": "0x…"}); the Atlantic RPC only accepts block
// numbers/tags and answers "PARAM_VERIFY_ERROR: failed to parse block hash or number". The proxy rewrites
// {"blockHash"} / {"blockNumber"} params into a hex block number (hash → number via eth_getBlockByHash, cached).
//   node scripts/fork-proxy.mjs [port=8546] [upstream=https://atlantic.dplabs-internal.com]
//   forge test --match-contract Fork --fork-url http://127.0.0.1:8546 --fork-block-number <n>
//   npm run test:fork        (starts the proxy, runs the fork tests, stops it)
import http from 'node:http';

const port = Number(process.argv[2] ?? process.env.FORK_PROXY_PORT ?? 8546);
const upstream = process.argv[3] ?? process.env.PHAROS_RPC_URL ?? 'https://atlantic.dplabs-internal.com';
const hashToNumber = new Map();

async function rpc(method, params) {
  const r = await fetch(upstream, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return r.json();
}

async function fixParam(p) {
  if (p && typeof p === 'object' && !Array.isArray(p)) {
    if (typeof p.blockHash === 'string' && Object.keys(p).every(k => k === 'blockHash' || k === 'requireCanonical')) {
      if (!hashToNumber.has(p.blockHash)) {
        const b = await rpc('eth_getBlockByHash', [p.blockHash, false]);
        if (!b.result?.number) throw new Error(`unknown block hash ${p.blockHash}`);
        hashToNumber.set(p.blockHash, b.result.number);
      }
      return hashToNumber.get(p.blockHash);
    }
    if (typeof p.blockNumber === 'string' && Object.keys(p).length === 1) return p.blockNumber;
  }
  return p;
}

async function handle(req) {
  if (Array.isArray(req.params)) req.params = await Promise.all(req.params.map(fixParam));
  const r = await fetch(upstream, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) });
  return r.json();
}

http.createServer(async (req, res) => {
  let body = '';
  req.on('data', c => (body += c));
  req.on('end', async () => {
    try {
      const msg = JSON.parse(body);
      const out = Array.isArray(msg) ? await Promise.all(msg.map(handle)) : await handle(msg);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: String(e.message ?? e) } }));
    }
  });
}).listen(port, '127.0.0.1', () => console.log(`fork-proxy: http://127.0.0.1:${port} → ${upstream}`));
