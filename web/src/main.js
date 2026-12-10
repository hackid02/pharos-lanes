// Lanes Inspector — the pharos-lanes library, bundled for the browser. Read-only: no keys, nothing is sent.
import { getAddress, parseUnits, formatUnits, formatEther } from 'ethers';
import {
  LanesProvider, preflight, footprint, writeEvidence, recentSponsoredTxs, analyze, attribute, verifyClaims,
} from '../../src/index.ts';
import claimsFile from '../../evidence/claims.json';

const RPC = 'https://atlantic.dplabs-internal.com';
const EXPLORER = 'https://atlantic.pharosscan.xyz';
const p = new LanesProvider(RPC);

const ADDR = {
  challenge: '0xfa219F1493D5ee63cEbC266327E40F0A299D431B',
  faucet: '0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356',
  hotslot: '0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA',
  app: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983',
  A: '0x53F494772e05f3E967ca8d739f6395D76cD43B3A',
  B: '0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4',
  C: '0x03582AC4EFc6603D419700d297664E9a7B440d13',
};
const LABEL = new Map([
  [ADDR.A, 'A'], [ADDR.B, 'B'], [ADDR.C, 'C'],
  [ADDR.challenge, 'ChallengeSponsor'], [ADDR.faucet, 'FaucetSponsor'], [ADDR.hotslot, 'HotSlotSponsor'], [ADDR.app, 'ReferenceApp'],
]);
const RUN1 = '0xa444f5e9' + '0'.repeat(63) + '1';
const RUN0 = '0xa444f5e9' + '0'.repeat(64);
const TX = {
  cDeclined: '0xb82510ae5c6e4a8b609fb119d13e499004ddb166cdd673b95ad0412bca4ad33c',
  aTamper: '0x7285853890d6a5fe00f6686747d679bfe61a8527c98238459cf4ea5ef3957891',
  bControl: '0x6ddfe86fa1a07c03c9615e0b7971e9c108f1c7d206aea39a3cb6da7a69b6d7d8',
  aRevert: '0x83685dae613c58f0046c4ff926331729b37f764c7ab2f55d25e6a98a4ace808d',
  aDirect: '0x08ef0c0025abd1c3b49e422c37407298ae0d2507b0fe75cee2bb343a31cb9d31',
  hotA: '0x7aef4f20dbb49167216291488388e042e65a210f5a368a5efecfada10b5ba26d',
  hotC: '0xecce05b664ae6c5430b16546cc6b9eab1d59ff05c949cdea77f5ded9ba5f7e92',
  warm1: '0x60764e4a1c677856afc7f3247fcd23839dbf09a2e9217de723fbf5f6e682368b',
  warm2: '0x2e1d2a6e537ca521f6c299e0cae38f2c57fa3cac9469698b5818cecf86c0f1e4',
};

