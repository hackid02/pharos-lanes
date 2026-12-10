#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { Wallet, getAddress, parseUnits, formatUnits } from 'ethers';
import { LanesProvider } from './provider.js';
import { preflight, PreflightResult, CheckStatus } from './preflight.js';
import { footprint } from './footprint.js';
import { recentSponsoredTxs, writeEvidence, WriteEvidence, HISTORY_LOOKBACK_BLOCKS } from './history.js';
import { analyze, Report } from './analyze.js';
import { attribute, Attribution } from './attribute.js';
import { verifyClaims, Claim, ClaimResult } from './verify.js';

const DEFAULTS = {
  rpc: 'https://atlantic.dplabs-internal.com',
  sponsor: '0xfa219F1493D5ee63cEbC266327E40F0A299D431B', // ChallengeSponsor
  target: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983', // ReferenceApp
  data: '0xa444f5e90000000000000000000000000000000000000000000000000000000000000001', // run(1)
};

const HELP = `pharos-lanes — preflight & parallel-safety diagnostics for Pharos sponsored (0x53) transactions

Usage:
  pharos-lanes preflight --sender <addr|A> [options]   Everything to check before signing one sponsored tx:
      sender activation, fee floor, payer exit, gas-price cap (errcode 165), water level,
      gas sizing / quota bloat, sponsor decision + reason, quota headroom, target revert
      (which would still burn quota), the node's own sponsored simulation, and parallel safety.
      Exit: 0 GO, 3 WARN, 4 BLOCK.
  pharos-lanes check --senders <list> [options]        Parallel-safety report across several senders.
      Exit: 0 safe/at-risk, 2 serialized.
  pharos-lanes attribute <txhash>[,<txhash>...]        Who REALLY paid for mined txs: sender balance N-1 -> N,
      nonce, fee, quota delta. Never trusts receipt.payer (declined txs name the sponsor too).
      Says UNRESOLVED instead of guessing. Exit: 0, or 5 if any tx is unresolved.
  pharos-lanes verify [claims.json]                    Re-check every committed claim against the chain
      (default: evidence/claims.json). Exit: 0 all hold, 6 any mismatch.

Preflight-only options:
  --sender <addr|A>   The sender to check
  --peers <list>      Other senders to test parallel safety against
  --value <wei>       Native value of the call (default 0)
  --payer-data <hex>  payerData for the sponsor (default 0x)
  (--gas / --max-fee default to the recommended estimate×1.2 / max(eth_gasPrice, baseFee))

Options:
  --senders <list>    Comma-separated addresses, or A,B,C to load PRIVATE_KEY_A.. from --env
  --env <file>        Env file holding PRIVATE_KEY_* (default: .env). Keys are only used to derive addresses.
  --sponsor <addr>    Sponsor (payer) contract       (default: ChallengeSponsor)
  --target <addr>     Target contract of the call    (default: ReferenceApp)
  --data <hex>        Calldata for the target        (default: run(1))
  --gas <n>           gasLimit for the sponsored tx  (default: 150000)
  --max-fee <gwei>    maxFeePerGas in gwei           (default: 1)
  --tx <hashes>       Comma-separated sponsored tx hashes to use as write evidence
  --history <n>       Also auto-find up to n recent sponsored txs from the sponsor's logs (default: 3, 0 = off)
  --rpc <url>         RPC URL (default: Atlantic public RPC, or $PHAROS_RPC_URL)
  --json              Print the full report as JSON
  --md                Print a Markdown report (for docs / submission proof)

Nothing is ever sent: every check is eth_call / eth_createAccessList / eth_getStorageAt / receipts.`;

function loadEnv(file: string): Record<string, string> {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter(l => /^\s*[A-Z0-9_]+\s*=/.test(l))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));
}

