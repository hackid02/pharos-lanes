#!/usr/bin/env node
// One command for reviewers: re-derive every Lanes result from the chain and check it against what we claim.
//   npm run reproduce                    # no keys, nothing is sent (≈5 min on the public RPC)
//   npm run reproduce -- --env .env      # also preflight YOUR A/B/C senders (keys only derive addresses; still sends nothing)
//   npm run reproduce -- --quick         # skip the test suite
//   npm run reproduce -- --md out.md     # also write the summary as Markdown
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const quick = args.includes('--quick');
const envFile = opt('--env');
const mdOut = opt('--md');

const A = '0x53F494772e05f3E967ca8d739f6395D76cD43B3A';
const B = '0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4';
const C = '0x03582AC4EFc6603D419700d297664E9a7B440d13';
const S = {
  ChallengeSponsor: '0xfa219F1493D5ee63cEbC266327E40F0A299D431B',
  FaucetSponsor: '0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356',
  HotSlotSponsor: '0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA',
  ShardedSponsor: '0x7776Ae8a16DF6cFA8B97Bc30909a88a0eE1d92a3',
  RuleBreakerSponsor: '0x0D46093dbE0a8DD278e4109c771449EAb04F6cCD',
};
const ABC = [A, B, C].join(',');
const EXIT = { 0: 'exit 0', 2: 'exit 2 (SERIALIZED)', 3: 'exit 3 (WARN)', 4: 'exit 4 (BLOCK/FAIL)', 6: 'exit 6 (claim mismatch)' };

/** [label, what we claim, argv, expected exit code(s), optional stdout pattern] */
const steps = [
  ['verify', 'every committed on-chain claim re-derives from chain state', ['verify', 'evidence/claims.json'], [0], /(\d+)\/\1 claims hold/],
  ['check ChallengeSponsor', 'PARALLEL-SAFE (per-sender slot written, shared slot read-only)', ['check', '--sponsor', S.ChallengeSponsor, '--senders', ABC], [0], /PARALLEL-SAFE/],
  ['check HotSlotSponsor', 'SERIALIZED (slot 0 written by every sender)', ['check', '--sponsor', S.HotSlotSponsor, '--senders', `${A},${C}`, '--history', '0'], [2], /SERIALIZED/],
  ['check ShardedSponsor', 'PARALLEL-SAFE (the fix)', ['check', '--sponsor', S.ShardedSponsor, '--senders', `${A},${C}`, '--history', '0'], [0], /PARALLEL-SAFE/],
  ['audit ChallengeSponsor', 'PASS: follows every SPONSOR_POLICY_NOTES rule', ['audit', '--sponsor', S.ChallengeSponsor, '--senders', ABC], [0], /PASS/],
  ['audit ShardedSponsor', 'PASS', ['audit', '--sponsor', S.ShardedSponsor, '--senders', `${A},${C}`], [0], /PASS/],
  ['audit HotSlotSponsor', 'FAIL: write-set (slot 0 shared)', ['audit', '--sponsor', S.HotSlotSponsor, '--senders', `${A},${C}`], [4], /⛔ write-set/],
  ['audit RuleBreakerSponsor', 'FAIL: identity + clock + external call + hot slots', ['audit', '--sponsor', S.RuleBreakerSponsor, '--senders', `${A},${C}`], [4], /⛔ identity[\s\S]*⛔ deterministic[\s\S]*⛔ external-calls[\s\S]*⛔ write-set/],
  ['audit FaucetSponsor', 'FAIL: deterministic (reads TIMESTAMP for its daily allowance)', ['audit', '--sponsor', S.FaucetSponsor, '--senders', `${A},${C}`], [4], /⛔ deterministic\s+willPay executes TIMESTAMP/],
  ['preflight A', 'GO or WARN: A can be sponsored now', ['preflight', '--sender', A, '--peers', B, '--history', '0'], [0, 3], /Verdict: (✅ GO|⚠️  WARN)/],
  ['preflight C', 'BLOCK: zero quota, sponsor declines, C would pay', ['preflight', '--sender', C, '--history', '0'], [4], /Sponsor decision\s+willPay → false/],
  ['preflight A @ 10 gwei', 'WARN fee-reserve: eth_gasPrice burns ~10× the quota it costs', ['preflight', '--sender', A, '--max-fee', '10', '--history', '0'], [3], /Quota per call/],
  ['edge A', 'exact edges: gasLimit 300000 approved / 300001 declined; reserve == budget approved, more declined', ['edge', '--sender', A], [0], /✅ Rule: approve iff gasLimit ≤ 300000 and gasLimit × maxFeePerGas ≤ remaining budget/],
  ['edge C', 'no edge: C has zero budget, willPay declines everything', ['edge', '--sender', C], [0], /InsufficientBudget/],
  ['watch ChallengeSponsor', 'registry health readable (locked, water level, runway)', ['watch', '--sponsor', S.ChallengeSponsor], [0, 3, 4], /water ~/],
];
if (envFile) {
  for (const who of ['A', 'B', 'C'])
    steps.push([`preflight your ${who}`, 'your own sender, read-only (nothing is sent)', ['preflight', '--sender', who, '--env', envFile, '--history', '0'], [0, 3, 4], /Verdict:/]);
}

