// Library entry: use Lanes programmatically (e.g. in a payer service or CI check).
export { footprint, accessList, slotKey } from './footprint.js';
export type { Footprint, FootprintOpts, SlotKey } from './footprint.js';
export { recentSponsoredTxs, writeEvidence } from './history.js';
export type { WriteEvidence } from './history.js';
export { analyze } from './analyze.js';
export type { Report, SlotReport, Conflict, Scope, Access } from './analyze.js';
export { encodeWillPay, decodeWillPay, CHAIN_ID } from './sponsor.js';
export { LanesProvider, isTransient } from './provider.js';
export { preflight, SPONSOR_REGISTRY, WATER_LEVEL_GAS, REJECTIONS } from './preflight.js';
export type { PreflightInput, PreflightResult, Check, CheckStatus } from './preflight.js';
export { attribute } from './attribute.js';
export type { Attribution, FeeBearer, Outcome } from './attribute.js';
export { verifyClaims } from './verify.js';
export type { Claim, ClaimResult } from './verify.js';
