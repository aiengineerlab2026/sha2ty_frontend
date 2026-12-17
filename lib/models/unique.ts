/** One listing per owner + title (newest first): My models never shows the same piece twice. */

export function uniqueByTitle<T extends { title?: string | null }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const key = (row.title || "").trim().toLowerCase();
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(row);
  }
  return out;
}

export function uniqueByOwnerTitle<T extends { title?: string | null; owner?: { id?: string | null } }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const title = (row.title || "").trim().toLowerCase();
    const key = `${row.owner?.id ?? ""}:${title}`;
    if (title && seen.has(key)) continue;
    if (title) seen.add(key);
    out.push(row);
  }
  return out;
}
