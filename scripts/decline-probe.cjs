// Read-only probe: does ChallengeSponsor's willPay give a usable access list / decline for A, B, C?
// No transactions are sent. Keys are only used to derive addresses; never printed.
const fs = require('fs');
const path = require('path');
const { Wallet, JsonRpcProvider, Interface, toBeHex } = require('ethers');

const RPC = 'https://atlantic.dplabs-internal.com';
const SPONSOR = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
const APP = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const DECISIONS = ['Approved', 'Paused', 'WrongChain', 'SenderMismatch', 'NotSingleCall', 'WrongTarget',
  'NonZeroValue', 'WrongSelector', 'GasLimitTooHigh', 'InsufficientBudget'];

const CTX = '(uint256 chainId, address sender, uint64 nonce, uint64 gasLimit, uint256 maxFeePerGas, uint256 effectivePriorityFeePerGas, (address to, uint256 value, bytes data)[] calls, bytes payerData)';
const sponsor = new Interface([
  `function willPay(${CTX} ctx) returns (bool)`,
  `function checkPayment(${CTX} ctx) view returns (uint8 decision, uint256 reserveWei, uint256 remainingWei)`,
  'function remainingBudgetWei(address) view returns (uint256)',
  'function paused() view returns (bool)',
]);
const app = new Interface(['function run(uint256 input) returns (uint256)']);

const envFile = process.argv[2] || [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', 'cohort_111.env')].find(f => fs.existsSync(f));
if (!envFile) { console.error('usage: node scripts/decline-probe.cjs [envFile]  (default .env)'); process.exit(1); }
const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/)
  .filter(l => /^\s*PRIVATE_KEY_[ABC]\s*=/.test(l))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));

const p = new JsonRpcProvider(RPC);

(async () => {
  const [paused] = sponsor.decodeFunctionResult('paused', await p.call({ to: SPONSOR, data: sponsor.encodeFunctionData('paused') }));
  console.log('ChallengeSponsor paused:', paused);
  for (const k of ['A', 'B', 'C']) {
    const addr = new Wallet(env['PRIVATE_KEY_' + k]).address;
    const nonce = await p.getTransactionCount(addr);
    const ctx = [688689n, addr, BigInt(nonce), 150000n, 1_000_000_000n, 0n,
      [[APP, 0n, app.encodeFunctionData('run', [1n])]], '0x'];
    console.log(`\n== ${k} ${addr}`);
    const [budget] = sponsor.decodeFunctionResult('remainingBudgetWei',
      await p.call({ to: SPONSOR, data: sponsor.encodeFunctionData('remainingBudgetWei', [addr]) }));
    console.log('  budgetWei:', budget.toString());
    const cp = sponsor.decodeFunctionResult('checkPayment',
      await p.call({ to: SPONSOR, data: sponsor.encodeFunctionData('checkPayment', [ctx]) }));
    console.log('  checkPayment:', DECISIONS[Number(cp[0])], 'reserve', cp[1].toString());
    const data = sponsor.encodeFunctionData('willPay', [ctx]);
    try {
      const ret = await p.call({ from: addr, to: SPONSOR, data });
      console.log('  willPay eth_call returns:', sponsor.decodeFunctionResult('willPay', ret)[0]);
    } catch (e) { console.log('  willPay eth_call ERR:', e.shortMessage || e.message); }
    try {
      const al = await p.send('eth_createAccessList', [{ from: addr, to: SPONSOR, data, gas: toBeHex(300000) }, 'latest']);
      console.log('  accessList:', JSON.stringify(al.accessList), al.error ? 'error: ' + al.error : '');
    } catch (e) { console.log('  accessList ERR:', e.shortMessage || e.message); }
  }
})().catch(e => console.log('FATAL', e.shortMessage || e.message));
