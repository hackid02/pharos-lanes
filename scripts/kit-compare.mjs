#!/usr/bin/env node
// Side-by-side: the starter kit's Track 2 SponsoredPreflightGuard vs the pharos-lanes/kit drop-in, same inputs,
// same live chain. Both only SIGN (dry run); nothing is broadcast. Writes evidence/kit-guard-compare.md.
//   node scripts/kit-compare.mjs --kit ../pharos-ref/starter-kit
// Needs the kit installed (npm install in the kit) and its .env with PRIVATE_KEY_A/B/C (keys stay local).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const kitDir = path.resolve(args[args.indexOf('--kit') + 1] ?? '../pharos-ref/starter-kit');
const imp = p => import(pathToFileURL(path.join(kitDir, p)).href);

const { loadKitConfig, createAtlanticRpc, loadAccountWallet } = await imp('lib/env_and_rpc.mjs');
const { SponsoredPreflightGuard: KitGuard } = await imp('tracks/02-preflight-guard/preflight_guard.mjs');
const { SponsoredPreflightGuard: LanesGuard } = await import(pathToFileURL(path.join(ROOT, 'dist', 'kit.js')).href);
const { formatEther } = await import('ethers');

const config = await loadKitConfig();
const rpc = createAtlanticRpc(config);
const W = { A: loadAccountWallet('A').wallet, B: loadAccountWallet('B').wallet, C: loadAccountWallet('C').wallet };
const CS = config.contracts.challengeSponsor;
const APP = config.contracts.referenceApp;
const HOT = '0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA';
const run = n => '0xa444f5e9' + n.toString(16).padStart(64, '0');

const scenarios = [
  ['A run(1) via ChallengeSponsor (happy path)', 'A', { payer: CS, to: APP, data: run(1), value: 0n }],
  ['A run(0): target reverts (ZeroInput)', 'A', { payer: CS, to: APP, data: run(0), value: 0n }],
  ['C run(1): zero budget, sponsor declines', 'C', { payer: CS, to: APP, data: run(1), value: 0n }],
  ['B run(1): control sender', 'B', { payer: CS, to: APP, data: run(1), value: 0n }],
  ['A via HotSlotSponsor (not a funded payer)', 'A', { payer: HOT, to: APP, data: run(1), value: 0n }],
];

const show = r => r.approved ? 'approved, signed' : `refused: ${r.reason}`;
const reserve = r => r.approved ? `${formatEther(r.gasPlan.upfrontReserveWei)} PROS (${r.gasPlan.gasLimit} gas × ${Number(r.gasPlan.maxFeePerGas) / 1e9} gwei)` : '—';
const rows = [];
const kit = new KitGuard(rpc, config);
const lanes = new LanesGuard(rpc, config); // same constructor, same rpc object
for (const [name, who, tx] of scenarios) {
  process.stderr.write(`▶ ${name}\n`);
  let k, l;
  try { k = await kit.validateAndSign(W[who], tx); } catch (e) { k = { approved: false, reason: `THREW: ${(e.shortMessage || e.message).slice(0, 80)}` }; }
  try { l = await lanes.validateAndSign(W[who], tx); } catch (e) { l = { approved: false, reason: `THREW: ${(e.shortMessage || e.message).slice(0, 80)}` }; }
  rows.push({ name, kit: k, lanes: l });
  process.stderr.write(`   kit:   ${show(k)}\n   lanes: ${show(l)}${l.detail ? `\n          ${l.detail.slice(0, 160)}` : ''}\n`);
}
// Root cause of the kit guard's SPONSORED_ESTIMATE_FAILED: the estimate without vs with the sponsor's gas ceiling.
const { sizeSponsoredGas } = await imp('lib/gas_sizer.mjs');
const preview = { from: W.A.address, ...scenarios[0][2] };
const noCeil = await sizeSponsoredGas(rpc, preview, config);
const ceil = {
  without: noCeil.estimatedGas === null ? `fails (${String(noCeil.estimationError?.shortMessage || noCeil.estimationError?.message).slice(0, 60)})` : String(noCeil.estimatedGas),
  with: await sizeSponsoredGas(rpc, { ...preview, estimateGasCeiling: 300_000n }, config),
};
// Drop-in proof: the kit's own Track 3 agent loop, with ONLY its guard import changed, dry run as A.
const loopSrc = fs.readFileSync(path.join(kitDir, 'tracks/03-gasless-agent/gasless_agent_loop.mjs'), 'utf8');
const swapped = loopSrc.replace("from '../02-preflight-guard/preflight_guard.mjs'", `from '${pathToFileURL(path.join(ROOT, 'dist', 'kit.js')).href}'`);
if (swapped === loopSrc) throw new Error('kit agent loop import not found: kit layout changed?');
const loopFile = path.join(os.tmpdir(), `lanes-agent-loop-${process.pid}.mjs`);
fs.writeFileSync(loopFile, swapped);
const { runGaslessAgentAction } = await import(pathToFileURL(loopFile).href);
const agent = {};
for (const [who, data] of [['A', run(1)], ['A', run(0)], ['C', run(1)]]) {
  const r = await runGaslessAgentAction({ rpc, config, agentWallet: W[who], payer: CS, to: APP, data, broadcast: false });
  agent[`${who} ${data === run(0) ? 'run(0)' : 'run(1)'}`] = r.stage + (r.reason ? ` (${r.reason})` : '');
}
fs.unlinkSync(loopFile);
const block = await rpc.provider.getBlockNumber();
rpc.destroy?.();

