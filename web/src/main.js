// Lanes Inspector: the pharos-lanes library, bundled for the browser. Read-only: no keys, nothing is sent.
import { getAddress, parseUnits, formatUnits, formatEther } from 'ethers';
import {
  LanesProvider, preflight, footprint, writeEvidence, recentSponsoredTxs, analyze, attribute, verifyClaims,
  audit, watchOnce, traceWillPay, traceEvidence, encodeWillPay, quotaEdge,
} from '../../src/index.ts';
import claimsFile from '../../evidence/claims.json';

const RPC = 'https://atlantic.dplabs-internal.com';
const EXPLORER = 'https://atlantic.pharosscan.xyz';
const p = new LanesProvider(RPC);

const ADDR = {
  challenge: '0xfa219F1493D5ee63cEbC266327E40F0A299D431B',
  faucet: '0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356',
  hotslot: '0x0d53E57c39b9b7E38CA1FbFb8a9528Cba7EC90fA',
  sharded: '0x7776Ae8a16DF6cFA8B97Bc30909a88a0eE1d92a3',
  rulebreaker: '0x0D46093dbE0a8DD278e4109c771449EAb04F6cCD',
  registry: '0x6971878D08a820dCd2ac83a879752788aDE4F6C5',
  app: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983',
  A: '0x53F494772e05f3E967ca8d739f6395D76cD43B3A',
  B: '0x2B5fEfBbF8CE839b615252FDfC51A2644ed23eC4',
  C: '0x03582AC4EFc6603D419700d297664E9a7B440d13',
};
const LABEL = new Map([
  [ADDR.A, 'A'], [ADDR.B, 'B'], [ADDR.C, 'C'],
  [ADDR.challenge, 'ChallengeSponsor'], [ADDR.faucet, 'FaucetSponsor'], [ADDR.hotslot, 'HotSlotSponsor'],
  [ADDR.sharded, 'ShardedSponsor'], [ADDR.rulebreaker, 'RuleBreakerSponsor'], [ADDR.registry, 'SponsorRegistry'], [ADDR.app, 'ReferenceApp'],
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
  shA: '0x99f21234f9664d535ea9cebe90fd46fb4a8bf828007dff25e8907b6fb6bb10d9',
  shC: '0xe01a5b879275604f4eb82234bb74ab0e4c28004c3b98a2603aca0b0d3efab3a3',
  send10: '0xb1460e3d1cc1900b7fbbaa8a920d812a7d35b7054339276e4c9bbd539a7a95b2',
  send2: '0x2bd413f58d9170860dec53aff007502a4b88c265d4630295dbbf47553b51c880',
};
const ABC = [ADDR.A, ADDR.B, ADDR.C].join(', ');
const AC = [ADDR.A, ADDR.C].join(', ');

const SAMPLES = {
  lanes: {
    hotslot: { sponsor: ADDR.hotslot, senders: AC, tx: [TX.hotA, TX.hotC].join(', '), history: 0 },
    sharded: { sponsor: ADDR.sharded, senders: AC, tx: [TX.shA, TX.shC].join(', '), history: 0 },
    challenge: { sponsor: ADDR.challenge, senders: ABC, tx: [TX.bControl, TX.aRevert].join(', '), history: 0 },
  },
  audit: {
    faucet: { sponsor: ADDR.faucet, senders: AC },
    challenge: { sponsor: ADDR.challenge, senders: ABC },
    rulebreaker: { sponsor: ADDR.rulebreaker, senders: AC },
    sharded: { sponsor: ADDR.sharded, senders: AC },
  },
  preflight: {
    go: { sender: ADDR.A, sponsor: ADDR.challenge, target: ADDR.app, data: RUN1, gas: '', maxFee: '', peers: '' },
    declined: { sender: ADDR.C, sponsor: ADDR.challenge, target: ADDR.app, data: RUN1, gas: '', maxFee: '', peers: '' },
    revert: { sender: ADDR.A, sponsor: ADDR.challenge, target: ADDR.app, data: RUN0, gas: '150000', maxFee: '', peers: '' },
    gasprice: { sender: ADDR.A, sponsor: ADDR.challenge, target: ADDR.app, data: RUN1, gas: '', maxFee: '10', peers: '' },
    cap: { sender: ADDR.A, sponsor: ADDR.challenge, target: ADDR.app, data: RUN1, gas: '', maxFee: '25', peers: '' },
  },
  attribute: {
    all: { tx: [TX.cDeclined, TX.aTamper, TX.bControl, TX.aRevert, TX.aDirect].join('\n') },
    declined: { tx: TX.cDeclined },
    fees: { tx: [TX.send10, TX.send2].join('\n') },
  },
  edge: {
    A: { sender: ADDR.A, sponsor: ADDR.challenge, target: '', data: '' },
    B: { sender: ADDR.B, sponsor: ADDR.challenge, target: '', data: '' },
    C: { sender: ADDR.C, sponsor: ADDR.challenge, target: '', data: '' },
  },
  watch: {
    challenge: { sponsor: ADDR.challenge, senders: ABC },
    faucet: { sponsor: ADDR.faucet, senders: '' },
  },
};

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = a => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
const label = a => { try { return LABEL.get(getAddress(a)); } catch { return undefined; } };
const name = a => { try { const g = getAddress(a); return LABEL.get(g) ? `${LABEL.get(g)} ${short(g)}` : short(g); } catch { return a; } };
const slotShort = k => {
  const [a, s] = k.split(':');
  const n = BigInt(s);
  return { contract: a, slot: n < 1n << 64n ? `slot ${n}` : `${s.slice(0, 8)}…${s.slice(-4)}` };
};
const list = v => v.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
const addrs = v => list(v).map(a => getAddress(a));
const txLink = h => `<a class="mono" href="${EXPLORER}/tx/${h}" target="_blank" rel="noopener">${short(h)}</a>`;
const addrLink = a => `<a class="mono" href="${EXPLORER}/address/${a}" target="_blank" rel="noopener">${esc(name(a))}</a>`;
const pros = w => `${trimNum(formatEther(BigInt(w)))} PROS`;
const trimNum = s => { const [i, f = ''] = String(s).split('.'); const t = f.slice(0, 9).replace(/0+$/, ''); return t ? `${i}.${t}` : i; };
const errMsg = e => e?.shortMessage || e?.error?.message || e?.message || String(e);
const plural = (n, one, many = one + 's') => `${n} ${new Intl.PluralRules('en').select(n) === 'one' ? one : many}`;

function fill(form, vals) {
  for (const [k, v] of Object.entries(vals)) { const el = form.elements[k]; if (el) { el.value = v; el.removeAttribute('aria-invalid'); } }
  $$('.field-err', form).forEach(x => x.remove());
}

/** Input errors the user can fix: shown next to the field instead of a library message. */
class FieldError extends Error { constructor(el, msg) { super(msg); this.el = el; } }
const fieldName = el => el.closest('label')?.firstChild?.textContent.trim() || el.name;
const clip = v => (v.length > 46 ? v.slice(0, 46) + '…' : v);
const toAddr = (el, v) => {
  // Accept any casing: all-lower and all-upper are unchecksummed; mixed case must be a valid checksum.
  const plain = v.slice(2) === v.slice(2).toLowerCase() || v.slice(2) === v.slice(2).toUpperCase();
  try { return getAddress(plain ? v.toLowerCase() : v); }
  catch { throw new FieldError(el, `${fieldName(el)}: "${clip(v)}" is not a valid 0x address (20 bytes${plain ? '' : ', checksum'}).`); }
};
function oneAddr(el, { fallback } = {}) {
  const v = el.value.trim();
  if (!v) { if (fallback) return fallback; throw new FieldError(el, `${fieldName(el)} is required.`); }
  return toAddr(el, v);
}
function manyAddr(el, { min = 0 } = {}) {
  const items = list(el.value);
  if (items.length < min) throw new FieldError(el, `${fieldName(el)}: add at least ${min === 1 ? 'one address' : `${min} addresses`}.`);
  return items.map(v => toAddr(el, v));
}
function hexField(el, fallback) {
  const v = el.value.trim();
  if (!v) { if (fallback) return fallback; throw new FieldError(el, `${fieldName(el)} is required.`); }
  if (!/^0x([0-9a-fA-F]{2})*$/.test(v)) throw new FieldError(el, `${fieldName(el)} must be 0x-prefixed hex with an even number of digits.`);
  return v;
}
function numField(el, { decimal = false } = {}) {
  const v = el.value.trim();
  if (!v) return undefined;
  if (!(decimal ? /^\d+(\.\d+)?$/ : /^\d+$/).test(v) || Number(v) === 0) throw new FieldError(el, `${fieldName(el)} must be a positive ${decimal ? 'number' : 'whole number'}, or blank.`);
  return v;
}
function txHashes(el) {
  const items = list(el.value);
  if (!items.length) throw new FieldError(el, `${fieldName(el)}: add at least one transaction hash.`);
  const bad = items.find(h => !/^0x[0-9a-fA-F]{64}$/.test(h));
  if (bad) throw new FieldError(el, `${fieldName(el)}: "${clip(bad)}" is not a 32-byte 0x hash.`);
  return items;
}

function verdictBox(kind, badge, text, sub = '') {
  return `<div class="verdict v-${kind} enter"><span class="badge">${esc(badge)}</span><p>${text}${sub ? `<span class="sub">${sub}</span>` : ''}</p></div>`;
}
function cliLine(cmd) {
  return `<div class="cli"><span class="txt">${esc(cmd)}</span><button class="btn sm copy" type="button" data-copy-text="${esc(cmd)}">Copy</button></div>`;
}
function card(title, meta, body) {
  return `<section class="card"><header><h3>${title}</h3>${meta ? `<span class="meta">${meta}</span>` : ''}</header>${body}</section>`;
}

/** Step log: shows what is being read from the chain while a tool runs, then one summary line. */
function runLog(sel) {
  const el = $(sel);
  el.innerHTML = '';
  const t0 = performance.now();
  const secs = () => `${((performance.now() - t0) / 1000).toFixed(1)} s`;
  let cur = null, steps = 0;
  return {
    step(msg) {
      if (cur) cur.className = 'done';
      cur = document.createElement('div');
      cur.className = 'on';
      cur.innerHTML = `<span>${esc(msg)}</span><span class="t">${secs()}</span>`;
      el.append(cur);
      steps++;
    },
    done(msg) { el.innerHTML = `<div class="done"><span>${esc(msg ?? `Done · ${plural(steps, 'step')}`)}</span><span class="t">${secs()}</span></div>`; },
    clear() { el.innerHTML = ''; },
  };
}

/** Wire a form: status text (tests wait for it to clear), button lock, error box. */
function tool(id, run) {
  const f = $(`#f-${id}`);
  f.addEventListener('input', ev => {
    if (!ev.target.hasAttribute('aria-invalid')) return;
    ev.target.removeAttribute('aria-invalid');
    ev.target.parentElement.querySelector('.field-err')?.remove();
  });
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (f.dataset.running) return;
    const btn = $('button[type=submit]', f), st = $(`#s-${id}`), out = $(`#o-${id}`);
    $$('.field-err', f).forEach(x => x.remove());
    $$('[aria-invalid]', f).forEach(x => x.removeAttribute('aria-invalid'));
    const log = runLog(`#l-${id}`);
    f.dataset.running = '1'; btn.disabled = true; st.textContent = 'Running…'; out.innerHTML = '';
    try { out.innerHTML = await run(f, log); log.done(); }
    catch (e) {
      log.clear();
      if (e instanceof FieldError) {
        e.el.setAttribute('aria-invalid', 'true');
        const msg = document.createElement('span'); msg.className = 'field-err'; msg.textContent = e.message;
        e.el.insertAdjacentElement('afterend', msg);
        const d = e.el.closest('details'); if (d) d.open = true;
        e.el.focus({ preventScroll: true });
        out.innerHTML = verdictBox('warn', 'CHECK INPUT', esc(e.message));
      } else out.innerHTML = verdictBox('warn', 'ERROR', esc(errMsg(e)), 'If this is a timeout, the public RPC may be rate-limiting. Try again in a few seconds.');
    } finally {
      delete f.dataset.running; st.textContent = ''; btn.disabled = false;
      $$(`.samples[data-for="${id}"] button`).forEach(b => b.removeAttribute('aria-busy'));
    }
  });
}

