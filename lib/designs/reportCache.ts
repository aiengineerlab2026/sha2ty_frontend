import { WORK_ORDER_VERSION } from "./workOrder";
import type { ItemDesign } from "./schema";

/** `fn` over `items`, at most `limit` at once, results in order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** What a piece's drawings depend on (its file, size, materials, removed parts, part document and the drawing
 * version), hashed: the same key is the same pictures. */
export async function viewsKey(item: ItemDesign, category?: string): Promise<string> {
  const text = JSON.stringify([WORK_ORDER_VERSION, category ?? null, item]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
