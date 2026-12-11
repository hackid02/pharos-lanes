// Contract tests: the sponsor fixtures in contracts/ compiled with the deployment settings and run through
// audit() + analyze() on an in-memory EVM node (test/localnode.mjs). No chain, no keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localNode } from './localnode.mjs';
import { audit, analyze, footprint, traceEvidence, encodeWillPay } from '../dist/index.js';

const A = '0x53F494772e05f3E967ca8d739f6395D76cD43B3A';
const B = '0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4';
const C = '0x03582AC4EFc6603D419700d297664E9a7B440d13';
const TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const RUN1 = '0xa444f5e9' + '0'.repeat(63) + '1';
const base = { calls: [{ to: TARGET, value: 0n, data: RUN1 }], gasLimit: 150_000n, maxFeePerGas: 1_000_000_000n };
const status = (r, id) => r.checks.find(c => c.id === id)?.status;

async function setup(name, args) {
  const node = await localNode();
  for (const s of [A, B, C]) await node.fund(s);
  const reg = '0x' + '11'.repeat(20);
  await node.putCode(reg, '0x60206000f3'); // returns 32 zero bytes: paused() == false
  const c = await node.deploy(name, typeof args === 'function' ? args(reg) : args ?? []);
  return { node, sponsor: c.address };
}

test('HotSlotSponsor: audit proves the shared write from execution (no history needed)', async () => {
  const { node, sponsor } = await setup('HotSlotSponsor');
  const r = await audit(node, { sponsor, senders: [A, C], ...base });
  assert.equal(status(r, 'trace-fidelity'), 'pass');
  assert.equal(status(r, 'write-set'), 'fail');
  assert.equal(r.sharedWrites.length, 1);
  assert.equal(BigInt(r.sharedWrites[0].split(':')[1]), 0n, 'slot 0 = totalSponsored');
  assert.equal(status(r, 'identity'), 'pass');
  assert.equal(status(r, 'deterministic'), 'pass');
  assert.equal(status(r, 'gas-cap'), 'warn', 'HotSlot has no gas cap');
  assert.equal(r.verdict, 'FAIL');
});

test('ShardedSponsor: same policy with the hot slot fixed passes every rule', async () => {
  const { node, sponsor } = await setup('ShardedSponsor');
  const r = await audit(node, { sponsor, senders: [A, C], ...base });
  assert.deepEqual(r.sharedWrites, []);
  for (const id of ['trace-fidelity', 'identity', 'canonical-true', 'deterministic', 'external-calls', 'write-set', 'gas-cap', 'value'])
    assert.equal(status(r, id), 'pass', id);
  assert.equal(r.verdict, 'PASS');
  assert.ok(r.traces.every(t => t.logs === 1), 'metering via an event');
});

test('before/after: analyze() on trace evidence flips SERIALIZED → PARALLEL-SAFE', async () => {
  for (const [name, want] of [['HotSlotSponsor', 'serialized'], ['ShardedSponsor', 'parallel-safe']]) {
    const { node, sponsor } = await setup(name);
    const r = await audit(node, { sponsor, senders: [A, C], ...base });
    const fps = [await footprint(node, A, { sponsor, ...base }), await footprint(node, C, { sponsor, ...base })];
    assert.equal(analyze(fps, r.traces.map(traceEvidence)).verdict, want, name);
  }
});

test('RuleBreakerSponsor: every broken kit rule is flagged', async () => {
  const { node, sponsor } = await setup('RuleBreakerSponsor', reg => [reg, 2_000_000_000n]);
  const r = await audit(node, { sponsor, senders: [A, C], ...base });
  assert.equal(status(r, 'trace-fidelity'), 'pass');
  assert.equal(status(r, 'identity'), 'fail', 'no ctx.sender == msg.sender');
  assert.equal(status(r, 'deterministic'), 'fail');
  const det = r.checks.find(c => c.id === 'deterministic').detail;
  assert.match(det, /TIMESTAMP/); assert.match(det, /NUMBER/);
  assert.equal(status(r, 'external-calls'), 'fail');
  assert.equal(status(r, 'write-set'), 'fail');
  assert.equal(r.sharedWrites.length, 2, 'slot 0 and slot 1');
  assert.equal(status(r, 'gas-cap'), 'warn');
  assert.equal(status(r, 'value'), 'warn');
  assert.equal(r.verdict, 'FAIL');
});

test('RuleBreakerSponsor past its deadline declines everyone (clock-dependent decision)', async () => {
  const { node, sponsor } = await setup('RuleBreakerSponsor', reg => [reg, 1n]);
  const r = await audit(node, { sponsor, senders: [A, C], ...base });
  assert.ok(r.traces.every(t => !t.approved));
  assert.equal(status(r, 'deterministic'), 'fail');
});

test('declined senders: ShardedSponsor declines a spoofed ctx and an inflated gasLimit', async () => {
  const { node, sponsor } = await setup('ShardedSponsor');
  const nonce = BigInt(await node.getTransactionCount(A));
  const spoof = encodeWillPay({ sender: B, nonce, ...base });
  assert.equal(BigInt(await node.call({ from: A, to: sponsor, data: spoof })), 0n);
  const bloat = encodeWillPay({ sender: A, nonce, ...base, gasLimit: 300_001n });
  assert.equal(BigInt(await node.call({ from: A, to: sponsor, data: bloat })), 0n);
  const ok = encodeWillPay({ sender: A, nonce, ...base, gasLimit: 300_000n });
  assert.equal(BigInt(await node.call({ from: A, to: sponsor, data: ok })), 1n);
});