function resolveSenders(list: string, env: Record<string, string>): string[] {
  return list.split(',').map(s => s.trim()).filter(Boolean).map(s => {
    if (/^0x[0-9a-fA-F]{40}$/.test(s)) return getAddress(s);
    const key = env[`PRIVATE_KEY_${s.toUpperCase()}`];
    if (!key) throw new Error(`Sender "${s}" is not an address and PRIVATE_KEY_${s.toUpperCase()} was not found in the env file (--env, default .env). Pass a 0x address, or copy .env.example to .env and fill it in.`);
    return new Wallet(key).address;
  });
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const shortSlot = (k: string) => { const [a, s] = k.split(':'); return `${short(a)} ${s.replace(/^0x0{60,}/, '0x…')}`.replace(/(0x[0-9a-f]{6})[0-9a-f]{50,}([0-9a-f]{4})$/, '$1…$2'); };

function printReport(r: Report, labels: Map<string, string>) {
  const name = (a: string) => labels.get(a) ? `${labels.get(a)} ${short(a)}` : short(a);
  console.log('\nSenders');
  for (const f of r.senders) {
    const d = f.approved === null ? `error: ${f.approveError}` : f.approved ? 'APPROVED' : 'declined';
    console.log(`  ${name(f.sender).padEnd(20)} willPay → ${d.padEnd(9)} sponsor slots ${f.sponsorSlots.length}, target slots ${f.targetSlots.length}${f.targetError ? ` (target: ${f.targetError})` : ''}`);
  }
  console.log('\nSlots');
  for (const s of r.slots.sort((x, y) => (x.scope === y.scope ? 0 : x.scope === 'shared' ? -1 : 1))) {
    const who = s.scope === 'shared' ? 'all/many' : s.senders.map(a => labels.get(a) ?? short(a)).join(',');
    console.log(`  ${shortSlot(s.slot).padEnd(34)} ${s.where.join('+').padEnd(15)} ${s.scope.padEnd(11)} ${s.access.padEnd(16)} ${who}`);
  }
  console.log(`\nWrite evidence (${r.evidence.length} real tx${r.evidence.length === 1 ? '' : 's'}, storage diff N-1 → N)`);
  for (const e of r.evidence) console.log(`  ${e.tx.slice(0, 12)}… block ${e.block}: ${e.written.length} written, ${e.unchanged.length} unchanged`);
  if (!r.evidence.length) console.log('  none — written/read-only can\'t be proven; pass --tx or --history');

  console.log('\nConflicts');
  if (!r.conflicts.length) console.log('  none');
  for (const c of r.conflicts) console.log(`  ${name(c.a)} × ${name(c.b)}: ${c.slots.length} shared slot(s) ${c.proven ? 'WRITTEN (proven)' : 'not proven read-only'}`);

  const msg = {
    'parallel-safe': '✅ PARALLEL-SAFE — senders touch no shared written slot; their txs can run in separate lanes.',
    'serialized': '⛔ SERIALIZED — senders share a slot that is written; their txs will run one after another.',
    'at-risk': '⚠️  AT RISK — senders share slots with no read-only proof; add --tx evidence to confirm.',
  }[r.verdict];
  console.log(`\nVerdict: ${msg}\n`);
}

const EXPLORER = 'https://atlantic.pharosscan.xyz';
const VERDICT_MD: Record<Report['verdict'], string> = {
  'parallel-safe': '✅ **PARALLEL-SAFE**: senders touch no shared written slot.',
  'serialized': '⛔ **SERIALIZED**: senders share a slot that is written; their txs run one after another.',
  'at-risk': '⚠️ **AT RISK**: senders share slots with no read-only proof.',
};

function markdownReport(r: Report, labels: Map<string, string>, sponsor: string, target: string, block: number): string {
  const code = (x: string) => '`' + x + '`';
  const name = (a: string) => (labels.get(a) ? `${labels.get(a)} ${code(a)}` : code(a));
  const L: string[] = [];
  L.push(`### Lanes report: sponsor ${code(sponsor)}`, '');
  L.push(`Target ${code(target)} · checked at block ${block} · Pharos Atlantic (688689)`, '');
  L.push(`**Verdict:** ${VERDICT_MD[r.verdict]}`, '');
  L.push('| Sender | willPay | Sponsor slots | Target slots |', '|---|---|---|---|');
  for (const f of r.senders) {
    const d = f.approved === null ? 'error' : f.approved ? 'approved' : 'declined';
    L.push(`| ${name(f.sender)} | ${d} | ${f.sponsorSlots.length} | ${f.targetSlots.length} |`);
  }
  L.push('', '| Contract | Slot | Touched by | Scope | Access |', '|---|---|---|---|---|');
  for (const s of r.slots) {
    const [a, k] = s.slot.split(':');
    const who = s.scope === 'shared' ? 'all checked senders' : s.senders.map(x => labels.get(x) ?? x).join(', ');
    L.push(`| ${code(a)} | ${code(k)} | ${s.where.join(' + ')} (${who}) | ${s.scope} | ${s.access} |`);
  }
  L.push('', '**Write evidence** (storage diff, block N-1 → N):', '');
  if (!r.evidence.length) L.push('- none');
  for (const e of r.evidence) L.push(`- [${code(e.tx)}](${EXPLORER}/tx/${e.tx}) (block ${e.block}): ${e.written.length} written, ${e.unchanged.length} unchanged`);
  if (r.conflicts.length) {
    L.push('', '**Conflicts:**', '');
    for (const c of r.conflicts) {
      const slots = c.slots.map(x => code(x.split(':')[1])).join(', ');
      L.push(`- ${name(c.a)} × ${name(c.b)}: ${slots} ${c.proven ? '(written, proven)' : '(not proven read-only)'}`);
    }
  }
  return L.join('\n');
}

const ICON: Record<CheckStatus, string> = { pass: '✅', warn: '⚠️ ', fail: '⛔', info: 'ℹ️ ' };
const VERDICT_TEXT: Record<PreflightResult['verdict'], string> = {
  GO: '✅ GO — safe to sign and send.',
  WARN: '⚠️  WARN — will likely work, but read the warnings first.',
  BLOCK: '⛔ BLOCK — do not send: it would be rejected, declined (sender pays), or burn quota for nothing.',
};

function printPreflight(r: PreflightResult, labels: Map<string, string>) {
  const who = labels.get(r.sender) ? `${labels.get(r.sender)} ${r.sender}` : r.sender;
  console.log(`\nPreflight  sender ${who}\n           sponsor ${r.sponsor} · block ${r.block}\n`);
  for (const c of r.checks) {
    console.log(`  ${ICON[c.status]} ${c.title.padEnd(17)} ${c.detail}`);
    if (c.fix && (c.status === 'fail' || c.status === 'warn')) console.log(`     ${''.padEnd(17)} → ${c.fix}`);
  }
  const pl = r.plan;
  console.log(`\n  Plan: gasLimit ${pl.gasLimit}${pl.recommendedGasLimit ? ` (recommended ${pl.recommendedGasLimit})` : ''}, maxFeePerGas ${formatUnits(BigInt(pl.maxFeePerGas), 'gwei')} gwei → quota reserve ${pl.reservePros} PROS`);
  console.log(`\nVerdict: ${VERDICT_TEXT[r.verdict]}\n`);
}

function preflightMarkdown(r: PreflightResult, labels: Map<string, string>): string {
  const code = (x: string) => '`' + x + '`';
  const who = labels.get(r.sender) ? `${labels.get(r.sender)} ${code(r.sender)}` : code(r.sender);
  const L = [
    `### Lanes preflight: ${who} → sponsor ${code(r.sponsor)}`, '',
    `Block ${r.block} · Pharos Atlantic (688689) · **Verdict: ${r.verdict}**`, '',
    '| | Check | Result | Fix |', '|---|---|---|---|',
    ...r.checks.map(c => `| ${ICON[c.status].trim()} | ${c.title} | ${c.detail.replace(/\|/g, '\\|')} | ${c.fix && c.status !== 'pass' && c.status !== 'info' ? c.fix : ''} |`),
    '',
    `**Plan:** gasLimit ${code(r.plan.gasLimit)}${r.plan.recommendedGasLimit ? ` (recommended ${code(r.plan.recommendedGasLimit)}, estimate ${code(r.plan.estimatedGas ?? '?')})` : ''}, ` +
      `maxFeePerGas ${code(formatUnits(BigInt(r.plan.maxFeePerGas), 'gwei') + ' gwei')} → quota reserve ${code(r.plan.reservePros + ' PROS')}`,
  ];
  return L.join('\n');
}

const OUTCOME_TEXT: Record<Attribution['outcome'], string> = {
  'sponsored-success': '✅ sponsored — payer paid',
  'sponsored-target-revert': '⚠️  sponsored, call reverted — payer paid, quota burned',
  'declined-sender-paid': '⛔ declined — SENDER paid',
  'direct': 'ℹ️  direct tx — sender paid',
  'unresolved': '❓ UNRESOLVED',
};

function printAttribution(a: Attribution) {
  const g = (w: string) => `${formatUnits(BigInt(w), 18)} PROS`;
  console.log(`\n${a.tx}\n  block ${a.block} · type ${a.type} · status ${a.status} · sender ${a.sender}${a.namedPayer ? ` · named payer ${a.namedPayer}` : ''}`);
  console.log(`  ${OUTCOME_TEXT[a.outcome]}  (fee bearer: ${a.feeBearer})`);
  console.log(`  fee ${g(a.feeWei)} = ${a.gasUsed} gas × ${formatUnits(BigInt(a.effectiveGasPrice), 'gwei')} gwei · sender balance Δ ${g(a.senderBalance.deltaWei)}` +
    (a.quota ? ` · quota Δ ${g(a.quota.deltaWei)} (reserve ${g(a.reserveWei)})` : ''));
  console.log(`  ${a.explanation}`);
  if (a.receiptPayerMisleading) console.log('  note: receipt.payer is set, but the sender paid — never attribute from the receipt label alone');
}

function attributionMarkdown(list: Attribution[]): string {
  const g = (w: string) => formatUnits(BigInt(w), 18);
  const L = ['| Tx | Block | Type | Status | Outcome | Fee bearer | Fee (PROS) | Sender Δ | Quota Δ |', '|---|---|---|---|---|---|---|---|---|'];
  for (const a of list) L.push(`| [\`${a.tx.slice(0, 10)}…\`](${EXPLORER}/tx/${a.tx}) | ${a.block} | ${a.type} | ${a.status} | ${a.outcome} | **${a.feeBearer}** | ${g(a.feeWei)} | ${g(a.senderBalance.deltaWei)} | ${a.quota ? g(a.quota.deltaWei) : '—'} |`);
  return L.join('\n');
}

function verifyMarkdown(rs: ClaimResult[], file: string, block: number): string {
  const ok = rs.filter(r => r.ok).length;
  const L = [`### Lanes verify: ${ok}/${rs.length} claims hold`, '', `Claims: \`${file}\` · re-derived from chain state at block ${block} · Pharos Atlantic (688689)`, '',
    '| | Claim | Tx | Checks |', '|---|---|---|---|'];
  for (const r of rs) L.push(`| ${r.ok ? '✅' : '❌'} | ${r.claim} | [\`${r.tx.slice(0, 10)}…\`](${EXPLORER}/tx/${r.tx}) | ${r.error ? `error: ${r.error}` : r.checks.map(c => `${c.ok ? '✓' : '✗'} ${c.what}${c.ok ? '' : ` (expected ${c.expected}, got ${c.actual})`}`).join('<br>')} |`);
  return L.join('\n');
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      senders: { type: 'string' }, env: { type: 'string', default: '.env' },
      sponsor: { type: 'string', default: DEFAULTS.sponsor }, target: { type: 'string', default: DEFAULTS.target },
      data: { type: 'string', default: DEFAULTS.data }, gas: { type: 'string' },
      'max-fee': { type: 'string' }, tx: { type: 'string' }, history: { type: 'string', default: '3' },
      sender: { type: 'string' }, peers: { type: 'string' }, value: { type: 'string' }, 'payer-data': { type: 'string' },
      rpc: { type: 'string' }, json: { type: 'boolean', default: false }, md: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' },
    },
  });
  const cmd = positionals[0];
  if (values.help || !['check', 'preflight', 'attribute', 'verify'].includes(cmd)) { console.log(HELP); process.exit(values.help ? 0 : 1); }

  const env = loadEnv(values.env!);
  const p = new LanesProvider(values.rpc ?? process.env.PHAROS_RPC_URL ?? DEFAULTS.rpc);

  if (cmd === 'attribute') {
    const hashes = positionals.slice(1).join(',').split(',').map(s => s.trim()).filter(Boolean);
    if (!hashes.length) throw new Error('usage: pharos-lanes attribute <txhash>[,<txhash>…]');
    const list: Attribution[] = [];
    for (const h of hashes) list.push(await attribute(p, h));
    if (values.json) console.log(JSON.stringify(list, null, 2));
    else if (values.md) console.log(attributionMarkdown(list));
    else { list.forEach(printAttribution); console.log(); }
    process.exit(list.some(a => a.feeBearer === 'UNRESOLVED') ? 5 : 0);
  }

  if (cmd === 'verify') {
    const file = positionals[1] ?? 'evidence/claims.json';
    if (!fs.existsSync(file)) throw new Error(`claims file ${file} not found`);
    const claims: Claim[] = JSON.parse(fs.readFileSync(file, 'utf8')).claims;
    const quiet = values.json || values.md;
    const rs = await verifyClaims(p, claims, c => { if (!quiet) console.error(`  verifying ${c.id}…`); });
    if (values.json) console.log(JSON.stringify(rs, null, 2));
    else if (values.md) console.log(verifyMarkdown(rs, file, await p.getBlockNumber()));
    else {
      for (const r of rs) {
        console.log(`\n${r.ok ? '✅' : '❌'} ${r.id} — ${r.claim}\n   ${EXPLORER}/tx/${r.tx}`);
        if (r.error) console.log(`   error: ${r.error}`);
        for (const c of r.checks) console.log(`   ${c.ok ? '✓' : '✗'} ${c.what}: ${c.actual}${c.ok ? '' : ` (expected ${c.expected})`}`);
      }
      console.log(`\n${rs.every(r => r.ok) ? '✅' : '❌'} ${rs.filter(r => r.ok).length}/${rs.length} claims hold against the chain.\n`);
    }
    process.exit(rs.every(r => r.ok) ? 0 : 6);
  }

  if (cmd === 'preflight') {
    if (!values.sender) throw new Error('--sender is required');
    const [sender] = resolveSenders(values.sender, env);
    const peers = values.peers ? resolveSenders(values.peers, env) : [];
    const labels = new Map<string, string>();
    [[values.sender, [sender]], [values.peers ?? '', peers]].forEach(([list, addrs]) =>
      (list as string).split(',').forEach((s, i) => { if (s.trim() && !s.trim().startsWith('0x')) labels.set((addrs as string[])[i], s.trim().toUpperCase()); }));
    if (!values.json && !values.md) console.error(`Preflight ${short(sender)} → sponsor ${short(values.sponsor!)} target ${short(values.target!)}…`);
    const r = await preflight(p, {
      sender, peers,
      sponsor: values.sponsor!, target: values.target!, data: values.data!,
      value: values.value ? BigInt(values.value) : 0n,
      payerData: values['payer-data'],
      gasLimit: values.gas ? BigInt(values.gas) : undefined,
      maxFeePerGas: values['max-fee'] ? parseUnits(values['max-fee'], 'gwei') : undefined,
      history: Number(values.history),
      txEvidence: (values.tx ?? '').split(',').map(s => s.trim()).filter(Boolean),
    });
    if (values.json) console.log(JSON.stringify(r, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2));
    else if (values.md) console.log(preflightMarkdown(r, labels));
    else printPreflight(r, labels);
    process.exit(r.verdict === 'BLOCK' ? 4 : r.verdict === 'WARN' ? 3 : 0);
  }

  if (!values.senders) throw new Error('--senders is required');
  values.gas ??= '150000';
  values['max-fee'] ??= '1';
  const senders = resolveSenders(values.senders, env);
  const labels = new Map<string, string>();
  values.senders.split(',').forEach((s, i) => { if (!s.trim().startsWith('0x')) labels.set(senders[i], s.trim().toUpperCase()); });

  const opts = {
    sponsor: getAddress(values.sponsor!),
    calls: [{ to: getAddress(values.target!), value: 0n, data: values.data! }],
    gasLimit: BigInt(values.gas!),
    maxFeePerGas: parseUnits(values['max-fee']!, 'gwei'),
  };
  const log = (m: string) => { if (!values.json && !values.md) console.error(m); };

  log(`Sponsor ${opts.sponsor}  target ${opts.calls[0].to}`);
  const fps = [];
  for (const s of senders) { log(`  footprint ${short(s)}…`); fps.push(await footprint(p, s, opts)); }

  const evidence: WriteEvidence[] = [];
  const tryTx = async (h: string) => {
    log(`  diffing storage around ${h.slice(0, 12)}…`);
    try {
      const e = await writeEvidence(p, h);
      if (e) { evidence.push(e); return true; }
      log(`    skipped: not found / not mined`);
    } catch (err: any) {
      const why = err.error?.message || err.info?.error?.message || err.shortMessage || err.message;
      log(`    skipped: replay at block N-1 failed (${why}) — often the sender wasn't activated yet`);
    }
    return false;
  };

  const explicit = [...new Set((values.tx ?? '').split(',').map(s => s.trim()).filter(Boolean))];
  for (const h of explicit) await tryTx(h);

  // --history n: keep going through recent sponsor txs until n of them replay successfully.
  const n = Number(values.history);
  if (n > 0) {
    log(`  searching sponsor logs for ${n} usable recent sponsored txs…`);
    const candidates = (await recentSponsoredTxs(p, opts.sponsor, HISTORY_LOOKBACK_BLOCKS, n * 4)).filter(h => !explicit.includes(h));
    let ok = 0;
    for (const h of candidates) { if (ok >= n) break; if (await tryTx(h)) ok++; }
  }

  const report = analyze(fps, evidence);
  if (values.json) console.log(JSON.stringify(report, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2));
  else if (values.md) console.log(markdownReport(report, labels, opts.sponsor, opts.calls[0].to, await p.getBlockNumber()));
  else printReport(report, labels);
  process.exit(report.verdict === 'serialized' ? 2 : 0);
}

main().catch(e => { console.error('error:', e.shortMessage || e.message); process.exit(1); });