// ---------- theme, copy, tabs ----------
$('#theme').addEventListener('click', () => {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const cur = document.documentElement.dataset.theme ?? (dark ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('lanes-theme', next); } catch { /* private mode */ }
  themeLabel();
});
function themeLabel() {
  const dark = (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  $('#theme').setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
  $('meta[name=theme-color]').setAttribute('content', dark ? '#0f1114' : '#fbfaf7');
}
themeLabel();
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-copy],[data-copy-text]');
  if (!b) return;
  const text = b.dataset.copyText ?? $(b.dataset.copy).textContent.trim();
  try { await navigator.clipboard.writeText(text); b.dataset.done = ''; b.textContent = 'Copied'; }
  catch { b.textContent = 'Copy blocked'; }
  clearTimeout(b._t); b._t = setTimeout(() => { delete b.dataset.done; b.textContent = 'Copy'; }, 1400);
});

const tabs = $$('.tabs button');
/** Scroll the tab strip (it overflows on phones) so the selected tab is fully visible. */
function revealTab(cur, instant) {
  const bar = cur?.parentElement;
  if (!bar || bar.scrollWidth <= bar.clientWidth) return;
  const delta = cur.getBoundingClientRect().left - bar.getBoundingClientRect().left - 16;
  bar.scrollTo({ left: bar.scrollLeft + delta, behavior: instant ? 'instant' : 'smooth' });
}
// Webfonts widen the tabs after the first layout: reveal the selected tab again once they arrive.
document.fonts?.ready.then(() => revealTab(tabs.find(b => b.getAttribute('aria-selected') === 'true'), true));
function show(tab, { instant = false } = {}) {
  setTimeout(() => autoRun(tab));
  tabs.forEach(b => { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  revealTab(tabs.find(b => b.dataset.tab === tab), instant);
  $$('.panel').forEach(pn => { pn.hidden = pn.dataset.panel !== tab; });
  try { history.replaceState(null, '', `#${tab}`); } catch { /* ignore */ }
}
tabs.forEach(b => b.addEventListener('click', () => show(b.dataset.tab)));
tabs.forEach((b, i) => b.addEventListener('keydown', ev => {
  const d = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
  const n = ev.key === 'Home' ? tabs[0] : ev.key === 'End' ? tabs[tabs.length - 1] : d ? tabs[(i + d + tabs.length) % tabs.length] : null;
  if (!n) return;
  ev.preventDefault();
  n.focus(); show(n.dataset.tab);
}));
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (tabs.some(b => b.dataset.tab === h)) show(h); });
$$('[data-go]').forEach(a => a.addEventListener('click', () => show(a.dataset.go)));
const initial = location.hash.slice(1);
if (tabs.some(b => b.dataset.tab === initial)) show(initial, { instant: true });

