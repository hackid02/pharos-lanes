import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AbiCoder, toBeHex, parseEther } from 'ethers';
import { attribute, verifyClaims } from '../dist/index.js';

const SENDER = '0x03582AC4EFc6603D419700d297664E9a7B440d13';
const PAYER = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
const N = 1000;
const word = v => AbiCoder.defaultAbiCoder().encode(['uint256'], [v]);

/** Fake chain around one mined tx: balances / nonces / quota at N-1 and N. */
function fake(o = {}) {
  const s = {
    type: 0x53, status: 1, gasUsed: 30000n, egp: 1_000_000_000n, gas: 150000n, maxFee: 10_000_000_000n, value: 0n,
    payer: PAYER, bal0: parseEther('0.02'), balDelta: 0n, nonceDelta: 1, q0: parseEther('0.01'), qDelta: -1_500_000_000_000_000n, ...o,
  };
  const fee = s.gasUsed * s.egp;
  return {
    fee,
    async send(m) {
      if (m === 'eth_getTransactionByHash') return {
        from: SENDER.toLowerCase(), to: '0x8c8bd92385a2945b1c9dc3e6e33b4b24e09c0983', type: toBeHex(s.type), gas: toBeHex(s.gas),
        maxFeePerGas: toBeHex(s.maxFee), gasPrice: toBeHex(s.egp), value: toBeHex(s.value), payer: s.payer?.toLowerCase(), blockNumber: toBeHex(N),
      };
      if (m === 'eth_getTransactionReceipt') return {
        blockNumber: toBeHex(N), status: toBeHex(s.status), gasUsed: toBeHex(s.gasUsed), effectiveGasPrice: toBeHex(s.egp),
        payer: s.payer?.toLowerCase(), logs: s.qDelta ? [{ address: PAYER.toLowerCase() }] : [],
      };
      throw new Error('unexpected ' + m);
    },
    async getBalance(_a, tag) { return tag === N ? s.bal0 + s.balDelta : s.bal0; },
    async getTransactionCount(_a, tag) { return tag === N ? 5 + s.nonceDelta : 5; },
    async call({ blockTag }) { return word(blockTag === N ? s.q0 + s.qDelta : s.q0); },
  };
}

test('sponsored success: sender balance unchanged → payer paid, quota Δ = reserve', async () => {
  const a = await attribute(fake(), '0x01');
  assert.equal(a.feeBearer, 'payer');
  assert.equal(a.outcome, 'sponsored-success');
  assert.equal(a.quota.deltaWei, (-1_500_000_000_000_000n).toString());
  assert.equal(a.receiptPayerMisleading, false);
});

test('declined 0x53: sender paid the fee, receipt still names the payer → flagged as misleading', async () => {
  const f = fake({ status: 0, qDelta: 0n });
  const a = await attribute({ ...f, async getBalance(_a, t) { return t === N ? parseEther('0.02') - f.fee : parseEther('0.02'); } }, '0x02');
  assert.equal(a.feeBearer, 'sender');
  assert.equal(a.outcome, 'declined-sender-paid');
  assert.equal(a.receiptPayerMisleading, true);
});

test('approved but target reverted: payer paid, quota burned', async () => {
  const a = await attribute(fake({ status: 0 }), '0x03');
  assert.equal(a.outcome, 'sponsored-target-revert');
  assert.equal(a.feeBearer, 'payer');
});

test('two txs from the sender in one block → UNRESOLVED, not a guess', async () => {
  const a = await attribute(fake({ nonceDelta: 2 }), '0x04');
  assert.equal(a.feeBearer, 'UNRESOLVED');
  assert.equal(a.outcome, 'unresolved');
});

test('balance moved by something else (incoming transfer) → UNRESOLVED', async () => {
  const a = await attribute(fake({ balDelta: parseEther('0.5') }), '0x05');
  assert.equal(a.feeBearer, 'UNRESOLVED');
});

test('direct type-2 tx: sender paid', async () => {
  const f = fake({ type: 2, payer: undefined });
  const a = await attribute({ ...f, async getBalance(_a, t) { return t === N ? parseEther('0.02') - f.fee : parseEther('0.02'); } }, '0x06');
  assert.equal(a.outcome, 'direct');
  assert.equal(a.quota, null);
});

test('verifyClaims flags a wrong committed claim', async () => {
  const [ok, bad] = await verifyClaims(fake(), [
    { id: 'good', tx: '0x01', claim: 'payer paid', expect: { status: 1, feeBearer: 'payer', outcome: 'sponsored-success' } },
    { id: 'bad', tx: '0x01', claim: 'sender paid (wrong)', expect: { feeBearer: 'sender' } },
  ]);
  assert.equal(ok.ok, true);
  assert.equal(bad.ok, false);
  assert.equal(bad.checks[0].actual, 'payer');
});
