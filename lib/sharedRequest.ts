/** Callers asking for the same thing at the same time share one request (two components of a page, or one effect run
 * twice by React's Strict Mode). Only while it is in flight: nothing is cached, the next call asks the server again. */
const going = new Map<string, Promise<unknown>>();

export function shareRequest<T>(key: string, load: () => Promise<T>): Promise<T> {
  const same = going.get(key);
  if (same) return same as Promise<T>;
  const request = load().finally(() => {
    if (going.get(key) === request) going.delete(key);
  });
  going.set(key, request);
  return request;
}

/** After a change (a save, another user): later calls never join a request sent before it. */
export const forgetRequests = () => going.clear();

/** A room read again: its version never changes once saved, so the one already on screen is kept (same objects: the 3D
 * view rebuilds nothing) unless a newer one was saved. */
export function keepVersion<T extends { version?: { id: string } | null }>(shown: T | null, got: T): T {
  return shown?.version && shown.version.id === got.version?.id ? { ...got, version: shown.version } : got;
}
