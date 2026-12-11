// Deploy the ShardedSponsor ("after" fix) and RuleBreakerSponsor fixtures, then create on-chain write evidence.
//   node scripts/deploy-fixtures.cjs [envFile] [ShardedSponsor,RuleBreakerSponsor]
// Deploys from C, then sends one direct (self-paid) willPay call from A and one from C to each.
// Wallet B is never used. Keys are read from the env file and never printed.
// Neither contract is funded in the SponsorRegistry: they are only ever called directly.
const fs = require('fs');
const path = require('path');
const { Wallet, JsonRpcProvider, ContractFactory, Interface, parseUnits, formatEther } = require('ethers');
const { compile, ROOT } = require('./compile.cjs');

const envFile = process.argv[2] || path.join(ROOT, '.env');
const only = (process.argv[3] || 'ShardedSponsor,RuleBreakerSponsor').split(',');
const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/)
  .filter(l => /^\s*PRIVATE_KEY_[AC]\s*=/.test(l))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));

const p = new JsonRpcProvider('https://atlantic.dplabs-internal.com', 688689, { staticNetwork: true });
const A = new Wallet(env.PRIVATE_KEY_A, p);
const C = new Wallet(env.PRIVATE_KEY_C, p);
const fee = { maxFeePerGas: parseUnits('2', 'gwei'), maxPriorityFeePerGas: 0n, type: 2 };
const REGISTRY = '0x6971878D08a820dCd2ac83a879752788aDE4F6C5';
const TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983'; // ReferenceApp
const RUN1 = '0xa444f5e9' + '0'.repeat(63) + '1';

const FIXTURES = {
  ShardedSponsor: { args: () => [], note: 'Lanes "after" fixture: HotSlotSponsor with the hot slot fixed (per-sender mapping + event). Never funded as a payer.' },
  RuleBreakerSponsor: {
    // open for a year, so its willPay approves (and breaks every rule) while the challenge runs
    args: async () => [REGISTRY, BigInt((await p.getBlock('latest')).timestamp) + 365n * 86400n],
    note: 'Lanes fixture that breaks the kit SPONSOR_POLICY_NOTES on purpose (no identity check, clock reads, external call, hot slots, no gas cap). Never funded as a payer.',
  },
};

(async () => {
  const before = { A: await p.getBalance(A.address), C: await p.getBalance(C.address) };
  for (const name of only) {
    const f = FIXTURES[name];
    const { abi, bytecode, input, compiler } = compile(name);
    const args = await f.args();
    const contract = await new ContractFactory(abi, bytecode, C).deploy(...args, { ...fee, gasLimit: 600000n });
    const rc = await contract.deploymentTransaction().wait();
    const addr = await contract.getAddress();
    console.log(`${name} deployed at ${addr} tx ${rc.hash} block ${rc.blockNumber}`);

    const iface = new Interface(abi);
    const txs = {};
    for (const [who, w] of [['A', A], ['C', C]]) {
      const nonce = await p.getTransactionCount(w.address);
      const data = iface.encodeFunctionData('willPay', [[688689n, w.address, BigInt(nonce), 150000n, 1_000_000_000n, 0n, [[TARGET, 0n, RUN1]], '0x']]);
      const tx = await w.sendTransaction({ to: addr, data, gasLimit: 150000n, ...fee });
      const r = await tx.wait();
      console.log(`  direct willPay from ${who}: tx ${r.hash} block ${r.blockNumber} status ${r.status}`);
      txs[who] = r.hash;
    }
    const record = {
      contract: name, chainId: 688689, address: addr, deployer: C.address, deployTx: rc.hash, deployBlock: rc.blockNumber,
      constructorArgs: args.map(String), compiler, settings: input.settings, directWillPayTxs: txs, note: f.note,
    };
    fs.writeFileSync(path.join(ROOT, 'deployments', `${name.replace(/Sponsor$/, '').toLowerCase()}-688689.json`), JSON.stringify(record, null, 2) + '\n');
  }
  const after = { A: await p.getBalance(A.address), C: await p.getBalance(C.address) };
  console.log('gas spent: A', formatEther(before.A - after.A), 'C', formatEther(before.C - after.C), 'PROS');
})().catch(e => { console.error('FAILED:', e.shortMessage || e.message); process.exit(1); });