const SAMPLES = {
  lanes: {
    challenge: { sponsor: ADDR.challenge, senders: [ADDR.A, ADDR.B, ADDR.C].join(', '), tx: [TX.bControl, TX.aRevert].join(', '), history: 0 },
    hotslot: { sponsor: ADDR.hotslot, senders: [ADDR.A, ADDR.C].join(', '), tx: [TX.hotA, TX.hotC].join(', '), history: 0 },
    faucet: { sponsor: ADDR.faucet, senders: [ADDR.A, ADDR.B, ADDR.C].join(', '), tx: [TX.warm1, TX.warm2].join(', '), history: 0 },
  },
  preflight: {
    go: { sender: ADDR.A, sponsor: ADDR.challenge, target: ADDR.app, data: RUN1, gas: '', maxFee: '', peers: '' },
    declined: { sender: ADDR.C, sponsor: ADDR.challenge, target: ADDR.app, data: RUN1, gas: '', maxFee: '', peers: '' },
    revert: { sender: ADDR.A, sponsor: ADDR.challenge, target: ADDR.app, data: RUN0, gas: '150000', maxFee: '10', peers: '' },
    cap: { sender: ADDR.A, sponsor: ADDR.challenge, target: ADDR.app, data: RUN1, gas: '', maxFee: '25', peers: '' },
    bloat: { sender: ADDR.A, sponsor: ADDR.challenge, target: ADDR.app, data: RUN1, gas: '300000', maxFee: '', peers: '' },
  },
  attribute: {
    all: { tx: [TX.cDeclined, TX.aTamper, TX.bControl, TX.aRevert, TX.aDirect].join('\n') },
    declined: { tx: TX.cDeclined },
    revert: { tx: TX.aRevert },
  },
};

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = a => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
const name = a => { try { const g = getAddress(a); return LABEL.get(g) ? `${LABEL.get(g)} ${short(g)}` : short(g); } catch { return a; } };
const slotShort = k => {
  const [a, s] = k.split(':');
  const sl = /^0x0{60,}/.test(s) ? '0x…' + s.replace(/^0x0+/, '') : `${s.slice(0, 8)}…${s.slice(-4)}`;
  return { contract: a, slot: sl === '0x…' ? '0x…0' : sl };
};
const list = v => v.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
const addrs = v => list(v).map(a => getAddress(a));
const txLink = h => `<a class="mono" href="${EXPLORER}/tx/${h}" target="_blank" rel="noopener">${short(h)}</a>`;
const pros = w => `${formatEther(BigInt(w))} PROS`;
const errMsg = e => e?.shortMessage || e?.error?.message || e?.message || String(e);

function fill(form, vals) { for (const [k, v] of Object.entries(vals)) { const el = form.elements[k]; if (el) el.value = v; } }
function busy(btn, statusEl, on, text = '') { btn.disabled = on; statusEl.textContent = text; }

function verdictBox(kind, badge, text) {
  return `<div class="verdict v-${kind}"><span class="badge">${esc(badge)}</span><p>${text}</p></div>`;
}

// ---------- tabs ----------
const tabs = [...document.querySelectorAll('.tabs button')];
function show(tab) {
  tabs.forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  document.querySelectorAll('.panel').forEach(pn => { pn.hidden = pn.dataset.panel !== tab; });
  try { history.replaceState(null, '', `#${tab}`); } catch { /* ignore */ }
}
tabs.forEach(b => b.addEventListener('click', () => show(b.dataset.tab)));
const initial = location.hash.slice(1);
if (tabs.some(b => b.dataset.tab === initial)) show(initial);

// ---------- network status ----------
async function ping() {
  const net = $('#net');
  try {
    const n = await p.getBlockNumber();
    net.className = 'net live';
    $('#net-text').innerHTML = `<span class="hide-sm">Atlantic · </span>block ${n.toLocaleString('en-US')}`;
  } catch {
    net.className = 'net down';
    $('#net-text').textContent = 'RPC unreachable';
  }
}
ping(); setInterval(ping, 12000);