// ---------- network status ----------
let lastBlock = 0;
async function ping() {
  const net = $('#net');
  try {
    const n = await p.getBlockNumber();
    net.className = 'net live';
    const txt = $('#net-text');
    if (n !== lastBlock) {
      txt.innerHTML = `<span class="hide-sm">Atlantic · </span><span class="tick">#${n.toLocaleString('en-US')}</span>`;
      if (lastBlock) { const t = $('.tick', txt); t.classList.add('flash'); requestAnimationFrame(() => requestAnimationFrame(() => t.classList.remove('flash'))); }
      lastBlock = n;
    }
  } catch {
    net.className = 'net down';
    $('#net-text').textContent = 'RPC unreachable';
  }
}
ping(); setInterval(ping, 6000);

// ---------- lane diagram ----------
const ACCESS_COLOR = { written: 'var(--bad)', 'read-only': 'var(--ro)', 'inferred-written': 'var(--ok)', unverified: 'var(--warn)' };

/** Lanes model from an analyze() Report. */
function modelFromReport(r) {
  const own = f => r.slots.filter(s => s.scope === 'per-sender' && s.senders.includes(f.sender));
  return {
    lanes: r.senders.map(f => ({
      id: f.sender, tag: label(f.sender) ?? short(f.sender), sub: label(f.sender) ? short(f.sender) : '',
      state: f.approved === null ? 'error' : f.approved ? 'approved' : 'declined',
      own: own(f).map(s => ({ text: slotShort(s.slot).slot, access: s.access })),
    })),
    shared: r.slots.filter(s => s.scope === 'shared').map(s => ({
      text: slotShort(s.slot).slot, access: s.access, contract: slotShort(s.slot).contract,
      lanes: r.senders.map((f, i) => (s.senders.includes(f.sender) ? i : -1)).filter(i => i >= 0),
    })),
  };
}

