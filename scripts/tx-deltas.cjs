#!/usr/bin/env node
// For each tx: receipt fee, and A/B/C budget + balance at N-1 and N. Read-only.
//   node scripts/tx-deltas.cjs <txhash...>  → evidence/tx-deltas.json
const fs = require('fs'); const path = require('path');
const { JsonRpcProvider, Interface, formatEther } = require('ethers');
const SPONSOR = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
const ACC = { A: '0x53F494772e05f3E967ca8d739f6395D76cD43B3A', B: '0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4', C: '0x03582AC4EFc6603D419700d297664E9a7B440d13' };
const iface = new Interface(['function remainingBudgetWei(address) view returns (uint256)']);
const p = new JsonRpcProvider(process.env.PHAROS_RPC_URL || 'https://atlantic.dplabs-internal.com');
const retry = async (f, n = 5) => { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i >= n) throw e; await new Promise(r => setTimeout(r, 800 * (i + 1))); } };
(async () => {
  const out = [];
  for (const h of process.argv.slice(2)) {
    const r = await retry(() => p.getTransactionReceipt(h)); const tx = await retry(() => p.getTransaction(h));
    const N = r.blockNumber; const row = { tx: h, type: tx.type, from: r.from, block: N, status: r.status,
      gasUsed: r.gasUsed.toString(), effectiveGasPrice: r.gasPrice.toString(), feeWei: (r.gasUsed * r.gasPrice).toString(),
      gasLimit: tx.gasLimit.toString(), maxFeePerGas: (tx.maxFeePerGas ?? tx.gasPrice).toString(), accounts: {} };
    for (const [k, a] of Object.entries(ACC)) {
      const v = {};
      for (const [lbl, tag] of [['prev', N - 1], ['at', N]]) {
        const bud = BigInt(await retry(() => p.call({ to: SPONSOR, data: iface.encodeFunctionData('remainingBudgetWei', [a]), blockTag: tag })));
        const bal = await retry(() => p.getBalance(a, tag));
        v[lbl] = { budgetWei: bud.toString(), balanceWei: bal.toString() };
      }
      v.budgetDeltaWei = (BigInt(v.at.budgetWei) - BigInt(v.prev.budgetWei)).toString();
      v.balanceDeltaWei = (BigInt(v.at.balanceWei) - BigInt(v.prev.balanceWei)).toString();
      row.accounts[k] = v;
    }
    out.push(row);
    console.log(`${h.slice(0, 10)} blk ${N} st ${r.status} type ${tx.type} fee ${formatEther(row.feeWei)} | ` +
      Object.entries(row.accounts).map(([k, v]) => `${k} Δbud ${formatEther(v.budgetDeltaWei)} Δbal ${formatEther(v.balanceDeltaWei)}`).join(' | '));
  }
  fs.writeFileSync(path.join(__dirname, '..', 'evidence', 'tx-deltas.json'), JSON.stringify(out, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
