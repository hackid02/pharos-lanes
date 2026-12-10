// Account + quota snapshot for A/B/C at one block height (read-only; no keys printed or saved).
//   node scripts/snapshot.cjs <label> [envFile]      → evidence/snapshot-<label>.json
const fs = require('fs');
const path = require('path');
const { Wallet, JsonRpcProvider, Interface, formatEther, toBeHex } = require('ethers');

const ROOT = path.join(__dirname, '..');
const label = process.argv[2] || 'manual';
const envFile = process.argv[3] || [path.join(ROOT, '.env'), path.join(ROOT, 'cohort_111.env')].find(f => fs.existsSync(f));
if (!envFile) { console.error('usage: node scripts/snapshot.cjs <label> [envFile]  (default .env)'); process.exit(1); }
const SPONSOR = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
const REGISTRY = '0x6971878D08a820dCd2ac83a879752788aDE4F6C5';
const iface = new Interface(['function remainingBudgetWei(address) view returns (uint256)']);

const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/)
  .filter(l => /^\s*PRIVATE_KEY_[ABC]\s*=/.test(l))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));

const p = new JsonRpcProvider('https://atlantic.dplabs-internal.com', 688689, { staticNetwork: true });
const retry = async (fn, n = 5) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n) throw e; await new Promise(r => setTimeout(r, 600 * 2 ** i)); } } };

(async () => {
  const block = await retry(() => p.getBlockNumber());
  const tag = toBeHex(block);
  const ts = (await retry(() => p.getBlock(block))).timestamp;
  const accounts = {};
  for (const k of ['A', 'B', 'C']) {
    const a = new Wallet(env['PRIVATE_KEY_' + k]).address;
    const [bal, nonce, budget] = await Promise.all([
      retry(() => p.getBalance(a, block)),
      retry(() => p.getTransactionCount(a, block)),
      retry(() => p.call({ to: SPONSOR, data: iface.encodeFunctionData('remainingBudgetWei', [a]), blockTag: tag })),
    ]);
    accounts[k] = {
      address: a,
      balanceWei: bal.toString(), balancePros: formatEther(bal),
      nonce,
      challengeBudgetWei: BigInt(budget).toString(), challengeBudgetPros: formatEther(BigInt(budget)),
    };
  }
  const snap = {
    label, chainId: 688689, block, blockTimestamp: new Date(ts * 1000).toISOString(),
    challengeSponsor: SPONSOR, sponsorRegistry: REGISTRY, accounts,
  };
  fs.mkdirSync(path.join(ROOT, 'evidence'), { recursive: true });
  const out = path.join(ROOT, 'evidence', `snapshot-${label}.json`);
  fs.writeFileSync(out, JSON.stringify(snap, null, 2) + '\n');
  for (const [k, v] of Object.entries(accounts))
    console.log(`${k} ${v.address}  balance ${v.balancePros} PROS  nonce ${v.nonce}  budget ${v.challengeBudgetPros} PROS`);
  console.log(`block ${block} (${snap.blockTimestamp}) → ${path.relative(ROOT, out)}`);
  const granted = BigInt(accounts.A.challengeBudgetWei) > 0n && BigInt(accounts.B.challengeBudgetWei) > 0n;
  console.log(granted ? 'SPONSORSHIP LIVE: A and B have budgets.' : 'Not granted yet: A/B budgets are 0.');
})().catch(e => { console.error('FAILED:', e.shortMessage || e.message); process.exit(1); });