// ---------- lane diagram ----------
function laneSvg(report, sponsor) {
  const fps = report.senders;
  const slots = report.slots;
  const shared = slots.filter(s => s.scope === 'shared');
  const own = new Map(fps.map(f => [f.sender, slots.filter(s => s.scope === 'per-sender' && s.senders.includes(f.sender))]));
  const maxOwn = Math.max(1, ...[...own.values()].map(v => v.length));
  const W = 900, LABEL_W = 150, LANE_H = 58, GAP = 12, TOP = 54, CHIP_W = 150;
  const ownW = Math.min(maxOwn, 2) * (CHIP_W + 8) + 10;
  const pillarX0 = LABEL_W + 14 + ownW + 30;
  const pillarW = Math.max(110, Math.min(170, (W - pillarX0 - 20) / Math.max(1, shared.length) - 14));
  const H = TOP + fps.length * (LANE_H + GAP) + 26;
  const laneY = i => TOP + i * (LANE_H + GAP);
  const color = acc => acc === 'written' ? 'var(--bad)' : acc === 'read-only' ? 'var(--ro)' : acc === 'inferred-written' ? 'var(--ok)' : 'var(--warn)';
  const out = [];
  out.push(`<svg class="lanes-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Lane diagram: each sender's storage footprint in sponsor ${esc(sponsor)}">`);
  out.push(`<text x="${LABEL_W + 14}" y="22" font-size="12" fill="var(--muted)" font-weight="600">EACH SENDER'S OWN SLOTS</text>`);
  if (shared.length) out.push(`<text x="${pillarX0}" y="22" font-size="12" fill="var(--muted)" font-weight="600">SHARED SLOTS (CROSS EVERY LANE THAT TOUCHES THEM)</text>`);

  fps.forEach((f, i) => {
    const y = laneY(i);
    out.push(`<rect x="${LABEL_W}" y="${y}" width="${W - LABEL_W - 6}" height="${LANE_H}" rx="10" fill="var(--lane)" stroke="var(--border)"/>`);
    const lbl = LABEL.get(f.sender);
    out.push(`<text x="8" y="${y + 24}" font-size="${lbl ? 20 : 13}" font-weight="700" fill="var(--text)">${esc(lbl ?? short(f.sender))}</text>`);
    out.push(`<text x="8" y="${y + 42}" font-size="11" fill="var(--muted)" font-family="var(--mono)">${esc(lbl ? short(f.sender) : '')}</text>`);
    const ap = f.approved === null ? ['error', 'var(--warn)'] : f.approved ? ['approved', 'var(--ok)'] : ['declined', 'var(--bad)'];
    out.push(`<text x="${lbl ? 40 : 8}" y="${y + (lbl ? 23 : 54)}" font-size="11" fill="${ap[1]}" font-weight="600">willPay ${ap[0]}</text>`);
    (own.get(f.sender) ?? []).slice(0, 2).forEach((s, j) => {
      const x = LABEL_W + 14 + j * (CHIP_W + 8);
      const c = s.access === 'read-only' ? 'var(--ro)' : s.access === 'unverified' ? 'var(--warn)' : 'var(--ok)';
      const { slot } = slotShort(s.slot);
      out.push(`<rect x="${x}" y="${y + 12}" width="${CHIP_W}" height="${LANE_H - 24}" rx="7" fill="var(--surface)" stroke="${c}" stroke-width="1.5"/>`);
      out.push(`<text x="${x + 10}" y="${y + 29}" font-size="11.5" font-family="var(--mono)" fill="var(--text)">${esc(slot)}</text>`);
      out.push(`<text x="${x + 10}" y="${y + 42}" font-size="10" fill="${c}" font-weight="600">${esc(s.access === 'inferred-written' ? 'own · written (inferred)' : `own · ${s.access}`)}</text>`);
    });
    const extra = (own.get(f.sender) ?? []).length - 2;
    if (extra > 0) out.push(`<text x="${LABEL_W + 14 + ownW - 6}" y="${y + 33}" font-size="11" fill="var(--muted)">+${extra}</text>`);
  });

  shared.forEach((s, k) => {
    const idx = fps.map((f, i) => (s.senders.includes(f.sender) ? i : -1)).filter(i => i >= 0);
    if (!idx.length) return;
    const x = pillarX0 + k * (pillarW + 14);
    const y0 = laneY(Math.min(...idx)) - 6, y1 = laneY(Math.max(...idx)) + LANE_H + 6;
    const c = color(s.access);
    const hot = s.access === 'written';
    out.push(`<rect x="${x}" y="${y0}" width="${pillarW}" height="${y1 - y0}" rx="9" fill="${c}" fill-opacity="${hot ? 0.16 : 0.08}" stroke="${c}" stroke-width="${hot ? 2.5 : 1.5}" ${hot ? '' : 'stroke-dasharray="5 4"'}/>`);
    const { contract, slot } = slotShort(s.slot);
    out.push(`<text x="${x + pillarW / 2}" y="${y0 - 8 < 30 ? 40 : y0 - 8}" text-anchor="middle" font-size="11.5" font-family="var(--mono)" fill="var(--text)">${esc(slot)}</text>`);
    idx.forEach(i => out.push(`<circle cx="${x + pillarW / 2}" cy="${laneY(i) + LANE_H / 2}" r="6" fill="${c}"/>`));
    const tag = hot ? 'WRITTEN · lanes merge' : s.access === 'read-only' ? 'read-only · safe' : s.access === 'unverified' ? 'unproven' : s.access;
    out.push(`<text x="${x + pillarW / 2}" y="${y1 + 16}" text-anchor="middle" font-size="11" font-weight="700" fill="${c}">${esc(tag)}</text>`);
    if (contract.toLowerCase() !== sponsor.toLowerCase())
      out.push(`<text x="${x + pillarW / 2}" y="${y1 + 28}" text-anchor="middle" font-size="9.5" fill="var(--muted)">${esc(name(contract))}</text>`);
  });
  out.push('</svg>');
  return out.join('');
}

