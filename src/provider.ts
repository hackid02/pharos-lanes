import { JsonRpcProvider } from 'ethers';

const TRANSIENT = /timeout|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|socket hang up|429|502|503|504|Too Many Requests|bad response|missing response|network/i;

/** Is this error a flaky-network problem (retry) rather than a real answer from the node (don't)? */
export function isTransient(e: any): boolean {
  // JSON-RPC execution errors (reverts, "Generic execution failure", ...) are real answers.
  if (e?.code === 'CALL_EXCEPTION' || e?.error?.code !== undefined) return false;
  const msg = [e?.code, e?.shortMessage, e?.message, e?.info?.responseStatus].filter(Boolean).join(' ');
  return e?.code === 'TIMEOUT' || e?.code === 'SERVER_ERROR' || e?.code === 'NETWORK_ERROR' || TRANSIENT.test(msg);
}

/** JsonRpcProvider for Atlantic's public RPC: pinned chain id, retries with backoff on transient failures. */
export class LanesProvider extends JsonRpcProvider {
  constructor(url: string, private readonly retries = 4) {
    super(url, 688689, { staticNetwork: true, batchMaxCount: 1 });
  }

  override async send(method: string, params: Array<any> | Record<string, any>): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await super.send(method, params);
      } catch (e) {
        if (attempt >= this.retries || !isTransient(e)) throw e;
        const wait = 500 * 2 ** attempt + Math.floor(Math.random() * 250);
        if (typeof process !== 'undefined' && process.env?.LANES_DEBUG) console.error(`  retry ${attempt + 1}/${this.retries} ${method} in ${wait}ms`);
        await new Promise(r => setTimeout(r, wait));
      }
    }
  }
}
