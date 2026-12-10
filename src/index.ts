// Library entry: use Lanes programmatically (e.g. in a payer service or CI check).
export { footprint, accessList, slotKey } from './footprint.js';
export type { Footprint, FootprintOpts, SlotKey } from './footprint.js';
export { recentSponsoredTxs, writeEvidence } from './history.js';
export type { WriteEvidence } from './history.js';
export { analyze } from './analyze.js';
export type { Report, SlotReport, Conflict, Scope, Access } from './analyze.js';
export { encodeWillPay, decodeWillPay, CHAIN_ID } from './sponsor.js';
export { LanesProvider, isTransient } from './provider.js';
export { preflight, SPONSOR_REGISTRY, WATER_LEVEL_GAS } from './preflight.js';
export type { PreflightInput, PreflightResult, Check, CheckStatus } from './preflight.js';