// W is the real pixel width the map is shown at, so text renders at its stated size (10.5px minimum).
// Under 480px the sender column drops the state word and the chips narrow.
function laneSvg(m, { animate = false, W = 720 } = {}) {
  const narrow = W < 480;
  const longTag = m.lanes.some(l => l.tag.length > 3);
  const LABEL_W = narrow ? (longTag ? 96 : 34) : 104, LANE_H = 52, GAP = 10, TOP = m.shared.length ? 30 : 8, CHIP_W = narrow ? (longTag ? 96 : 118) : 132;
  const maxOwn = Math.min(2, Math.max(1, ...m.lanes.map(l => l.own.length)));
  const ownW = maxOwn * (CHIP_W + 8);
  const sx0 = LABEL_W + 14 + ownW + 28;
  const colW = Math.max(96, Math.min(132, (W - sx0 - 24) / Math.max(1, m.shared.length) - 16));
  const H = TOP + m.lanes.length * (LANE_H + GAP) + (m.shared.length ? 30 : 4);
  const y = i => TOP + i * (LANE_H + GAP);
  const hot = m.shared.some(s => s.access === 'written');
  const o = [];
  o.push(`<svg class="lanes-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(hot ? 'Lanes merge at a shared written slot: serialized' : 'Every lane stays separate: parallel-safe')}">`);
  o.push(`<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="var(--bad)" fill-opacity="0.12"/><line x1="0" y1="0" x2="0" y2="7" stroke="var(--bad)" stroke-opacity="0.45" stroke-width="2"/></pattern></defs>`);

  m.lanes.forEach((l, i) => {
    const yy = y(i), mid = yy + LANE_H / 2;
    o.push(`<rect x="${LABEL_W}" y="${yy}" width="${W - LABEL_W - 2}" height="${LANE_H}" rx="4" fill="var(--lane)" stroke="var(--line)"/>`);
    o.push(`<line x1="${LABEL_W + 14 + ownW + 6}" y1="${mid}" x2="${W - 14}" y2="${mid}" stroke="var(--lane-mark)" stroke-width="2" stroke-dasharray="12 10" stroke-linecap="round"/>`);
    o.push(`<text x="2" y="${yy + 23}" font-size="${l.tag.length > 3 ? 13 : 19}" font-weight="600" fill="var(--text)" letter-spacing="-0.02em">${esc(l.tag)}</text>`);
    const sc = l.state === 'approved' ? 'var(--ok)' : l.state === 'declined' ? 'var(--bad)' : 'var(--warn)';
    o.push(`<circle cx="${l.tag.length > 3 ? 6 : narrow ? 22 : 30}" cy="${yy + (l.tag.length > 3 ? 38 : 17)}" r="3.5" fill="${sc}"/>`);
    if (l.tag.length <= 3 && !narrow) o.push(`<text x="38" y="${yy + 21}" font-size="11" fill="${sc}" font-weight="500">${esc(l.state)}</text>`);
    if (!narrow || l.tag.length > 3) o.push(`<text class="mono" x="2" y="${yy + 41}" font-size="10.5" fill="var(--text-3)" ${l.tag.length > 3 ? 'dx="10"' : ''}>${esc(l.sub || (l.tag.length > 3 ? l.state : ''))}</text>`);
    l.own.slice(0, 2).forEach((s, j) => {
      const x = LABEL_W + 12 + j * (CHIP_W + 8);
      const c = ACCESS_COLOR[s.access] === 'var(--bad)' ? 'var(--ok)' : ACCESS_COLOR[s.access];
      o.push(`<rect x="${x}" y="${yy + 9}" width="${CHIP_W}" height="${LANE_H - 18}" rx="3" fill="var(--surface)" stroke="${c}" stroke-opacity="0.7"/>`);
      o.push(`<rect x="${x}" y="${yy + 9}" width="3" height="${LANE_H - 18}" rx="1" fill="${c}"/>`);
      o.push(`<text class="mono" x="${x + 11}" y="${yy + 24}" font-size="11" fill="var(--text)">${esc(s.text)}</text>`);
      o.push(`<text x="${x + 11}" y="${yy + 37}" font-size="10.5" fill="var(--text-3)">${esc(s.access === 'inferred-written' ? 'own · written (inferred)' : `own · ${s.access}`)}</text>`);
    });
    if (l.own.length > 2) o.push(`<text x="${LABEL_W + 14 + ownW}" y="${yy + 30}" font-size="11" fill="var(--text-3)">+${l.own.length - 2}</text>`);
  });

  m.shared.forEach((s, k) => {
    if (!s.lanes.length) return;
    const x = sx0 + k * (colW + 16);
    const y0 = y(Math.min(...s.lanes)) - 5, y1 = y(Math.max(...s.lanes)) + LANE_H + 5;
    const c = ACCESS_COLOR[s.access];
    const w = s.access === 'written';
    o.push(`<rect class="${w && animate ? 'gate-hot' : ''}" x="${x}" y="${y0}" width="${colW}" height="${y1 - y0}" rx="3" fill="${w ? 'url(#hatch)' : c}" fill-opacity="${w ? 1 : 0.07}" stroke="${c}" stroke-width="${w ? 2 : 1.25}" ${w ? '' : 'stroke-dasharray="5 4"'}/>`);
    o.push(`<text class="mono" x="${x + colW / 2}" y="${Math.max(14, y0 - 9)}" text-anchor="middle" font-size="11" fill="var(--text)">${esc(s.text)}</text>`);
    s.lanes.forEach(i => o.push(`<circle cx="${x + colW / 2}" cy="${y(i) + LANE_H / 2}" r="5" fill="${c}" stroke="var(--surface)" stroke-width="2"/>`));
    o.push(`<text x="${x + colW / 2}" y="${y1 + 17}" text-anchor="middle" font-size="11" font-weight="600" fill="${c}">${esc(w ? 'written · one queue' : s.access === 'read-only' ? 'read-only · safe' : s.access === 'unverified' ? 'not proven' : s.access)}</text>`);
  });

  if (animate) {
    const x0 = LABEL_W + 14 + ownW + 6, run = W - 26 - x0, dur = hot ? 4.8 : 2.4;
    m.lanes.forEach((l, i) => {
      const d = hot ? (i * dur) / m.lanes.length : i * 0.06;
      o.push(`<circle class="pulse" cx="${x0}" cy="${y(i) + LANE_H / 2}" r="5" fill="var(--beam)" style="--run:${run}px;--dur:${dur}s;--d:${d.toFixed(2)}s"/>`);
    });
  }
  o.push('</svg>');
  return o.join('');
}

// Lane maps in results are drawn at the card's inner width (border 2px, body padding 32px).
const mapW = el => { const w = (el?.clientWidth || 0) - 34; return w > 0 ? Math.max(330, Math.min(760, w)) : 720; };

function legend() {
  return `<div class="legend">
    <span><i style="background:var(--ok)"></i>own slot: only this sender writes it</span>
    <span><i style="background:var(--ro)"></i>shared, proven read-only</span>
    <span><i style="background:var(--bad)"></i>shared and written: every tx waits in one queue</span>
    <span><i style="background:var(--warn)"></i>not proven either way</span></div>`;
}

// ---------- hero demo ----------
const DEMO = {
  hot: {
    name: 'HotSlotSponsor', addr: ADDR.hotslot, stat: ['bad', 'SERIALIZED'],
    text: 'Every approval writes slot 0 (totalSponsored), so four senders share one queue.',
    model: {
      lanes: ['A', 'B', 'C', 'D'].map((t, i) => ({ tag: t, sub: '', state: 'approved', own: [{ text: `usedBy[${t}]`, access: 'written' }] })),
      shared: [{ text: 'slot 0', access: 'written', lanes: [0, 1, 2, 3] }],
    },
  },
  sharded: {
    name: 'ShardedSponsor', addr: ADDR.sharded, stat: ['ok', 'PARALLEL-SAFE'],
    text: 'Each approval writes only its own sender\'s slot and emits an event. Four transactions run side by side.',
    model: {
      lanes: ['A', 'B', 'C', 'D'].map((t, i) => ({ tag: t, sub: '', state: 'approved', own: [{ text: `usedBy[${t}]`, access: 'written' }] })),
      shared: [],
    },
  },
};
let demoTimer = null, demoMode = 'hot', demoW = 0;
// .demo-body has 14px side padding; draw the figure at the width it is shown at.
const demoWidth = () => Math.max(330, Math.min(640, Math.round(($('#demo-svg').clientWidth || 648) - 28)));
function renderDemo(mode) {
  demoMode = mode;
  const d = DEMO[mode];
  demoW = demoWidth();
  $('#demo-svg').innerHTML = laneSvg(d.model, { animate: true, W: demoW });
  $('#demo-name').textContent = d.name;
  $('#demo-addr').textContent = short(d.addr);
  $('#demo-text').textContent = d.text;
  const st = $('#demo-stat');
  st.className = `stat ${d.stat[0]}`; st.textContent = d.stat[1];
  $$('[data-demo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.demo === mode)));
}
$$('[data-demo]').forEach(b => b.addEventListener('click', () => { clearInterval(demoTimer); demoTimer = null; renderDemo(b.dataset.demo); }));
renderDemo('hot');
if ('ResizeObserver' in window) new ResizeObserver(() => { if (Math.abs(demoWidth() - demoW) > 8) renderDemo(demoMode); }).observe($('#demo-svg'));
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  demoTimer = setInterval(() => { if (document.visibilityState === 'visible') renderDemo(demoMode === 'hot' ? 'sharded' : 'hot'); }, 7200);
}

