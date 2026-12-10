// Renders docs/demo.svg: a terminal-style image of real Lanes outputs from Atlantic (Dec 10 2026).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const C = { bg: '#0d1117', panel: '#161b22', border: '#30363d', fg: '#c9d1d9', dim: '#8b949e', ok: '#3fb950', bad: '#f85149', warn: '#d29922', cmd: '#79c0ff' };

// [color, text] lines, copied from real runs (see evidence/*.md).
const panels = [
  {
    title: 'preflight — sponsor approves, target reverts (run(0))',
    lines: [
      ['cmd', '$ npx pharos-lanes preflight --sender A --sponsor 0x0873…1356 --data 0xa444f5e9…0000   # run(0)'],
      ['ok', '  ✔ Sender activated   nonce 2, balance 0.0199 PROS'],
      ['ok', '  ✔ Gas-price cap      10 gwei ≤ payer cap 20 gwei'],
      ['ok', '  ✔ Water level        locked 999.97 PROS ≥ ~400 PROS needed'],
      ['ok', '  ✔ Sponsor decision   willPay → true'],
      ['bad', '  ✖ Target call        reverts ZeroInput() — sponsor WOULD approve: burns 0.0015 PROS quota'],
      ['bad', 'Verdict: BLOCK  (exit 4)'],
    ],
  },
  {
    title: 'preflight — healthy call',
    lines: [
      ['cmd', '$ npx pharos-lanes preflight --sender B --peers A,C --sponsor 0x0873…1356'],
      ['ok', '  ✔ Gas sizing         gasLimit 91431 (estimate 76192 + 20%) — reserves 0.00091 PROS'],
      ['ok', '  ✔ Parallel safety    PARALLEL-SAFE against 4 peer(s)'],
      ['ok', 'Verdict: GO  (exit 0)'],
    ],
  },
  {
    title: 'check — two sponsors, same senders',
    lines: [
      ['cmd', '$ npx pharos-lanes check --senders A,B,C                       # ChallengeSponsor'],
      ['dim', '  slot 0x…01           shared      read-only'],
      ['dim', '  slot 0x9bb9…67b0     per-sender  written    A   (one lane per sender)'],
      ['ok', 'Verdict: PARALLEL-SAFE'],
      ['cmd', '$ npx pharos-lanes check --senders A,B,C --sponsor 0x0d53…90fA # HotSlotSponsor'],
      ['bad', '  slot 0x…00           shared      WRITTEN    (totalSponsored += 1)'],
      ['bad', 'Verdict: SERIALIZED  (exit 2) — every sponsored tx runs one after another'],
    ],
  },
];

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const W = 900, PAD = 16, LH = 20, TITLE_H = 30;
let y = PAD;
const parts = [];
for (const pnl of panels) {
  const h = TITLE_H + pnl.lines.length * LH + 14;
  parts.push(`<rect x="${PAD}" y="${y}" width="${W - 2 * PAD}" height="${h}" rx="8" fill="${C.panel}" stroke="${C.border}"/>`);
  parts.push(`<circle cx="${PAD + 16}" cy="${y + 15}" r="5" fill="#ff5f56"/><circle cx="${PAD + 32}" cy="${y + 15}" r="5" fill="#ffbd2e"/><circle cx="${PAD + 48}" cy="${y + 15}" r="5" fill="#27c93f"/>`);
  parts.push(`<text x="${PAD + 64}" y="${y + 19}" fill="${C.dim}" font-size="12">${esc(pnl.title)}</text>`);
  pnl.lines.forEach(([c, t], i) => {
    const weight = t.startsWith('Verdict') ? ' font-weight="700"' : '';
    parts.push(`<text x="${PAD + 14}" y="${y + TITLE_H + 14 + i * LH}" fill="${C[c]}"${weight} xml:space="preserve">${esc(t)}</text>`);
  });
  y += h + 12;
}
const H = y + PAD - 12;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="pharos-lanes terminal output">
<rect width="100%" height="100%" rx="10" fill="${C.bg}"/>
<g font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="13">
${parts.join('\n')}
</g>
</svg>
`;
fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'demo.svg'), svg);
console.log(`docs/demo.svg ${W}×${H}`);
