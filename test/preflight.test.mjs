import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Interface, AbiCoder, parseUnits, parseEther, toBeHex } from 'ethers';
import { preflight, SPONSOR_REGISTRY } from '../dist/index.js';

const SENDER = '0x53F494772e05f3E967ca8d739f6395D76cD43B3A';
const SPONSOR = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
const TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const RUN1 = '0xa444f5e9' + '0'.repeat(63) + '1';
const abi = AbiCoder.defaultAbiCoder();
const reg = new Interface([
  'function lockedBalanceOf(address) view returns (uint256)', 'function maxGasPriceOf(address) view returns (uint256)',
  'function withdrawalOf(address) view returns (uint256,uint256)', 'function paused() view returns (bool)',
]);
const sel = f => reg.getFunction(f).selector;

/** Minimal fake of the provider surface preflight() uses. */
function fakeProvider(o = {}) {
  const s = {
    nonce: 2, balance: parseEther('0.02'), code: '0x6080', gasPrice: parseUnits('10', 'gwei'), baseFee: parseUnits('1', 'gwei'),
    locked: parseEther('410'), cap: parseUnits('20', 'gwei'), exit: 0n, regPaused: false,
    estimate: 76192n, willPay: true, decision: 0, budget: parseEther('0.02'), targetRevert: null, nodeSim: undefined, ...o,
  };
  const word = v => abi.encode(['uint256'], [v]);
  return {
    async getBlock() { return { number: 100, baseFeePerGas: s.baseFee }; },
    async getBlockNumber() { return 100; },
    async getTransactionCount() { return s.nonce; },
    async getBalance() { return s.balance; },
    async getCode() { return s.code; },
    async getLogs() { return []; },
    async send(method, params) {
      if (method === 'eth_chainId') return '0xa8231';
      if (method === 'eth_call' && params?.[0]?.payer) { // node-native sponsored simulation
        const fail = (msg, data) => { const e = new Error(msg); if (data) e.data = data; throw e; };
        if (s.nodeSim === 'ok') return '0x';
        if (typeof s.nodeSim === 'string') fail(s.nodeSim);
        if (BigInt(params[0].maxFeePerGas) > s.cap) fail('errcode: 165, errmsg: TX_SPONSOR_GASPRICE_TOO_HIGH');
        if (!s.willPay) fail('execution reverted');
        if (s.targetRevert) fail('execution reverted', s.targetRevert);
        return '0x';
      }
      if (method === 'eth_gasPrice') return toBeHex(s.gasPrice);
      if (method === 'eth_estimateGas') { if (s.estimate === null) throw new Error('estimate failed'); return toBeHex(s.estimate); }
      if (method === 'eth_createAccessList') return { accessList: [{ address: SPONSOR, storageKeys: [toBeHex(1, 32)] }] };
      throw new Error('unexpected ' + method);
    },
    async call({ to, data }) {
      const f = data.slice(0, 10);
      if (to.toLowerCase() === SPONSOR_REGISTRY.toLowerCase()) {
        if (f === sel('lockedBalanceOf')) return word(s.locked);
        if (f === sel('maxGasPriceOf')) return word(s.cap);
        if (f === sel('withdrawalOf')) return abi.encode(['uint256', 'uint256'], [s.exit, 0n]);
        if (f === sel('paused')) return abi.encode(['bool'], [s.regPaused]);
      }
      if (to.toLowerCase() === SPONSOR.toLowerCase()) {
        if (f === '0x1e0cf379') return abi.encode(['bool'], [s.willPay]);
        if (data.length > 200) return abi.encode(['uint8', 'uint256', 'uint256'], [s.decision, 0n, s.budget]); // checkPayment
        return word(s.budget); // remainingBudgetWei
      }
      if (to.toLowerCase() === TARGET.toLowerCase()) {
        if (s.targetRevert) { const e = new Error('execution reverted'); e.data = s.targetRevert; throw e; }
        return '0x';
      }
      throw new Error('unexpected call to ' + to);
    },
  };
}

const run = (o, input = {}) => preflight(fakeProvider(o), { sender: SENDER, sponsor: SPONSOR, target: TARGET, data: RUN1, history: 0, ...input });
const check = (r, id) => r.checks.find(c => c.id === id);

test('healthy sponsored call → GO with recommended gas (estimate × 1.2)', async () => {
  const r = await run();
  assert.equal(r.verdict, 'GO', JSON.stringify(r.checks.filter(c => c.status !== 'pass' && c.status !== 'info')));
  assert.equal(r.plan.recommendedGasLimit, '91431');
  assert.equal(r.plan.gasLimit, '91431');
});