// ---------- parallel safety ----------
const LANES_VERDICT = {
  'parallel-safe': ['ok', 'PARALLEL-SAFE', 'No written slot is shared. These senders\' sponsored txs execute in separate lanes.'],
  'serialized': ['bad', 'SERIALIZED', 'A slot written on every approval is shared by every sender, so every tx through this sponsor waits in one queue. Fix: a per-sender mapping, events for metering, or buckets.'],
  'at-risk': ['warn', 'AT RISK', 'Senders share slots with no read-only proof yet. Add evidence txs to decide.'],
};

function slotTable(r) {
  const rows = r.slots.slice().sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'shared' ? -1 : 1)).map(s => {
    const { contract, slot } = slotShort(s.slot);
    const pill = s.access === 'written' && s.scope === 'shared' ? 'written' : s.access === 'read-only' ? 'ro' : s.access === 'unverified' ? 'unv' : 'own';
    const who = s.scope === 'shared' ? 'all checked senders' : s.senders.map(name).join(', ');
    return `<tr><td>${esc(name(contract))}</td><td class="mono" title="${esc(s.slot)}">${esc(slot)}</td><td>${esc(s.where.join(' + '))}</td><td>${esc(s.scope)}</td><td><span class="pill ${pill}">${esc(s.access)}</span></td><td>${esc(who)}</td></tr>`;
  }).join('');
  return `<div class="scroll"><table><thead><tr><th>Contract</th><th>Slot</th><th>Touched by</th><th>Scope</th><th>Access</th><th>Senders</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function evidenceNote(r) {
  if (!r.evidence.length) return '<p class="note warn" style="padding:0 16px 14px">No write evidence: written vs read-only cannot be proven. Add mined sponsored tx hashes.</p>';
  const tr = r.evidence.filter(e => e.kind === 'trace'), tx = r.evidence.filter(e => e.kind !== 'trace');
  const parts = [];
  if (tr.length) parts.push(`${plural(tr.length, 'willPay trace')} (exact SSTORE set, matches the node)`);
  if (tx.length) parts.push(`real txs ${tx.map(e => `${txLink(e.tx)} (${e.written.length} written)`).join(', ')}, storage diffed N-1 → N`);
  return `<p class="note" style="padding:0 16px 14px">Evidence: ${parts.join(' · ')}</p>`;
}

tool('lanes', async (f, log) => {
  const sponsor = oneAddr(f.sponsor);
  const senders = manyAddr(f.senders, { min: 1 });
  const opts = {
    sponsor, gasLimit: 150000n, maxFeePerGas: parseUnits('1', 'gwei'),
    calls: [{ to: oneAddr(f.target, { fallback: ADDR.app }), value: 0n, data: hexField(f.data, RUN1) }],
  };
  const explicitTx = f.tx.value.trim() ? txHashes(f.tx) : [];
  const fps = [];
  for (const s of senders) { log.step(`eth_createAccessList: ${name(s)}'s willPay footprint`); fps.push(await footprint(p, s, opts)); }
  const evidence = [];
  for (const s of senders) {
    log.step(`trace ${name(s)}'s willPay in a local EVM`);
    try {
      const nonce = BigInt(await p.getTransactionCount(s));
      const t = await traceWillPay(p, { sponsor, sender: s, gasPrice: opts.maxFeePerGas, data: encodeWillPay({ sender: s, nonce, gasLimit: opts.gasLimit, maxFeePerGas: opts.maxFeePerGas, calls: opts.calls }) });
      if (t.matchesNode) evidence.push(traceEvidence(t));
    } catch { /* trace optional */ }
  }
  const explicit = explicitTx;
  for (const h of explicit) {
    log.step(`storage N-1 → N around ${short(h)}`);
    try { const e = await writeEvidence(p, h); if (e) evidence.push(e); } catch { /* replay failed: skipped */ }
  }
  const n = Number(f.history.value || 0);
  if (n > 0) {
    log.step('searching recent sponsor logs');
    const cands = (await recentSponsoredTxs(p, sponsor, 20000, n * 4)).filter(h => !explicit.includes(h));
    let ok = 0;
    for (const h of cands) { if (ok >= n) break; try { const e = await writeEvidence(p, h); if (e) { evidence.push(e); ok++; } } catch { /* skip */ } }
  }
  const r = analyze(fps, evidence);
  const [kind, badge, text] = LANES_VERDICT[r.verdict];
  const cli = `npx pharos-lanes check --sponsor ${sponsor} --senders ${senders.join(',')}${explicit.length ? ` --tx ${explicit.join(',')}` : ''} --history ${n}`;
  return verdictBox(kind, badge, text, `${esc(name(sponsor))} · ${plural(senders.length, 'sender')} · ${plural(r.slots.length, 'slot')}`) +
    card(`Lanes · ${esc(name(sponsor))}`, `${plural(r.conflicts.length, 'conflict')}`, `<div class="body scroll"><div class="map">${laneSvg(modelFromReport(r), { W: mapW($('#l-lanes')) })}</div></div>${legend()}`) +
    card('Slots', `${plural(r.evidence.length, 'evidence source')}`, `${slotTable(r)}${evidenceNote(r)}`) +
    cliLine(cli);
});

// ---------- audit ----------
const RULE_TITLE = {
  'trace-fidelity': 'Trace fidelity', identity: 'Identity', 'canonical-true': 'Canonical true', deterministic: 'Deterministic',
  'external-calls': 'External calls', 'write-set': 'Write set', 'decline-writes': 'Decline writes', view: 'View', 'gas-cap': 'Gas cap', value: 'Value', events: 'Events',
};
const AUDIT_VERDICT = {
  PASS: ['ok', 'PASS', 'willPay follows every rule in the kit\'s SPONSOR_POLICY_NOTES on the traced paths.'],
  WARN: ['warn', 'WARN', 'No hard violation, but read the warnings before relying on this sponsor.'],
  FAIL: ['bad', 'FAIL', 'willPay breaks at least one sponsor-policy rule.'],
};
const ICON = { pass: '✓', warn: '!', fail: '✕', info: 'i' };

function tally(items) {
  const c = { pass: 0, warn: 0, fail: 0, info: 0 };
  items.forEach(x => c[x.status]++);
  const total = items.length || 1;
  return `<div class="body"><div class="tally" role="img" aria-label="${c.pass} pass, ${c.warn} warn, ${c.fail} fail, ${c.info} info">${['fail', 'warn', 'pass', 'info'].filter(k => c[k]).map(k => `<i class="${k}" style="width:${(c[k] / total) * 100}%"></i>`).join('')}</div>
    <div class="tally-legend"><span>${c.pass} pass</span><span>${c.warn} warn</span><span>${c.fail} fail</span><span>${c.info} info</span></div></div>`;
}
function checkList(items, titleOf, smallOf = () => '') {
  return `<ul class="checks">${items.map(c => `<li class="${c.status}"><span class="ic ${c.status}" aria-label="${c.status}">${ICON[c.status]}</span>
    <span class="t">${esc(titleOf(c))}${smallOf(c) ? `<small>${esc(smallOf(c))}</small>` : ''}</span>
    <span class="d">${esc(c.detail)}${c.fix && (c.status === 'fail' || c.status === 'warn') ? `<span class="fix">${esc(c.fix)}</span>` : ''}</span></li>`).join('')}</ul>`;
}

