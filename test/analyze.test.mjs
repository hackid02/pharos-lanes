import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../dist/analyze.js';

const S = '0xfa219f1493d5ee63cebc266327e40f0a299d431b';
const slot = n => `${S}:0x${n.toString(16).padStart(64, '0')}`;
const fp = (sender, sponsorSlots, targetSlots = []) => ({ sender, approved: true, sponsorSlots, targetSlots });
const ev = (written, unchanged) => ({ tx: '0xabc', block: 1, sender: '0xhist', written, unchanged });

test('per-sender written slots + shared read-only slot → parallel-safe', () => {
  const r = analyze(
    [fp('A', [slot(1), slot(100)]), fp('B', [slot(1), slot(200)])],
    [ev([slot(999)], [slot(1)])],
  );
  assert.equal(r.verdict, 'parallel-safe');
  assert.equal(r.slots.find(s => s.slot === slot(1)).access, 'read-only');
  assert.equal(r.slots.find(s => s.slot === slot(100)).access, 'inferred-written');
  assert.equal(r.perSenderWritesObserved, true);
});

test('shared slot proven written (global counter) → serialized', () => {
  const r = analyze(
    [fp('A', [slot(1), slot(100)]), fp('B', [slot(1), slot(200)])],
    [ev([slot(1), slot(999)], [])],
  );
  assert.equal(r.verdict, 'serialized');
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].proven, true);
  assert.deepEqual(r.conflicts[0].slots, [slot(1)]);
});

test('shared slot with no evidence → at-risk, not safe', () => {
  const r = analyze([fp('A', [slot(1)]), fp('B', [slot(1)])], []);
  assert.equal(r.verdict, 'at-risk');
  assert.equal(r.conflicts[0].proven, false);
});

test('shared written slot in the target app also serializes', () => {
  const T = '0x8c8bd92385a2945b1c9dc3e6e33b4b24e09c0983:0x' + '0'.repeat(63) + '5';
  const r = analyze([fp('A', [slot(100)], [T]), fp('B', [slot(200)], [T])], [ev([T], [])]);
  assert.equal(r.verdict, 'serialized');
  assert.deepEqual(r.slots.find(s => s.slot === T).where, ['target']);
});

test('history: admin txs that emit sponsor events (budget grants) are not used as sponsored-tx evidence', async () => {
  const { recentSponsoredTxs } = await import('../dist/index.js');
  const SP = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
  const txs = {
    '0xgrant': { type: '0x2', payer: undefined },              // owner's grantBudget batch
    '0xsponsored': { type: '0x53', payer: SP.toLowerCase() },  // real sponsored tx
    '0xother': { type: '0x53', payer: '0x0873e89858d3b08da1b7bd63a8846a12ffdb1356' }, // another payer
  };
  const p = {
    async getBlockNumber() { return 5000; },
    async getLogs({ toBlock }) { return toBlock === 5000 ? Object.keys(txs).map(transactionHash => ({ transactionHash })) : []; },
    async send(m, [h]) { assert.equal(m, 'eth_getTransactionByHash'); return txs[h]; },
  };
  assert.deepEqual(await recentSponsoredTxs(p, SP, 3000, 5), ['0xsponsored']);
});