const esc = s => String(s).replace(/\|/g, '\\|');
const md = [
  '### Kit guard vs `pharos-lanes/kit`: same call, same chain',
  '',
  `Block ≈ ${block} · Pharos Atlantic. Each row runs the starter kit's \`tracks/02-preflight-guard\` \`SponsoredPreflightGuard\` and the Lanes drop-in on identical inputs (\`new Guard(rpc, config)\`, \`validateAndSign(wallet, tx)\`). Both are dry runs: they sign, **nothing is broadcast**. Reproduce: \`node scripts/kit-compare.mjs --kit <starter-kit>\`.`,
  '',
  '| Scenario | Kit guard | Lanes drop-in | Quota reserved (kit) | Quota reserved (Lanes) |',
  '|---|---|---|---|---|',
  ...rows.map(r => `| ${r.name} | ${esc(show(r.kit))} | ${esc(show(r.lanes))} | ${reserve(r.kit)} | ${reserve(r.lanes)} |`),
  '',
  '**Lanes reasons, in detail**',
  '',
  ...rows.filter(r => !r.lanes.approved).map(r => `- *${r.name}*: \`${r.lanes.reason}\`: ${esc(r.lanes.detail ?? '')}`),
  '',
  "**Drop-in check: the kit's Track 3 agent loop with one import changed**",
  '',
  "`tracks/03-gasless-agent/gasless_agent_loop.mjs` run unmodified except `import { SponsoredPreflightGuard } from 'pharos-lanes/kit'` (dry run, `broadcast: false`):",
  '',
  ...Object.entries(agent).map(([k, v]) => `- ${k}: \`${v}\``),
  '',
  '**Why the kit guard refuses the happy path**',
  '',
  `The guard calls \`sizeSponsoredGas()\` without \`estimateGasCeiling\`, so \`eth_estimateGas\` runs at the node's default gas ceiling; ChallengeSponsor declines any gasLimit above ${'300000'} (GasLimitTooHigh), the sponsored estimate reverts, and the guard returns \`SPONSORED_ESTIMATE_FAILED\` for every call. The kit's own \`lib/sponsored_step.mjs\` passes the ceiling; the Track 2 guard does not. Measured just now on the same RPC:`,
  '',
  `- without ceiling: estimate **${ceil.without}**`,
  `- with \`estimateGasCeiling: 300000\`: estimate ${ceil.with.estimatedGas} → gasLimit ${ceil.with.gasLimit} at ${Number(ceil.with.maxFeePerGas) / 1e9} gwei = **${formatEther(ceil.with.upfrontReserveWei)} PROS** reserved per call (the kit signs at eth_gasPrice). Lanes reserves ${rows[0].lanes.approved ? formatEther(rows[0].lanes.gasPlan.upfrontReserveWei) : '—'} PROS for the same call (2 × baseFee): same fee charged, ${rows[0].lanes.approved ? (Number(ceil.with.upfrontReserveWei) / Number(rows[0].lanes.gasPlan.upfrontReserveWei)).toFixed(1) : '—'}× more calls per budget.`,
];
fs.writeFileSync(path.join(ROOT, 'evidence', 'kit-guard-compare.md'), md.join('\n') + '\n');
console.log(md.join('\n'));