tool('audit', async (f, log) => {
  const sponsor = oneAddr(f.sponsor);
  const senders = manyAddr(f.senders, { min: 1 });
  log.step(`tracing willPay for ${senders.map(name).join(', ')}, then spoof, gas-cap and value probes`);
  const r = await audit(p, { sponsor, senders, calls: [{ to: ADDR.app, value: 0n, data: RUN1 }], gasLimit: 150000n, maxFeePerGas: parseUnits('1', 'gwei') });
  const [kind, badge, text] = AUDIT_VERDICT[r.verdict];
  const traces = `<div class="traces"><div class="h"><span>Sender</span><span>willPay</span><span>SSTORE</span><span>SLOAD</span><span>Opcodes</span><span>Node agrees</span></div>${r.traces.map(t => `<div>
      <span class="who">${esc(label(t.sender) ?? short(t.sender))}</span><span class="${t.approved ? 'yes' : 'no'}">${t.approved ? 'approved' : 'declined'}</span>
      <span>${t.writes.length}</span><span>${t.reads.length}</span><span>${t.steps.toLocaleString('en-US')}</span><span class="${t.matchesNode ? 'yes' : 'no'}">${t.matchesNode ? '✓ exact match' : '✕ diverged'}</span></div>`).join('')}</div>`;
  const cli = `npx pharos-lanes audit --sponsor ${sponsor} --senders ${senders.join(',')}`;
  return verdictBox(kind, badge, text, `${esc(name(sponsor))} · block ${r.block.toLocaleString('en-US')}`) +
    card('Rules', 'from SPONSOR_POLICY_NOTES', tally(r.checks) + checkList(r.checks, c => RULE_TITLE[c.id] ?? c.id, c => c.rule)) +
    card('willPay traces', 'local EVM, cross-checked with the node', traces) +
    cliLine(cli);
});

