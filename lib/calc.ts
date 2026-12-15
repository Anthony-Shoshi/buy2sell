import type { Tx } from "./data";

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function range(preset: string): [string, string] {
  const from = new Date(), to = new Date();
  if (preset === "Yesterday") { from.setDate(from.getDate() - 1); to.setDate(to.getDate() - 1); }
  if (preset === "This week") from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
  if (preset === "This month") from.setDate(1);
  return [iso(from), iso(to)];
}
export function totals(txs: Tx[]) {
  const sum = (k: Tx["kind"]) => txs.reduce((a, t) => (t.kind === k ? a + t.cents : a), 0);
  const sales = sum("sale"), purchases = sum("purchase");
  return { sales, purchases, diff: sales - purchases, pct: sales ? (purchases / sales) * 100 : null };
}
export const euro = (c: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(c / 100);
export const percent = (p: number | null) => (p === null ? "n/a" : `${p.toFixed(2)}%`);
export function parseCents(s: string): number | null {
  const m = s.trim().match(/^(\d{1,12})(?:[.,](\d{1,2}))?$/);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}
export function csv(txs: Tx[]) {
  const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;
  const rows = txs.map((t) => [t.date, t.kind, t.supplierName ?? "", t.outletName ?? (t.kind === "purchase" ? "Central" : ""), (t.cents / 100).toFixed(2), t.notes]);
  return "\uFEFF" + [["Date", "Type", "Supplier", "Outlet", "Amount EUR", "Notes"], ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