test('approved call whose target reverts → BLOCK, explains the quota burn', async () => {
  const r = await run({ targetRevert: '0xaf458c07' });
  assert.equal(r.verdict, 'BLOCK');
  assert.equal(check(r, 'target-sim').status, 'fail');
  assert.match(check(r, 'target-sim').detail, /ZeroInput\(\).*WOULD approve.*burns/);
});

test('sponsor declines → BLOCK and warns the sender pays gas', async () => {
  const r = await run({ willPay: false, decision: 9, budget: 0n });
  assert.equal(r.verdict, 'BLOCK');
  assert.match(check(r, 'sponsor-decision').detail, /InsufficientBudget.*SENDER pays/);
  assert.equal(check(r, 'quota').status, 'fail');
});

test('gasLimit far above estimate → WARN with wasted quota', async () => {
  const r = await run({}, { gasLimit: 300000n });
  assert.equal(r.verdict, 'WARN');
  assert.match(check(r, 'gas-sizing').detail, /over-reserves/);
  assert.match(check(r, 'gas-sizing').fix, /91431/);
});

test('gasLimit below estimate → BLOCK (out of gas still burns quota)', async () => {
  const r = await run({}, { gasLimit: 50000n });
  assert.equal(check(r, 'gas-sizing').status, 'fail');
  assert.equal(r.verdict, 'BLOCK');
});