function legend() {
  return `<div class="legend">
    <span><i style="background:var(--ok)"></i>own slot, written (fine: only this sender)</span>
    <span><i style="background:var(--ro)"></i>shared, proven read-only (fine)</span>
    <span><i style="background:var(--bad)"></i>shared and written (every tx through the sponsor serializes)</span>
    <span><i style="background:var(--warn)"></i>not proven either way</span></div>`;
}

function slotTable(r) {
  const rows = r.slots.slice().sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'shared' ? -1 : 1)).map(s => {
    const { contract, slot } = slotShort(s.slot);
    const pill = s.access === 'written' && s.scope === 'shared' ? 'written' : s.access === 'read-only' ? 'ro' : s.access === 'unverified' ? 'unv' : 'own';
    const who = s.scope === 'shared' ? 'all checked senders' : s.senders.map(name).join(', ');
    return `<tr><td class="mono">${esc(name(contract))}</td><td class="mono" title="${esc(s.slot)}">${esc(slot)}</td><td>${esc(s.where.join(' + '))}</td><td>${esc(s.scope)}</td><td><span class="pill ${pill}">${esc(s.access)}</span></td><td>${esc(who)}</td></tr>`;
  }).join('');
  return `<div class="scroll"><table class="slots"><thead><tr><th>Contract</th><th>Slot</th><th>Touched by</th><th>Scope</th><th>Access</th><th>Senders</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function evidenceList(r) {
  if (!r.evidence.length) return '<p class="note warn">No write evidence: written vs read-only cannot be proven. Add mined sponsored tx hashes under Advanced.</p>';
  return `<p class="note">Write evidence, storage diffed at block N-1 → N: ${r.evidence.map(e => `${txLink(e.tx)} (block ${e.block}: ${e.written.length} written, ${e.unchanged.length} unchanged)`).join(' · ')}</p>`;
}

const LANES_VERDICT = {
  'parallel-safe': ['ok', 'PARALLEL-SAFE', 'Senders touch no shared written slot. Their sponsored txs can execute in separate lanes.'],
  'serialized': ['bad', 'SERIALIZED', 'Senders share a slot that is <b>written</b> on every approval. Every tx through this sponsor waits in one queue, which removes Pharos\' parallelism. Fix: shard state by sender (mapping) or meter off-chain via events.'],
  'at-risk': ['warn', 'AT RISK', 'Senders share slots with no read-only proof yet. Add write-evidence txs to decide.'],
};

// ---------- parallel safety ----------
$('#f-lanes').addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, btn = $('button[type=submit]', f), st = $('#s-lanes'), out = $('#o-lanes');
  busy(btn, st, true, 'Reading footprints…'); out.innerHTML = '';
  try {
    const sponsor = getAddress(f.sponsor.value.trim());
    const senders = addrs(f.senders.value);
    if (!senders.length) throw new Error('add at least one sender');
    const opts = {
      sponsor, gasLimit: 150000n, maxFeePerGas: parseUnits('1', 'gwei'),
      calls: [{ to: getAddress(f.target.value.trim() || ADDR.app), value: 0n, data: f.data.value.trim() || RUN1 }],
    };
    const fps = [];
    for (const s of senders) { st.textContent = `Footprint ${name(s)}…`; fps.push(await footprint(p, s, opts)); }
    const evidence = [];
    const explicit = list(f.tx.value);
    for (const h of explicit) {
      st.textContent = `Diffing storage around ${short(h)}…`;
      try { const e = await writeEvidence(p, h); if (e) evidence.push(e); } catch { /* skipped: replay failed */ }
    }
    const n = Number(f.history.value || 0);
    if (n > 0) {
      st.textContent = 'Searching recent sponsor logs…';
      const cands = (await recentSponsoredTxs(p, sponsor, 20000, n * 4)).filter(h => !explicit.includes(h));
      let ok = 0;
      for (const h of cands) { if (ok >= n) break; try { const e = await writeEvidence(p, h); if (e) { evidence.push(e); ok++; } } catch { /* skip */ } }
    }
    const r = analyze(fps, evidence);
    const [kind, badge, text] = LANES_VERDICT[r.verdict];
    const cli = `npx pharos-lanes check --sponsor ${sponsor} --senders ${senders.join(',')}${explicit.length ? ` --tx ${explicit.join(',')}` : ''} --history ${n}`;
    out.innerHTML = verdictBox(kind, badge, text) +
      `<div class="card"><h3>Lanes · ${esc(name(sponsor))}</h3>${laneSvg(r, sponsor)}${legend()}</div>` +
      `<div class="card"><h3>Slots</h3>${slotTable(r)}${evidenceList(r)}</div>` +
      `<div class="cli">${esc(cli)}</div>`;
    st.textContent = '';
  } catch (e) { out.innerHTML = verdictBox('warn', 'ERROR', esc(errMsg(e))); st.textContent = ''; }
  finally { btn.disabled = false; }
});

// ---------- preflight ----------
const ICON = { pass: '✓', warn: '!', fail: '✕', info: 'i' };
const PF_VERDICT = {
  GO: ['ok', 'GO', 'Safe to sign and send.'],
  WARN: ['warn', 'WARN', 'Will likely work, but read the warnings first.'],
  BLOCK: ['bad', 'BLOCK', 'Do not send: it would be rejected, declined (the sender pays), or burn quota for nothing.'],
};
$('#f-preflight').addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, btn = $('button[type=submit]', f), st = $('#s-preflight'), out = $('#o-preflight');
  busy(btn, st, true, 'Running 13 checks…'); out.innerHTML = '';
  try {
    const input = {
      sender: getAddress(f.sender.value.trim()), sponsor: getAddress(f.sponsor.value.trim()), target: getAddress(f.target.value.trim()),
      data: f.data.value.trim(), peers: addrs(f.peers.value), history: 0,
      gasLimit: f.gas.value.trim() ? BigInt(f.gas.value.trim()) : undefined,
      maxFeePerGas: f.maxFee.value.trim() ? parseUnits(f.maxFee.value.trim(), 'gwei') : undefined,
    };
    const r = await preflight(p, input);
    const [kind, badge, text] = PF_VERDICT[r.verdict];
    const checks = r.checks.map(c => `<li><span class="ic ${c.status}">${ICON[c.status]}</span><span class="t">${esc(c.title)}</span>
      <span class="d">${esc(c.detail)}${c.fix && (c.status === 'fail' || c.status === 'warn') ? `<span class="fix">→ ${esc(c.fix)}</span>` : ''}</span></li>`).join('');
    const pl = r.plan;
    const cli = `npx pharos-lanes preflight --sender ${input.sender} --sponsor ${input.sponsor} --target ${input.target} --data ${input.data}` +
      `${input.gasLimit ? ` --gas ${input.gasLimit}` : ''}${f.maxFee.value.trim() ? ` --max-fee ${f.maxFee.value.trim()}` : ''}${input.peers.length ? ` --peers ${input.peers.join(',')}` : ''} --history 0`;
    out.innerHTML = verdictBox(kind, badge, `${text} <span class="muted">${esc(name(r.sender))} → ${esc(name(r.sponsor))} · block ${r.block}</span>`) +
      `<div class="card"><h3>Checks</h3><ul class="checks">${checks}</ul></div>` +
      `<div class="card"><h3>Signing plan</h3><div class="kv">
        <div><b>gasLimit</b><span>${pl.gasLimit}</span></div>
        <div><b>Recommended</b><span>${pl.recommendedGasLimit ?? '—'}</span></div>
        <div><b>Estimate</b><span>${pl.estimatedGas ?? '—'}</span></div>
        <div><b>maxFeePerGas</b><span>${formatUnits(BigInt(pl.maxFeePerGas), 'gwei')} gwei</span></div>
        <div><b>Quota reserve</b><span>${pl.reservePros} PROS</span></div></div></div>` +
      (r.lanes && r.lanes.senders.length > 1 ? `<div class="card"><h3>Parallel safety vs peers</h3>${laneSvg(r.lanes, r.sponsor)}${legend()}</div>` : '') +
      `<div class="cli">${esc(cli)}</div>`;
    st.textContent = '';
  } catch (e) { out.innerHTML = verdictBox('warn', 'ERROR', esc(errMsg(e))); st.textContent = ''; }
  finally { btn.disabled = false; }
});

// ---------- attribute ----------
const OUTCOME = {
  'sponsored-success': ['ok', 'SPONSORED', 'The payer paid; the sender\'s balance did not move.'],
  'sponsored-target-revert': ['warn', 'SPONSORED · REVERTED', 'The payer paid and quota was spent, but the call reverted, so the sponsorship bought nothing.'],
  'declined-sender-paid': ['bad', 'DECLINED · SENDER PAID', 'Mined as 0x53, but the sponsor did not pay. The sender did.'],
  'direct': ['ok', 'DIRECT', 'Ordinary self-paid tx.'],
  'unresolved': ['warn', 'UNRESOLVED', 'The numbers fit neither explanation, so no guess is made.'],
};
function attributionCard(a) {
  const [kind, badge, text] = OUTCOME[a.outcome];
  const senderPaid = a.feeBearer === 'sender', payerPaid = a.feeBearer === 'payer';
  const unused = a.quota ? BigInt(a.reserveWei) - BigInt(a.feeWei) : null;
  return `<div class="card">
    <div class="verdict v-${kind}"><span class="badge">${esc(badge)}</span><p>${text} ${txLink(a.tx)} · block ${a.block} · type ${a.type} · status ${a.status}</p></div>
    <div class="paid">
      <div class="party ${senderPaid ? 'paid-by' : ''}"><b>Sender${senderPaid ? ' · paid' : ''}</b><div class="who">${esc(name(a.sender))}</div>
        <div class="amt">Δ ${pros(a.senderBalance.deltaWei)}</div></div>
      <div class="arrow">⇄</div>
      <div class="party ${payerPaid ? 'paid-by' : ''}"><b>${a.namedPayer ? 'Named payer' : 'Payer'}${payerPaid ? ' · paid' : ''}</b><div class="who">${a.namedPayer ? esc(name(a.namedPayer)) : 'none (not 0x53)'}</div>
        <div class="amt">${payerPaid ? pros(a.feeWei) : '0 PROS'}</div></div>
    </div>
    <div class="kv">
      <div><b>Fee</b><span>${a.gasUsed} gas × ${formatUnits(BigInt(a.effectiveGasPrice), 'gwei')} gwei = ${pros(a.feeWei)}</span></div>
      ${a.quota ? `<div><b>Sender quota Δ</b><span>${pros(a.quota.deltaWei)}</span></div>
      <div><b>Reserve (gasLimit × maxFee)</b><span>${pros(a.reserveWei)}</span></div>
      ${BigInt(a.quota.deltaWei) !== 0n ? `<div><b>Quota spent, not used</b><span>${pros(unused)}</span></div>` : ''}` : ''}
      <div><b>Sender nonce Δ</b><span>${a.senderNonceDelta}</span></div>
    </div>
    <p class="note">${esc(a.explanation)}</p>
    ${a.receiptPayerMisleading ? '<p class="note warn">⚠ The receipt\'s <code>payer</code> field names the sponsor, but the sender paid. Never attribute from that label alone.</p>' : ''}
  </div>`;
}
$('#f-attribute').addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, btn = $('button[type=submit]', f), st = $('#s-attribute'), out = $('#o-attribute');
  const hashes = list(f.tx.value);
  busy(btn, st, true); out.innerHTML = '';
  try {
    for (const [i, h] of hashes.entries()) {
      st.textContent = `Reading ${i + 1}/${hashes.length}…`;
      try { out.insertAdjacentHTML('beforeend', attributionCard(await attribute(p, h))); }
      catch (e) { out.insertAdjacentHTML('beforeend', verdictBox('warn', 'ERROR', `${esc(short(h))}: ${esc(errMsg(e))}`)); }
    }
    out.insertAdjacentHTML('beforeend', `<div class="cli">${esc(`npx pharos-lanes attribute ${hashes.join(',')}`)}</div>`);
    st.textContent = '';
  } finally { btn.disabled = false; }
});

// ---------- verify ----------
$('#b-verify').addEventListener('click', async ev => {
  const btn = ev.currentTarget, st = $('#s-verify'), out = $('#o-verify');
  const claims = claimsFile.claims;
  busy(btn, st, true); out.innerHTML = '';
  try {
    let i = 0;
    const rs = await verifyClaims(p, claims, c => { st.textContent = `Checking ${++i}/${claims.length}: ${c.id}…`; });
    const ok = rs.filter(r => r.ok).length;
    out.innerHTML = verdictBox(ok === rs.length ? 'ok' : 'bad', `${ok}/${rs.length}`, ok === rs.length
      ? 'Every committed claim holds against the chain right now.'
      : 'Some claims do not hold. See the details below.') +
      rs.map(r => `<div class="card claim"><span class="ic ${r.ok ? 'pass' : 'fail'}">${r.ok ? '✓' : '✕'}</span><div>
        <b>${esc(r.claim)}</b><div class="note">${esc(r.id)} · ${txLink(r.tx)}</div>
        ${r.error ? `<p class="note warn">${esc(r.error)}</p>` : ''}
        <ul>${r.checks.map(c => `<li class="${c.ok ? '' : 'bad'}">${c.ok ? '✓' : '✕'} ${esc(c.what)}: ${esc(c.actual)}${c.ok ? '' : ` (expected ${esc(c.expected)})`}</li>`).join('')}</ul>
      </div></div>`).join('') +
      `<div class="cli">npx pharos-lanes verify evidence/claims.json</div>`;
    st.textContent = '';
  } catch (e) { out.innerHTML = verdictBox('warn', 'ERROR', esc(errMsg(e))); st.textContent = ''; }
  finally { btn.disabled = false; }
});

// ---------- samples ----------
document.querySelectorAll('.samples').forEach(group => {
  const tab = group.dataset.for;
  const form = $(`#f-${tab}`);
  group.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-sample]');
    if (!b) return;
    fill(form, SAMPLES[tab][b.dataset.sample]);
    if (tab === 'lanes') form.querySelector('details').open = true;
    form.requestSubmit();
  });
});
fill($('#f-lanes'), SAMPLES.lanes.challenge);
fill($('#f-preflight'), SAMPLES.preflight.go);
fill($('#f-attribute'), SAMPLES.attribute.all);
