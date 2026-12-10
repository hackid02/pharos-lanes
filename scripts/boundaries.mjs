#!/usr/bin/env node
// Lanes × starter-kit katas: predict every boundary step before it is sent, then verify against receipts.
//
//   node scripts/boundaries.mjs predict [--kit ../pharos-ref/starter-kit]
//       Runs kata 01 + 02 in preview mode (nothing is sent), takes the exact tx each step would sign
//       (sender, data, payerData, nonce, gasLimit, maxFeePerGas) and runs `pharos-lanes preflight` on it.
//       → evidence/boundary-predictions.json
//
//   node scripts/boundaries.mjs verify [--kit ../pharos-ref/starter-kit]
//       After `npm run challenge:01 -- --broadcast` and `challenge:02 -- --broadcast` in the kit: reads the
//       kit's evidence, compares each receipt with the prediction, and diffs sponsor storage N-1 → N.
//       → evidence/boundary-verification.md (+ copies of the kit evidence under evidence/kit/)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LanesProvider, preflight, writeEvidence } from '../dist/index.js';


const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const cmd = args[0];
const kitIdx = args.indexOf('--kit');
const KIT = path.resolve(ROOT, kitIdx >= 0 ? args[kitIdx + 1] : '../pharos-ref/starter-kit');
const EVIDENCE = path.join(ROOT, 'evidence');
const PRED_FILE = path.join(EVIDENCE, 'boundary-predictions.json');
const SPONSOR = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
const EXPLORER = 'https://atlantic.pharosscan.xyz/tx/';
const p = new LanesProvider(process.env.PHAROS_RPC_URL || 'https://atlantic.dplabs-internal.com');


function runKataPreview(n) {
  const out = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', '-s', `challenge:${n}`], {
    cwd: KIT, encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000,
  });
  return JSON.parse(out.slice(out.indexOf('{')));
}

const STEPS = {
  '01': ['cSpoofAttempt', 'aTamperAttempt', 'bControlAttempt'],
  '02': ['aRevertStep', 'bControlStep'],
};
const EXPECT = {
  'c-spoof-payerdata': 'declined',
  'a-tamper': 'declined',
  'b-control': 'approved',
  'a-approved-then-reverts': 'approved-then-reverts',
};

async function predict() {
  const predictions = { generatedAt: new Date().toISOString(), kit: path.relative(ROOT, KIT), steps: [] };
  for (const [kata, keys] of Object.entries(STEPS)) {
    console.error(`kata ${kata}: preview…`);
    const j = runKataPreview(kata);
    for (const key of keys) {
      const s = j[key];
      if (!s?.label) continue;
      console.error(`  preflight ${s.label} (${s.sender.slice(0, 8)}…)`);
      const r = await preflight(p, {
        sender: s.sender, sponsor: s.payer, target: s.to, data: s.data, value: BigInt(s.valueWei ?? 0),
        payerData: s.payerData, gasLimit: BigInt(s.gasSizing.chosenGasLimit), maxFeePerGas: BigInt(s.gasSizing.maxFeePerGas),
        history: 0,
      });
      const dec = r.checks.find(c => c.id === 'sponsor-decision');
      const sim = r.checks.find(c => c.id === 'target-sim');
      const approved = dec?.status === 'pass';
      const reverts = sim?.status === 'fail';
      predictions.steps.push({
        kata, step: key, label: s.label, sender: s.sender, nonce: s.nonce,
        inputs: { to: s.to, data: s.data, valueWei: s.valueWei, payerData: s.payerData, gasLimit: s.gasSizing.chosenGasLimit, maxFeePerGas: s.gasSizing.maxFeePerGas },
        kitPolicyPreview: s.policyPreview?.decision ?? null,
        lanes: {
          verdict: r.verdict,
          sponsorApproves: approved,
          targetReverts: reverts,
          predictedOutcome: !approved ? 'declined' : reverts ? 'approved-then-reverts' : 'approved',
          decisionDetail: dec?.detail, targetDetail: sim?.detail, reservePros: r.plan.reservePros,
        },
        expected: EXPECT[s.label] ?? null,
        atBlock: r.block,
      });
    }
  }
  fs.mkdirSync(EVIDENCE, { recursive: true });
  fs.writeFileSync(PRED_FILE, JSON.stringify(predictions, null, 2) + '\n');
  console.log('\n| Kata | Step | Lanes verdict | Lanes predicts | Kit preview | Expected |\n|---|---|---|---|---|---|');
  for (const s of predictions.steps)
    console.log(`| ${s.kata} | ${s.label} | ${s.lanes.verdict} | ${s.lanes.predictedOutcome} | ${s.kitPolicyPreview} | ${s.expected} |`);
  console.log(`\n→ ${path.relative(ROOT, PRED_FILE)}`);
}

