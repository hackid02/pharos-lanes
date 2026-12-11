// quotaEdge() on the in-memory EVM: exact gas-cap and budget edges, found with willPay calls only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localNode } from './localnode.mjs';
import { quotaEdge } from '../dist/index.js';

const A = '0x53F494772e05f3E967ca8d739f6395D76cD43B3A';
const B = '0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4';
const C = '0x03582AC4EFc6603D419700d297664E9a7B440d13';
const TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const RUN1 = '0xa444f5e9' + '0'.repeat(63) + '1';

async function setup(name, args = []) {
  const node = await localNode();
  for (const s of [A, B, C]) await node.fund(s);
  const c = await node.deploy(name, args);
  return { node, sponsor: c.address };
}
const BUDGET_A = 9_465_230_000_000_000n;   // budget and budget+1 both factor in [21000, 300000]
const BUDGET_B = 17_858_276_000_000_000n;  // budget factors, budget+1 does not
const edge = (node, sponsor, sender) => quotaEdge(node, { sender, sponsor, target: TARGET, data: RUN1, plan: { gasLimit: 60_000n, maxFeePerGas: 2_000_000_000n } });

test('BudgetSponsor: exact edges — cap/cap+1 and reserve == budget / budget + 1 wei', async () => {
  const { node, sponsor } = await setup('BudgetSponsor', [[A, B], [BUDGET_A, BUDGET_B]]);
  const r = await edge(node, sponsor, A);
  assert.equal(r.remainingWei, BUDGET_A.toString());
  assert.equal(r.gasCap.approved.gasLimit, '300000');
  assert.equal(r.gasCap.declined.gasLimit, '300001');
  assert.equal(r.gasCap.approved.willPay, true);
  assert.equal(r.gasCap.declined.willPay, false);
  assert.equal(r.budget.exact, true);
  assert.equal(BigInt(r.budget.approved.reserveWei), BUDGET_A);
  assert.equal(BigInt(r.budget.declined.reserveWei), BUDGET_A + 1n);
  assert.equal(r.budget.approved.willPay, true);
  assert.equal(r.budget.declined.willPay, false);
  assert.equal(r.callsLeft.calls, (BUDGET_A / 120_000_000_000_000n).toString());
  assert.equal(r.ok, true);
  assert.match(r.rule, /equality approved, \+1 wei declined/);
});

test('BudgetSponsor: budget+1 not factorable → approved row still exact, declined row is the next fee step', async () => {
  const { node, sponsor } = await setup('BudgetSponsor', [[A, B], [BUDGET_A, BUDGET_B]]);
  const r = await edge(node, sponsor, B);
  assert.equal(r.budget.exact, false);
  assert.equal(BigInt(r.budget.approved.reserveWei), BUDGET_B);
  assert.equal(r.budget.declined.gasLimit, r.budget.approved.gasLimit);
  assert.equal(BigInt(r.budget.declined.maxFeePerGas), BigInt(r.budget.approved.maxFeePerGas) + 1n);
  assert.equal(r.budget.declined.willPay, false);
  assert.equal(r.ok, true);
});

test('BudgetSponsor: zero budget → no edge, says why', async () => {
  const { node, sponsor } = await setup('BudgetSponsor', [[A, B], [BUDGET_A, BUDGET_B]]);
  const r = await edge(node, sponsor, C);
  assert.equal(r.gasCap, null);
  assert.equal(r.budget, null);
  assert.match(r.notes[0], /not eligible/);
});

test('ShardedSponsor: gas cap found by search; no budget view → budget edge skipped', async () => {
  const { node, sponsor } = await setup('ShardedSponsor');
  const r = await edge(node, sponsor, A);
  assert.equal(r.gasCap.approved.gasLimit, '300000');
  assert.equal(r.budget, null);
  assert.ok(r.notes.some(n => /no remainingBudgetWei/.test(n)));
});
