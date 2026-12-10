// Deploy the HotSlotSponsor fixture and create on-chain write evidence for it.
//   node scripts/deploy-hotslot.cjs [envFile]
// Deploys from C, then sends one direct (self-paid) willPay call from A and one from C.
// Wallet B is never used. Keys are read from the env file and never printed.
const fs = require('fs');
const path = require('path');
const solc = require('solc');
const { Wallet, JsonRpcProvider, ContractFactory, Interface, parseUnits, formatEther } = require('ethers');

const ROOT = path.join(__dirname, '..');
const envFile = process.argv[2] || path.join(ROOT, '.env');
const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/)
  .filter(l => /^\s*PRIVATE_KEY_[AC]\s*=/.test(l))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));

const p = new JsonRpcProvider('https://atlantic.dplabs-internal.com', 688689, { staticNetwork: true });
const A = new Wallet(env.PRIVATE_KEY_A, p);
const C = new Wallet(env.PRIVATE_KEY_C, p);
const fee = { maxFeePerGas: parseUnits('2', 'gwei'), maxPriorityFeePerGas: 0n, type: 2 };

function compile() {
  const src = fs.readFileSync(path.join(ROOT, 'contracts', 'HotSlotSponsor.sol'), 'utf8');
  const out = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity',
    sources: { 'HotSlotSponsor.sol': { content: src } },
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  })));
  const errs = (out.errors || []).filter(e => e.severity === 'error');
  if (errs.length) throw new Error(errs.map(e => e.formattedMessage).join('\n'));
  const c = out.contracts['HotSlotSponsor.sol'].HotSlotSponsor;
  return { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object };
}

(async () => {
  const before = { A: await p.getBalance(A.address), C: await p.getBalance(C.address) };
  const { abi, bytecode } = compile();
  console.log('compiled HotSlotSponsor, bytecode', (bytecode.length - 2) / 2, 'bytes');

  const factory = new ContractFactory(abi, bytecode, C);
  const contract = await factory.deploy({ ...fee, gasLimit: 400000n });
  const deployRc = await contract.deploymentTransaction().wait();
  const addr = await contract.getAddress();
  console.log('deployed at', addr, 'tx', deployRc.hash, 'block', deployRc.blockNumber);

  const iface = new Interface(abi);
  const txs = {};
  for (const [name, w] of [['A', A], ['C', C]]) {
    const nonce = await p.getTransactionCount(w.address);
    const data = iface.encodeFunctionData('willPay', [[688689n, w.address, BigInt(nonce), 150000n, 1_000_000_000n, 0n, [], '0x']]);
    const tx = await w.sendTransaction({ to: addr, data, gasLimit: 120000n, ...fee });
    const rc = await tx.wait();
    console.log(`direct willPay from ${name}: tx ${rc.hash} block ${rc.blockNumber} status ${rc.status}`);
    txs[name] = rc.hash;
  }

  const after = { A: await p.getBalance(A.address), C: await p.getBalance(C.address) };
  const total = await p.call({ to: addr, data: iface.encodeFunctionData('totalSponsored') });
  console.log('totalSponsored now', BigInt(total).toString());
  console.log('gas spent: A', formatEther(before.A - after.A), 'C', formatEther(before.C - after.C), 'PROS');

  const record = {
    contract: 'HotSlotSponsor', chainId: 688689, address: addr, deployer: C.address,
    deployTx: deployRc.hash, deployBlock: deployRc.blockNumber,
    directWillPayTxs: txs, totalSponsoredAfter: BigInt(total).toString(),
    note: 'Lanes fixture: global counter in slot 0 makes every sponsored tx conflict. Never funded as a payer.',
  };
  fs.mkdirSync(path.join(ROOT, 'deployments'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'deployments', 'hotslot-688689.json'), JSON.stringify(record, null, 2) + '\n');
  console.log('saved deployments/hotslot-688689.json');
})().catch(e => { console.error('FAILED:', e.shortMessage || e.message); process.exit(1); });