async function verify() {
  if (!fs.existsSync(PRED_FILE)) throw new Error('run `predict` first (before broadcasting)');
  const preds = JSON.parse(fs.readFileSync(PRED_FILE, 'utf8'));
  const files = { '01': 'challenge-01-isolation.json', '02': 'challenge-02-ledger-forensics.json' };
  const kitDir = path.join(EVIDENCE, 'kit');
  fs.mkdirSync(kitDir, { recursive: true });
  const L = ['# Boundary verification — Lanes prediction vs. on-chain receipt', '',
    `Predictions: [boundary-predictions.json](boundary-predictions.json) (generated ${preds.generatedAt}, before any tx was sent).`, '',
    '| Kata | Step | Lanes predicted | On-chain | Match | Fee bearer | Sponsor slots written (N-1 → N) | Tx |',
    '|---|---|---|---|---|---|---|---|'];
  let all = true;
  for (const [kata, f] of Object.entries(files)) {
    const fp = path.join(KIT, 'evidence', f);
    if (!fs.existsSync(fp)) { L.push(`| ${kata} | — | — | *(kit evidence ${f} missing — run with --broadcast)* | | | | |`); all = false; continue; }
    fs.copyFileSync(fp, path.join(kitDir, f));
    const j = JSON.parse(fs.readFileSync(fp, 'utf8'));
    for (const key of STEPS[kata]) {
      const s = j[key];
      const pr = preds.steps.find(x => x.kata === kata && x.step === key);
      const fz = s?.forensics;
      if (!s || !fz?.found) { L.push(`| ${kata} | ${s?.label ?? key} | ${pr?.lanes.predictedOutcome ?? '?'} | ${s?.outcome ?? 'missing'} | — | | | |`); all = false; continue; }
      const actual = fz.sponsorApproved === false ? 'declined' : fz.statusRaw === 0 ? 'approved-then-reverts' : 'approved';
      // b-control may be reused from an earlier run; its prediction was made for the then-current nonce.
      const match = pr ? pr.lanes.predictedOutcome === actual : false;
      if (!match) all = false;
      let slots = '—';
      try {
        const ev = await writeEvidence(p, fz.txHash);
        const sponsorWritten = (ev?.written ?? []).filter(k => k.startsWith(SPONSOR.toLowerCase()));
        slots = sponsorWritten.length ? sponsorWritten.map(k => '`' + k.split(':')[1].slice(0, 10) + '…`').join(', ') : 'none';
      } catch (e) { slots = `replay failed`; }
      L.push(`| ${kata} | ${s.label} | ${pr?.lanes.predictedOutcome ?? '?'} (${pr?.lanes.verdict ?? '?'}) | ${actual} (status ${fz.statusRaw}) | ${match ? '✅' : '❌'} | ${fz.feeBearer ?? '?'} | ${slots} | [${fz.txHash.slice(0, 10)}…](${EXPLORER}${fz.txHash}) |`);
    }
    L.push('', `Kit verdict for kata ${kata}: \`${JSON.stringify(j.verdict)}\``, '');
  }
  L.push('', all ? '**All Lanes predictions matched the chain.**' : '**Some steps are missing or did not match — see rows above.**');
  const out = path.join(EVIDENCE, 'boundary-verification.md');
  fs.writeFileSync(out, L.join('\n') + '\n');
  console.log(L.join('\n'));
  console.log(`\n→ ${path.relative(ROOT, out)}`);
}

(cmd === 'predict' ? predict() : cmd === 'verify' ? verify() : Promise.reject(new Error('usage: boundaries.mjs predict|verify [--kit <dir>]')))
  .then(() => process.exit(0))
  .catch(e => { console.error('error:', e.shortMessage || e.message); process.exit(1); });
