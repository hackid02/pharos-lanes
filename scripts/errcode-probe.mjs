#!/usr/bin/env node
// Probe the node's pre-inclusion rejection codes. Signs a 0x53 tx whose maxFeePerGas is above the payer's
// cap; the RPC refuses it before inclusion, so nothing is mined and nothing is spent.
//   node scripts/errcode-probe.mjs [--kit ../pharos-ref/starter-kit] [--account warmup] [--payer 0x…]
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const KIT = path.resolve(ROOT, opt('--kit', '../pharos-ref/starter-kit'));
const imp = (f) => import(pathToFileURL(path.join(KIT, f)).href);

const { loadDotEnv, loadKitConfig, loadAccountWallet, createAtlanticRpc } = await imp('lib/env_and_rpc.mjs');
const { signSponsoredTransaction } = await imp('lib/sponsored_tx.js');
const { ethers } = await import(pathToFileURL(path.join(KIT, 'node_modules/ethers/lib.esm/index.js')).href);

loadDotEnv(path.join(KIT, '.env'));
const config = await loadKitConfig();
const rpc = createAtlanticRpc(config);
const { wallet } = loadAccountWallet(opt('--account', 'warmup'));
const payer = ethers.getAddress(opt('--payer', '0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356')); // FaucetSponsor
const REGISTRY = '0x6971878D08a820dCd2ac83a879752788aDE4F6C5';
const reg = new ethers.Interface(['function maxGasPriceOf(address) view returns (uint256)']);
const cap = reg.decodeFunctionResult('maxGasPriceOf',
  await rpc.call('eth_call', [{ to: REGISTRY, data: reg.encodeFunctionData('maxGasPriceOf', [payer]) }, 'latest']))[0];
const nonce = BigInt(await rpc.call('eth_getTransactionCount', [wallet.address, 'pending']));
const app = new ethers.Interface(['function run(uint256)']);

const maxFee = cap + ethers.parseUnits('5', 'gwei');
const signed = signSponsoredTransaction(wallet, {
  chainId: BigInt(config.network.chainId), nonce, maxPriorityFeePerGas: 0n, maxFeePerGas: maxFee, gasLimit: 100000n,
  to: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983', value: 0n, data: app.encodeFunctionData('run', [1n]),
  payer, payerData: '0x', accessList: [],
});
const out = { payer, capGwei: ethers.formatUnits(cap, 'gwei'), maxFeeGwei: ethers.formatUnits(maxFee, 'gwei'), sender: wallet.address };
try {
  out.accepted = await rpc.call('eth_sendRawTransaction', [signed.raw]);
} catch (e) {
  out.rejected = { code: e.code ?? e.error?.code, message: String(e.error?.message ?? e.shortMessage ?? e.message).slice(0, 300) };
}
console.log(JSON.stringify(out, null, 2));
