// Verify a deployed fixture's source on the Atlantic explorer (SocialScan, etherscan-style API).
//   node scripts/verify-explorer.cjs <deployments/x-688689.json>
// Uses the exact compiler + settings from compile.cjs (standard-json input), plus ABI-encoded constructor args.
const fs = require('fs');
const path = require('path');
const { ContractFactory } = require('ethers');
const { compile, ROOT } = require('./compile.cjs');

const API = 'https://api.socialscan.io/pharos-atlantic-testnet/v1/explorer/command_api/contract';

(async () => {
  const dep = JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), 'utf8'));
  const { abi, bytecode, input, compiler } = compile(dep.contract);
  const args = dep.constructorArgs ?? [];
  const deployData = (await new ContractFactory(abi, bytecode).getDeployTransaction(...args)).data;
  const ctorArgs = deployData.slice(bytecode.length); // hex without 0x
  const body = new URLSearchParams({
    module: 'contract', action: 'verifysourcecode',
    contractaddress: dep.address, sourceCode: JSON.stringify(input), codeformat: 'solidity-standard-json-input',
    contractname: `${dep.contract}.sol:${dep.contract}`, compilerversion: 'v' + compiler.replace(/\.Emscripten.*$/, ''),
    constructorArguements: ctorArgs, constructorArguments: ctorArgs,
  });
  const r = await fetch(API, { method: 'POST', body });
  const j = await r.json().catch(async () => ({ raw: await r.text() }));
  console.log(dep.contract, dep.address, '→', JSON.stringify(j));
  if (j.status === '1' && j.result) {
    for (let i = 0; i < 10; i++) {
      await new Promise(res => setTimeout(res, 4000));
      const s = await (await fetch(`${API}?module=contract&action=checkverifystatus&guid=${encodeURIComponent(j.result)}`)).json().catch(() => ({}));
      console.log('  status:', JSON.stringify(s));
      if (s.status === '1' || /fail|already/i.test(s.result ?? '')) break;
    }
  }
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
