// An in-memory "node" for contract tests: real EVM (ethereumjs, Cancun), the provider surface Lanes uses
// (call, getCode, getBalance, getTransactionCount, getStorage, send: eth_chainId / eth_getBlockByNumber /
// eth_createAccessList / eth_call). Contracts are compiled from contracts/*.sol with the deployment settings.
// No chain, no keys: `npm test` runs the sponsor fixtures through audit() and analyze() end to end.
import { createRequire } from 'node:module';
import { createEVM } from '@ethereumjs/evm';
import { createCustomCommon, Mainnet, Hardfork } from '@ethereumjs/common';
import { SimpleStateManager } from '@ethereumjs/statemanager';
import { Account, createAddressFromString, hexToBytes, bytesToHex, setLengthLeft, bytesToBigInt } from '@ethereumjs/util';
import { ContractFactory, getAddress, toBeHex, getCreateAddress, AbiCoder } from 'ethers';

const require = createRequire(import.meta.url);
const { compile } = require('../scripts/compile.cjs');

const BLOCK = { number: 1000n, timestamp: 1_765_000_000n, miner: '0x' + '0'.repeat(39) + 'c', gasLimit: 1_000_000_000n, baseFee: 1_000_000_000n };
const addr = a => createAddressFromString(getAddress(a));
const word = k => setLengthLeft(hexToBytes(toBeHex(BigInt(k), 32)), 32);

export async function localNode() {
  const common = createCustomCommon({ chainId: 688689 }, Mainnet, { hardfork: Hardfork.Cancun });
  const sm = new SimpleStateManager({ common });
  const evm = await createEVM({ common, stateManager: sm });
  const deployer = '0x' + 'de'.repeat(20);
  let deployNonce = 0;
  const header = {
    number: BLOCK.number, coinbase: addr(BLOCK.miner), timestamp: BLOCK.timestamp, difficulty: 0n,
    prevRandao: new Uint8Array(32), gasLimit: BLOCK.gasLimit, baseFeePerGas: BLOCK.baseFee, getBlobGasPrice: () => 1n,
  };

  async function run({ from, to, data }, onStep) {
    await sm.checkpoint();
    const h = onStep ? (s, r) => { onStep(s); r?.(); } : null;
    if (h) evm.events.on('step', h);
    try {
      const res = await evm.runCall({ caller: addr(from), origin: addr(from), to: addr(to), data: hexToBytes(data), gasLimit: 1_000_000n, gasPrice: BLOCK.baseFee, block: { header } });
      return res.execResult;
    } finally {
      if (h) evm.events.off('step', h);
      await sm.revert(); // calls never change state
    }
  }

  const node = {
    /** Ensure an account exists (Pharos needs activated senders). */
    async fund(a, balance = 10n ** 16n, nonce = 1n) { await sm.putAccount(addr(a), new Account(nonce, balance)); },
    async deploy(name, args = []) {
      const { abi, bytecode } = compile(name);
      const initcode = (await new ContractFactory(abi, bytecode).getDeployTransaction(...args)).data;
      const at = getCreateAddress({ from: deployer, nonce: deployNonce++ });
      const res = await evm.runCall({ caller: addr(deployer), data: hexToBytes(initcode), gasLimit: 10_000_000n, block: { header } });
      if (res.execResult.exceptionError) throw new Error(`deploy ${name}: ${res.execResult.exceptionError.error}`);
      const created = res.createdAddress.toString();
      if (created.toLowerCase() !== at.toLowerCase()) { /* ethereumjs uses its own nonce; fine */ }
      return { address: getAddress(created), abi };
    },
    async putCode(a, code) { await sm.putAccount(addr(a), new Account(0n, 0n)); await sm.putCode(addr(a), hexToBytes(code)); },
    /** Apply a call permanently (like a mined tx) — for tests that need state changes. */
    async exec({ from, to, data }) {
      const res = await evm.runCall({ caller: addr(from), origin: addr(from), to: addr(to), data: hexToBytes(data), gasLimit: 1_000_000n, gasPrice: BLOCK.baseFee, block: { header } });
      return res.execResult;
    },

    // ---- provider surface ----
    async getBlockNumber() { return Number(BLOCK.number); },
    async getBlock() { return { number: Number(BLOCK.number), baseFeePerGas: BLOCK.baseFee, timestamp: Number(BLOCK.timestamp) }; },
    async getCode(a) { return bytesToHex(await sm.getCode(addr(a))); },
    async getBalance(a) { return (await sm.getAccount(addr(a)))?.balance ?? 0n; },
    async getTransactionCount(a) { return Number((await sm.getAccount(addr(a)))?.nonce ?? 0n); },
    async getStorage(a, k) { return toBeHex(bytesToBigInt(await sm.getStorage(addr(a), word(k))), 32); },
    async getLogs() { return []; },
    async call({ from, to, data }) {
      const r = await run({ from: from ?? deployer, to, data });
      if (r.exceptionError) { const e = new Error('execution reverted'); e.code = 'CALL_EXCEPTION'; e.data = bytesToHex(r.returnValue); throw e; }
      return bytesToHex(r.returnValue);
    },
    async send(method, params) {
      if (method === 'eth_chainId') return '0xa8231';
      if (method === 'eth_blockNumber') return toBeHex(BLOCK.number);
      if (method === 'eth_getBlockByNumber')
        return { number: toBeHex(BLOCK.number), timestamp: toBeHex(BLOCK.timestamp), miner: BLOCK.miner, mixHash: '0x' + '0'.repeat(64), gasLimit: toBeHex(BLOCK.gasLimit), baseFeePerGas: toBeHex(BLOCK.baseFee) };
      if (method === 'eth_call') return node.call(params[0]);
      if (method === 'eth_createAccessList') {
        const touched = new Map();
        const touch = (a, k) => { const x = getAddress(a); if (!touched.has(x)) touched.set(x, new Set()); if (k !== undefined) touched.get(x).add(toBeHex(k, 32)); };
        const r = await run(params[0], s => {
          const top = i => s.stack[s.stack.length - 1 - i];
          const here = s.address.toString();
          if (s.opcode.name === 'SLOAD' || s.opcode.name === 'SSTORE') touch(here, top(0));
          else if (['CALL', 'STATICCALL', 'DELEGATECALL', 'CALLCODE', 'BALANCE', 'EXTCODESIZE', 'EXTCODEHASH', 'EXTCODECOPY'].includes(s.opcode.name))
            touch(toBeHex(top(s.opcode.name.startsWith('EXT') || s.opcode.name === 'BALANCE' ? 0 : 1) & ((1n << 160n) - 1n), 20));
        });
        return { accessList: [...touched].map(([address, ks]) => ({ address, storageKeys: [...ks] })), gasUsed: toBeHex(r.executionGasUsed), ...(r.exceptionError ? { error: 'execution reverted' } : {}) };
      }
      throw new Error('localnode: unsupported ' + method);
    },
  };
  return node;
}

export const coder = AbiCoder.defaultAbiCoder();