test('maxFeePerGas above payer cap → BLOCK (errcode 165, as Atlantic returns it)', async () => {
  const r = await run({}, { maxFeePerGas: parseUnits('25', 'gwei') });
  assert.equal(check(r, 'gas-price-cap').status, 'fail');
  assert.match(check(r, 'gas-price-cap').detail, /TX_SPONSOR_GASPRICE_TOO_HIGH \(errcode 165/);
  assert.equal(check(r, 'node-sim').status, 'fail');
  assert.match(check(r, 'node-sim').detail, /node refuses it: errcode: 165/);
});

test('node simulation agrees on a healthy call → pass', async () => {
  const r = await run();
  assert.equal(check(r, 'node-sim').status, 'pass');
});

test('node simulation fails although every check passed → WARN (outside our model)', async () => {
  const r = await run({ nodeSim: 'execution reverted: payer-side failure' });
  assert.equal(check(r, 'node-sim').status, 'warn');
  assert.equal(r.verdict, 'WARN');
});

test('node simulation succeeds although willPay said false → WARN (model mismatch)', async () => {
  const r = await run({ willPay: false, decision: 9, budget: 0n, nodeSim: 'ok' });
  assert.equal(check(r, 'node-sim').status, 'warn');
  assert.match(check(r, 'node-sim').detail, /differs from our model/);
});

test('declined sender → node simulation agrees (info), still BLOCK', async () => {
  const r = await run({ willPay: false, decision: 9, budget: 0n });
  assert.equal(check(r, 'node-sim').status, 'info');
  assert.equal(r.verdict, 'BLOCK');
});

test('payer exit pending → BLOCK (TX_SPONSOR_WITHDRAW_PENDING)', async () => {
  const r = await run({ exit: parseEther('1') });
  assert.equal(check(r, 'payer-exit').status, 'fail');
  assert.equal(r.verdict, 'BLOCK');
});

test('locked balance below water level → BLOCK (TX_SPONSOR_BELOW_WATER_LEVEL)', async () => {
  const r = await run({ locked: parseEther('100') });
  assert.equal(check(r, 'water-level').status, 'fail');
});

test('sender not activated → BLOCK', async () => {
  const r = await run({ nonce: 0, balance: 0n });
  assert.equal(check(r, 'sender-activated').status, 'fail');
  assert.equal(r.verdict, 'BLOCK');
});

test('unfunded payer (no cap) → BLOCK', async () => {
  const r = await run({ cap: 0n, locked: 0n });
  assert.equal(check(r, 'gas-price-cap').status, 'fail');
});

test('maxFeePerGas below base fee → BLOCK', async () => {
  const r = await run({}, { maxFeePerGas: parseUnits('0.5', 'gwei') });
  assert.equal(check(r, 'fee-floor').status, 'fail');
});

test('low quota headroom (< 3 calls) → WARN', async () => {
  const r = await run({ budget: 2n * 91431n * parseUnits('2', 'gwei') });
  assert.equal(check(r, 'quota').status, 'warn');
  assert.equal(r.verdict, 'WARN');
});

test('default fee plan is 2 × baseFee: no over-reserve warning', async () => {
  const r = await run();
  assert.equal(r.plan.maxFeePerGas, parseUnits('2', 'gwei').toString());
  assert.equal(check(r, 'fee-reserve'), undefined);
});

test('signing at eth_gasPrice (10× baseFee) → WARN: each call burns ~10× the quota it costs', async () => {
  const r = await run({}, { maxFeePerGas: parseUnits('10', 'gwei') });
  assert.equal(check(r, 'fee-reserve').status, 'warn');
  assert.match(check(r, 'fee-reserve').detail, /10× baseFee/);
  assert.match(check(r, 'fee-reserve').fix, /5× more calls/);
});

// ---- pharos-lanes/kit: drop-in for the starter kit's SponsoredPreflightGuard ----
import { SponsoredPreflightGuard } from '../dist/kit.js';
import { Wallet } from 'ethers';
const wallet = new Wallet('0x' + '42'.repeat(32));
const KIT_CONFIG = { network: { chainId: 688689 }, contracts: {} };
const guard = (o, opts) => new SponsoredPreflightGuard(fakeProvider(o), KIT_CONFIG, opts);
const tx = { payer: SPONSOR, to: TARGET, data: RUN1, value: 0n };

test('kit guard: healthy call → approved, signed 0x53 with the kit result shape', async () => {
  const r = await guard().validateAndSign(wallet, tx);
  assert.equal(r.approved, true, JSON.stringify(r.reason));
  assert.ok(r.signed.raw.startsWith('0x53'));
  assert.equal(r.signed.sender, wallet.address);
  assert.equal(r.gasPlan.gasLimit, 91431n);
  assert.equal(r.gasPlan.maxFeePerGas, parseUnits('2', 'gwei'), '2 × baseFee, not eth_gasPrice');
  assert.equal(r.gasPlan.upfrontReserveWei, 91431n * parseUnits('2', 'gwei'));
  assert.equal(r.lanes.verdict, 'GO');
});

test('kit guard: sponsor declines → SPONSOR_DECLINED with the reason (kit guard only says SPONSORED_ESTIMATE_FAILED)', async () => {
  const r = await guard({ willPay: false, decision: 9 }).validateAndSign(wallet, tx);
  assert.equal(r.approved, false);
  assert.equal(r.reason, 'SPONSOR_DECLINED');
  assert.equal(r.savedSenderGas, true);
  assert.match(r.detail, /InsufficientBudget/);
});

test('kit guard: target revert → SPONSORED_SIMULATION_FAILED, savedQuotaBurn', async () => {
  const r = await guard({ targetRevert: '0xaf458c07' }).validateAndSign(wallet, tx);
  assert.equal(r.reason, 'SPONSORED_SIMULATION_FAILED');
  assert.equal(r.savedQuotaBurn, true);
  assert.match(r.detail, /ZeroInput/);
});

test('kit guard: not activated → SENDER_NOT_ACTIVATED with remediation (kit reason code)', async () => {
  const r = await guard({ nonce: 0, balance: 0n }).validateAndSign(wallet, tx);
  assert.equal(r.reason, 'SENDER_NOT_ACTIVATED');
  assert.ok(r.remediation);
});

test('kit guard: kit options kept — maxAllowedGasLimit and minPoolWatermarkWei', async () => {
  assert.equal((await guard({}, { maxAllowedGasLimit: 50_000 }).validateAndSign(wallet, tx)).reason, 'GAS_LIMIT_EXCEEDS_POLICY_CAP');
  assert.equal((await guard({}, { minPoolWatermarkWei: parseEther('1000') }).validateAndSign(wallet, tx)).reason, 'SPONSOR_POOL_BELOW_WATERMARK');
});

test('kit guard: strict refuses on WARN (eth_gasPrice fee over-reserves quota)', async () => {
  const r = await guard({}, { strict: true, maxFeePerGas: parseUnits('10', 'gwei') }).validateAndSign(wallet, tx);
  assert.equal(r.approved, false);
  assert.equal(r.reason, 'FEE_OVER_RESERVES_QUOTA');
  assert.equal((await guard({}, { maxFeePerGas: parseUnits('10', 'gwei') }).validateAndSign(wallet, tx)).approved, true, 'non-strict: warn only');
});