// ---------- preflight ----------
const PF_VERDICT = {
  GO: ['ok', 'GO', 'Safe to sign and send.'],
  WARN: ['warn', 'WARN', 'Will likely work, but read the warnings first.'],
  BLOCK: ['bad', 'BLOCK', 'Do not send: it would be rejected, declined (the sender pays), or burn quota for nothing.'],
};
tool('preflight', async (f, log) => {
  const gas = numField(f.gas), maxFee = numField(f.maxFee, { decimal: true });
  const input = {
    sender: oneAddr(f.sender), sponsor: oneAddr(f.sponsor), target: oneAddr(f.target),
    data: hexField(f.data), peers: manyAddr(f.peers), history: 0,
    gasLimit: gas ? BigInt(gas) : undefined,
    maxFeePerGas: maxFee ? parseUnits(maxFee, 'gwei') : undefined,
  };
  log.step('registry, fee plan, sponsored estimate, willPay, target, node simulation, willPay trace');
  const r = await preflight(p, input);
  const [kind, badge, text] = PF_VERDICT[r.verdict];
  const pl = r.plan;
  const cli = `npx pharos-lanes preflight --sender ${input.sender} --sponsor ${input.sponsor} --target ${input.target} --data ${input.data}` +
    `${input.gasLimit ? ` --gas ${input.gasLimit}` : ''}${f.maxFee.value.trim() ? ` --max-fee ${f.maxFee.value.trim()}` : ''}${input.peers.length ? ` --peers ${input.peers.join(',')}` : ''} --history 0`;
  return verdictBox(kind, badge, text, `${esc(name(r.sender))} → ${esc(name(r.sponsor))} · block ${r.block.toLocaleString('en-US')}`) +
    card('Checks', plural(r.checks.length, 'check'), tally(r.checks) + checkList(r.checks, c => c.title)) +
    card('Signing plan', 'what send would sign', `<div class="kv">
      <div><b>gasLimit</b><span>${pl.gasLimit}</span></div>
      <div><b>Estimate</b><span>${pl.estimatedGas ?? 'n/a'}</span></div>
      <div><b>maxFeePerGas</b><span>${formatUnits(BigInt(pl.maxFeePerGas), 'gwei')} gwei</span></div>
      <div><b>Quota reserved</b><span>${trimNum(pl.reservePros)} PROS</span></div></div>`) +
    (r.lanes && r.lanes.senders.length > 1 ? card('Parallel safety vs peers', '', `<div class="body scroll"><div class="map">${laneSvg(modelFromReport(r.lanes), { W: mapW($('#l-preflight')) })}</div></div>${legend()}`) : '') +
    cliLine(cli);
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
  return `<div class="verdict v-${kind}"><span class="badge">${esc(badge)}</span><p>${text}<span class="sub">${txLink(a.tx)} · block ${a.block.toLocaleString('en-US')} · type ${a.type} · status ${a.status}</span></p></div>
  <section class="card">
    <div class="paid">
      <div class="party ${senderPaid ? 'paid-by' : ''}"><b>Sender${senderPaid ? ' · paid the fee' : ''}</b><div class="who">${esc(name(a.sender))}</div>
        <div class="amt">Δ ${pros(a.senderBalance.deltaWei)}</div></div>
      <div class="arrow" aria-hidden="true">⇄</div>
      <div class="party ${payerPaid ? 'paid-by' : ''}"><b>${a.namedPayer ? 'Named payer' : 'Payer'}${payerPaid ? ' · paid the fee' : ''}</b><div class="who">${a.namedPayer ? esc(name(a.namedPayer)) : 'none (not 0x53)'}</div>
        <div class="amt">${payerPaid ? pros(a.feeWei) : '0 PROS'}</div></div>
    </div>
    <div class="kv">
      <div><b>Fee</b><span>${a.gasUsed} gas × ${formatUnits(BigInt(a.effectiveGasPrice), 'gwei')} gwei</span></div>
      ${a.quota ? `<div><b>Quota spent</b><span>${pros(BigInt(a.quota.deltaWei) < 0n ? -BigInt(a.quota.deltaWei) : 0n)}</span></div>
      <div><b>Reserve</b><span>${a.gasLimit} × ${formatUnits(BigInt(a.maxFeePerGas), 'gwei')} gwei</span></div>` : ''}
      <div><b>Sender nonce Δ</b><span>${a.senderNonceDelta}</span></div>
    </div>
    <p class="note" style="padding:0 16px 14px">${esc(a.explanation)}</p>
    ${a.receiptPayerMisleading ? '<p class="note warn" style="padding:0 16px 14px">The receipt\'s <code>payer</code> field names the sponsor, but the sender paid. Never attribute from that label alone.</p>' : ''}
  </section>`;
}
tool('attribute', async (f, log) => {
  const hashes = txHashes(f.tx);
  let html = '';
  for (const [i, h] of hashes.entries()) {
    log.step(`${i + 1}/${hashes.length}: receipt, balances and quota at N-1 vs N for ${short(h)}`);
    try { html += attributionCard(await attribute(p, h)); }
    catch (e) { html += verdictBox('warn', 'ERROR', `${esc(short(h))}: ${esc(errMsg(e))}`); }
  }
  return html + cliLine(`npx pharos-lanes attribute ${hashes.join(',')}`);
});

// ---------- watch ----------
const WATCH_VERDICT = { ok: ['ok', 'HEALTHY'], warn: ['warn', 'WARN'], alert: ['bad', 'ALERT'] };
let watchTimer = null;
function watchHtml(s) {
  const r = s.registry, b = s.burn;
  const [kind, badge] = WATCH_VERDICT[s.level];
  const msg = s.level === 'ok' ? 'The pool can sponsor: above water level, no exit pending, cap set.' : s.alerts.map(a => esc(a.what)).join('<br>');
  let gauge = '';
  if (r) {
    const locked = BigInt(r.lockedWei), water = BigInt(r.waterLevelWei);
    const max = (locked > water ? locked : water) * 105n / 100n || 1n;
    const pct = x => Number((x * 10000n) / max) / 100;
    gauge = card('Locked balance vs water level', `cap ${formatUnits(BigInt(r.capWei), 'gwei')} gwei`, `<div class="gauge">
      <div class="bar"><div class="fill ${locked < water ? 'low' : ''}" style="width:${pct(locked)}%"></div><div class="water" style="left:${pct(water)}%" data-label="water ~${trimNum(formatEther(water))}"></div></div>
      <div class="scale"><span>0</span><span>locked ${trimNum(formatEther(locked))} PROS</span></div></div>
      <div class="kv"><div><b>Headroom</b><span>${trimNum(formatEther(BigInt(r.headroomWei)))} PROS</span></div>
      <div><b>Spent, last ${b ? b.windowBlocks : '?'} blocks</b><span>${b ? (BigInt(b.spentWei) >= 0n ? `${trimNum(formatEther(b.spentWei))} PROS` : 'top-up') : 'n/a'}</span></div>
      <div><b>Runway</b><span>${b?.runwayHours != null ? `~${Math.round(b.runwayHours).toLocaleString('en-US')} h` : 'no burn measured'}</span></div>
      <div><b>Txs with sponsor events</b><span>${b ? b.sponsoredTxs : 'n/a'}</span></div>
      <div><b>Exit pending</b><span>${BigInt(r.exitAmountWei) > 0n ? `${trimNum(formatEther(r.exitAmountWei))} PROS` : 'no'}</span></div></div>`);
  }
  const maxQ = s.senders.reduce((m, x) => (BigInt(x.remainingWei) > m ? BigInt(x.remainingWei) : m), 0n) || 1n;
  const quotas = s.senders.length ? card('Quota per sender', 'remainingBudgetWei', s.senders.map(x => {
    const w = Number((BigInt(x.remainingWei) * 10000n) / maxQ) / 100;
    return `<div class="quota"><span class="who">${esc(label(x.sender) ?? short(x.sender))}</span><span class="track"><i class="${x.calls === '0' ? 'low' : ''}" style="width:${w}%"></i></span><span>${trimNum(formatEther(x.remainingWei))} · ~${x.calls} calls</span></div>`;
  }).join('')) : '';
  return verdictBox(kind, badge, msg, `${esc(name(s.sponsor))} · block ${s.block.toLocaleString('en-US')} · ${new Date(s.at).toLocaleTimeString()}`) + gauge + quotas +
    cliLine(`npx pharos-lanes watch --sponsor ${s.sponsor}${s.senders.length ? ` --senders ${s.senders.map(x => x.sender).join(',')}` : ''} --interval 30`);
}
tool('watch', async (f, log) => {
  clearInterval(watchTimer); watchTimer = null;
  const input = { sponsor: oneAddr(f.sponsor), senders: manyAddr(f.senders) };
  log.step('SponsorRegistry now and 1000 blocks ago, sponsor logs, per-sender quota');
  const s = await watchOnce(p, input);
  if (f.auto.checked) watchTimer = setInterval(async () => { try { $('#o-watch').innerHTML = watchHtml(await watchOnce(p, input)); } catch { /* keep last */ } }, 30000);
  return watchHtml(s);
});

// ---------- quota edges ----------
function edgeRow(k, x) {
  return `<tr><td>${esc(k)}</td><td class="num">${x.gasLimit}</td><td class="num">${esc(trimNum(formatUnits(BigInt(x.maxFeePerGas), 'gwei')))} gwei</td>
    <td class="num">${esc(x.reserveWei)}</td><td class="${x.willPay ? 'yes' : 'no'}">${x.willPay ? 'true' : 'false'}</td><td>${esc(x.reason ?? '')}</td></tr>`;
}
tool('edge', async (f, log) => {
  const sender = oneAddr(f.sender), sponsor = oneAddr(f.sponsor);
  const target = oneAddr(f.target, { fallback: ADDR.app }), data = hexField(f.data, RUN1);
  log.step('latest block, base fee and a sponsored gas estimate for the recommended plan');
  const blk = await p.getBlock('latest');
  const maxFeePerGas = 2n * (blk.baseFeePerGas ?? 1_000_000_000n);
  let gasLimit = 150_000n;
  try {
    const est = BigInt(await p.send('eth_estimateGas', [{ from: sender, to: target, data, value: '0x0', maxFeePerGas: '0x' + maxFeePerGas.toString(16), maxPriorityFeePerGas: '0x0', payer: sponsor, payerData: '0x', gas: '0x493e0' }, 'latest']));
    gasLimit = (est * 12000n + 9999n) / 10000n;
  } catch { /* declined or unfunded: keep the fallback */ }
  log.step(`willPay as ${name(sender)} at block ${blk.number.toLocaleString('en-US')}: binary search of the gas cap, then the budget edge`);
  const r = await quotaEdge(p, { sender, sponsor, target, data, block: blk.number, plan: { gasLimit, maxFeePerGas } });
  const rem = r.remainingWei === null ? null : BigInt(r.remainingWei);
  const found = r.gasCap || r.budget;
  const rows = [];
  if (r.gasCap) rows.push(edgeRow('Gas cap', r.gasCap.approved), edgeRow('Gas cap + 1', r.gasCap.declined));
  if (r.budget) {
    rows.push(edgeRow(BigInt(r.budget.approved.reserveWei) === rem ? 'Reserve = budget' : 'Largest fit', r.budget.approved));
    rows.push(edgeRow(BigInt(r.budget.declined.reserveWei) === rem + 1n ? 'Reserve = budget + 1 wei' : 'Next fee step', r.budget.declined));
  }
  const table = rows.length ? `<div class="scroll"><table><thead><tr><th>Edge</th><th class="num"><span class="nc">gasLimit</span></th><th class="num"><span class="nc">maxFeePerGas</span></th><th class="num">Reserve, wei</th><th><span class="nc">willPay</span></th><th><span class="nc">checkPayment</span></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '';
  const kv = `<div class="kv"><div><b>Remaining budget</b><span>${rem === null ? 'no budget view' : `${rem.toLocaleString('en-US')} wei`}</span></div>
    ${rem !== null ? `<div><b>In PROS</b><span>${pros(rem)}</span></div>` : ''}
    ${r.callsLeft ? `<div><b>Calls left at ${r.callsLeft.gasLimit} gas × ${trimNum(formatUnits(BigInt(r.callsLeft.maxFeePerGas), 'gwei'))} gwei</b><span>${r.callsLeft.calls}</span></div>` : ''}
    <div><b>Block</b><span>${r.block.toLocaleString('en-US')}</span></div></div>`;
  const notes = r.notes.map(n => `<p class="note" style="padding:0 16px 12px">${esc(n)}</p>`).join('');
  return (found
    ? verdictBox(r.ok ? 'ok' : 'bad', r.ok ? 'EDGES FOUND' : 'UNEXPECTED', esc(r.rule.replace(/^approve iff/, 'Approves when')) + '.', `${esc(name(sender))} → ${esc(name(sponsor))}`)
    : verdictBox('warn', 'NO EDGE', esc(r.notes[0] ?? 'No edge found.'), `${esc(name(sender))} → ${esc(name(sponsor))}`)) +
    card('Edges', 'willPay as the sender, one block', kv + table + notes) +
    cliLine(`npx pharos-lanes edge --sender ${sender} --sponsor ${sponsor}`);
});

// ---------- verify ----------
$('#claims-count').textContent = `${plural(claimsFile.claims.length, 'claim')} in claims.json, not checked yet.`;
$('#b-verify').addEventListener('click', async ev => {
  const btn = ev.currentTarget, st = $('#s-verify'), out = $('#o-verify');
  const claims = claimsFile.claims;
  const log = runLog('#l-verify');
  btn.disabled = true; st.textContent = 'Running…'; out.innerHTML = '';
  try {
    let i = 0;
    const rs = await verifyClaims(p, claims, c => log.step(`${++i}/${claims.length} ${c.id}`));
    const ok = rs.filter(r => r.ok).length;
    out.innerHTML = verdictBox(ok === rs.length ? 'ok' : 'bad', `${ok}/${rs.length}`, ok === rs.length
      ? 'Every committed claim holds against the chain right now.' : 'Some claims do not hold. See the details below.') +
      card('Claims', 'evidence/claims.json', rs.map(r => `<div class="claim"><span class="ic ${r.ok ? 'pass' : 'fail'}">${r.ok ? '✓' : '✕'}</span><div>
        <b>${esc(r.claim)}</b><div class="id">${esc(r.id)} · ${txLink(r.tx)}</div>
        ${r.error ? `<p class="note warn">${esc(r.error)}</p>` : ''}
        <ul>${r.checks.map(c => `<li class="${c.ok ? '' : 'bad'}">${c.ok ? '✓' : '✕'} ${esc(c.what)}: ${esc(c.actual)}${c.ok ? '' : ` (expected ${esc(c.expected)})`}</li>`).join('')}</ul>
      </div></div>`).join('')) +
      cliLine('npx pharos-lanes verify evidence/claims.json');
    log.done(`Done · ${plural(claims.length, 'claim')} re-derived`);
  } catch (e) { log.clear(); out.innerHTML = verdictBox('warn', 'ERROR', esc(errMsg(e))); }
  finally { st.textContent = ''; btn.disabled = false; }
});

// ---------- samples ----------
function runSample(tab, key) {
  const form = $(`#f-${tab}`);
  fill(form, SAMPLES[tab][key]);
  const adv = form.querySelector('details');
  if (adv && (SAMPLES[tab][key].tx || SAMPLES[tab][key].history)) adv.open = true;
  form.requestSubmit();
}
$$('.samples').forEach(group => group.addEventListener('click', ev => {
  const b = ev.target.closest('button[data-sample]');
  if (!b || $(`#f-${group.dataset.for}`).dataset.running) return;
  b.setAttribute('aria-busy', 'true');
  runSample(group.dataset.for, b.dataset.sample);
}));
$$('[data-run]').forEach(b => b.addEventListener('click', () => { const [tab, key] = b.dataset.run.split(':'); show(tab); if (!$(`#f-${tab}`).dataset.running) runSample(tab, key); }));
// The first visit to a tab runs its example, so no panel opens empty. Proof is left to its button (13 chain reads).
function autoRun(tab) {
  autoRun.done ??= new Set();
  if (autoRun.done.has(tab)) return;
  autoRun.done.add(tab);
  const b = $(`#p-${tab} [data-run]`), f = $(`#f-${tab}`), o = $(`#o-${tab}`);
  if (!b || !f || f.dataset.running || (o && o.childElementCount)) return;
  runSample(tab, b.dataset.run.split(':')[1]);
}
// Empty results show the outline of what a run produces.
$$('.empty[data-ghost]').forEach(e => { const g = document.createElement('div'); g.className = 'ghost'; g.setAttribute('aria-hidden', 'true'); g.innerHTML = e.dataset.ghost.split(',').map(t => `<span>${esc(t)}</span>`).join(''); e.append(g); });
fill($('#f-lanes'), SAMPLES.lanes.hotslot);
fill($('#f-audit'), SAMPLES.audit.faucet);
fill($('#f-preflight'), SAMPLES.preflight.go);
fill($('#f-attribute'), SAMPLES.attribute.all);
fill($('#f-watch'), SAMPLES.watch.challenge);
fill($('#f-edge'), SAMPLES.edge.B);
autoRun(tabs.find(b => b.getAttribute('aria-selected') === 'true')?.dataset.tab ?? 'lanes');