const cli = path.join(ROOT, 'dist', 'cli.js');
if (!fs.existsSync(cli)) {
  console.log('building (npm run build)…');
  const b = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (b.status !== 0) process.exit(1);
}

const results = [];
const run = (label, claim, fn) => {
  const t0 = Date.now();
  process.stdout.write(`▶ ${label.padEnd(28)} `);
  const r = fn();
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  results.push({ label, claim, ...r, secs });
  console.log(`${r.ok ? '✅' : '❌'} ${r.got} (${secs}s)`);
  if (!r.ok && r.tail) console.log(r.tail.split('\n').slice(-12).map(l => '    ' + l).join('\n'));
};

if (!quick) run('npm test', 'unit + contract tests (in-memory EVM, no chain)', () => {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test', '--silent'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const pass = out.match(/ℹ pass (\d+)/)?.[1], fail = out.match(/ℹ fail (\d+)/)?.[1];
  return { ok: r.status === 0, got: `${pass ?? '?'} passed, ${fail ?? '?'} failed`, tail: out };
});

for (const [label, claim, argv, codes, pattern] of steps) run(label, claim, () => {
  const r = spawnSync(process.execPath, [cli, ...argv], { cwd: ROOT, encoding: 'utf8', timeout: 600_000 });
  const out = r.stdout ?? '';
  const okCode = codes.includes(r.status);
  const okText = !pattern || pattern.test(out);
  const summary = out.match(/(\d+\/\d+ claims hold)|Verdict: [^\n]*/)?.[0]?.replace(/ — .*/, '') ?? EXIT[r.status] ?? `exit ${r.status}`;
  return { ok: okCode && okText, got: `${summary}${okCode ? '' : ` [${EXIT[r.status] ?? `exit ${r.status}`}, expected ${codes.join('/')}]`}`, tail: out + (r.stderr ?? '') };
});

const ok = results.filter(r => r.ok).length;
console.log(`\n${ok === results.length ? '✅' : '❌'} ${ok}/${results.length} reproduced.${ok === results.length ? ' Every claim above was re-derived from chain state on this machine.' : ''}\n`);
if (mdOut) {
  const md = ['### Lanes reproduce', '', `Run ${new Date().toISOString()} · \`npm run reproduce\` · ${ok}/${results.length} reproduced`, '',
    '| | Step | Claim | Result | Time |', '|---|---|---|---|---|',
    ...results.map(r => `| ${r.ok ? '✅' : '❌'} | ${r.label} | ${r.claim} | ${r.got.replace(/\|/g, '\\|')} | ${r.secs}s |`)].join('\n');
  fs.writeFileSync(mdOut, md + '\n');
  console.log(`wrote ${mdOut}`);
}
process.exit(ok === results.length ? 0 : 1);
