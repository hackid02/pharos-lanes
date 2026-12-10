import { Footprint, SlotKey } from './footprint.js';
import { WriteEvidence } from './history.js';

export type Scope = 'shared' | 'per-sender';
export type Access = 'written' | 'inferred-written' | 'read-only' | 'unverified';

export interface SlotReport {
  slot: SlotKey;
  scope: Scope;
  access: Access;
  /** Which part of the tx touches it. */
  where: ('sponsor' | 'target')[];
  senders: string[];
}

export interface Conflict {
  a: string;
  b: string;
  slots: SlotKey[];
  proven: boolean; // true = at least one slot has on-chain write evidence
}

export interface Report {
  senders: Footprint[];
  slots: SlotReport[];
  conflicts: Conflict[];
  evidence: WriteEvidence[];
  /** Did any historical tx show its sender-specific sponsor slot being written? */
  perSenderWritesObserved: boolean;
  verdict: 'parallel-safe' | 'serialized' | 'at-risk';
}

export function analyze(fps: Footprint[], evidence: WriteEvidence[]): Report {
  const written = new Set<SlotKey>();
  const seenUnchanged = new Set<SlotKey>();
  for (const e of evidence) {
    e.written.forEach(s => written.add(s));
    e.unchanged.forEach(s => seenUnchanged.add(s));
  }

  const bySlot = new Map<SlotKey, { senders: Set<string>; where: Set<'sponsor' | 'target'> }>();
  for (const fp of fps) {
    const add = (s: SlotKey, w: 'sponsor' | 'target') => {
      const e = bySlot.get(s) ?? { senders: new Set(), where: new Set() };
      e.senders.add(fp.sender);
      e.where.add(w);
      bySlot.set(s, e);
    };
    fp.sponsorSlots.forEach(s => add(s, 'sponsor'));
    fp.targetSlots.forEach(s => add(s, 'target'));
  }

  // Historical senders differ from ours, so their per-sender slots won't match ours by key.
  // A historical write to a slot that isn't in any of our senders' shared set is a per-sender write.
  const sharedKeys = new Set([...bySlot].filter(([, v]) => v.senders.size > 1).map(([k]) => k));
  const perSenderWritesObserved = evidence.some(e => e.written.some(s => !sharedKeys.has(s)));

  const slots: SlotReport[] = [...bySlot].map(([slot, v]) => {
    const scope: Scope = v.senders.size > 1 ? 'shared' : 'per-sender';
    let access: Access = 'unverified';
    if (written.has(slot)) access = 'written';
    else if (seenUnchanged.has(slot)) access = 'read-only';
    else if (scope === 'per-sender' && perSenderWritesObserved && v.where.has('sponsor')) access = 'inferred-written';
    return { slot, scope, access, where: [...v.where], senders: [...v.senders] };
  });

  const risky = new Set(slots.filter(s => s.scope === 'shared' && s.access !== 'read-only').map(s => s.slot));
  const conflicts: Conflict[] = [];
  for (let i = 0; i < fps.length; i++)
    for (let j = i + 1; j < fps.length; j++) {
      const A = new Set([...fps[i].sponsorSlots, ...fps[i].targetSlots]);
      const hit = [...new Set([...fps[j].sponsorSlots, ...fps[j].targetSlots])].filter(s => A.has(s) && risky.has(s));
      if (hit.length) conflicts.push({ a: fps[i].sender, b: fps[j].sender, slots: hit, proven: hit.some(s => written.has(s)) });
    }

  const verdict = conflicts.some(c => c.proven) ? 'serialized'
    : conflicts.length ? 'at-risk' : 'parallel-safe';
  return { senders: fps, slots, conflicts, evidence, perSenderWritesObserved, verdict };
}
