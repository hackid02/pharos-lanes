import { JsonRpcProvider } from 'ethers';
import { attribute, Attribution } from './attribute.js';

/** One committed claim about a mined tx, checked against the chain by `pharos-lanes verify`. */
export interface Claim {
  id: string;
  tx: string;
  claim: string;
  expect: {
    status?: number;
    feeBearer?: Attribution['feeBearer'];
    outcome?: Attribution['outcome'];
    feeWei?: string;
    senderBalanceDeltaWei?: string;
    quotaDeltaWei?: string;
    /** Slot keys (contract:slot) that must change between N-1 and N. */
    written?: string[];
    /** Slot keys that must NOT change. */
    unchanged?: string[];
  };
}

export interface ClaimResult {
  id: string;
  tx: string;
  claim: string;
  ok: boolean;
  checks: { what: string; expected: string; actual: string; ok: boolean }[];
  attribution?: Attribution;
  error?: string;
}

const short = (k: string) => { const [a, sl] = k.split(':'); return `${a.slice(0, 6)}…${a.slice(-4)}:${sl.replace(/^0x0{60,}/, '0x…').replace(/^(0x[0-9a-f]{6})[0-9a-f]{50,}([0-9a-f]{4})$/i, '$1…$2')}`; };

/** Re-derive every claim from chain state alone (receipts, balances, quota and storage at N-1 vs N). */
export async function verifyClaims(p: JsonRpcProvider, claims: Claim[], onProgress?: (c: Claim) => void): Promise<ClaimResult[]> {
  const out: ClaimResult[] = [];
  for (const c of claims) {
    onProgress?.(c);
    const res: ClaimResult = { id: c.id, tx: c.tx, claim: c.claim, ok: true, checks: [] };
    const cmp = (what: string, expected: unknown, actual: unknown) => {
      const ok = String(expected) === String(actual);
      res.checks.push({ what, expected: String(expected), actual: String(actual), ok });
      if (!ok) res.ok = false;
    };
    try {
      const a = await attribute(p, c.tx);
      res.attribution = a;
      const e = c.expect;
      if (e.status !== undefined) cmp('receipt status', e.status, a.status);
      if (e.feeBearer) cmp('fee bearer (sender balance N-1→N)', e.feeBearer, a.feeBearer);
      if (e.outcome) cmp('outcome', e.outcome, a.outcome);
      if (e.feeWei) cmp('fee = gasUsed × effectiveGasPrice (wei)', e.feeWei, a.feeWei);
      if (e.senderBalanceDeltaWei) cmp('sender balance Δ (wei)', e.senderBalanceDeltaWei, a.senderBalance.deltaWei);
      if (e.quotaDeltaWei) cmp('sender quota Δ (wei)', e.quotaDeltaWei, a.quota?.deltaWei ?? 'n/a');
      // Storage is read directly at N-1 and N — independent of any footprint replay.
      const moved = async (k: string) => {
        const [addr, slot] = k.split(':');
        const [x, y] = await Promise.all([p.getStorage(addr, slot, a.block - 1), p.getStorage(addr, slot, a.block)]);
        return x !== y;
      };
      for (const k of e.written ?? []) cmp(`slot ${short(k)} changed N-1→N`, true, await moved(k));
      for (const k of e.unchanged ?? []) cmp(`slot ${short(k)} unchanged N-1→N`, true, !(await moved(k)));
    } catch (err: any) {
      res.ok = false;
      res.error = err?.shortMessage || err?.message || String(err);
    }
    out.push(res);
  }
  return out;
}
