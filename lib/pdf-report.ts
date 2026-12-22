import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { SharedData } from "./shared-data";
import type { Tx } from "./data";
import { euro, percent, totals } from "./calc";

declare module "jspdf" {
  interface jsPDF {
    lastAutoTable?: { finalY?: number };
  }
}

const margin = 10;

function amount(cents: number) {
  return euro(cents).replace("€", "EUR").replace(/\s+/g, " ");
}

function addSection(doc: jsPDF, title: string, head: string[], body: string[][], startY: number) {
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = startY;
  if (y > pageHeight - 28) {
    doc.addPage();
    y = margin;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(title, margin, y);
  autoTable(doc, {
    startY: y + 3,
    head: [head],
    body,
    margin: { left: margin, right: margin },
    styles: { font: "helvetica", fontSize: 7, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [20, 33, 61] },
    theme: "grid",
  });
  return (doc.lastAutoTable?.finalY ?? y + 3) + 9;
}

export function downloadPdfReport(data: SharedData, txs: Tx[], from: string, to: string) {
  const doc = new jsPDF({ orientation: "landscape", format: "a4" });
  const reportTransactions = [...txs].sort((a, b) => b.date.localeCompare(a.date));
  const summary = totals(reportTransactions);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("Buy2Sell Sales and Purchase Report", margin, 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Period: ${from} to ${to}`, margin, 22);
  doc.text(`Sales: ${amount(summary.sales)}    Purchases: ${amount(summary.purchases)}    Difference: ${amount(summary.diff)}    Purchase cost: ${percent(summary.pct)}`, margin, 29);

  const supplierGroups = new Map<string, { name: string; txs: Tx[] }>();
  const outletGroups = new Map<string, { name: string; txs: Tx[] }>();
  for (const tx of reportTransactions) {
    if (tx.kind === "purchase") {
      const name = data.suppliers.find((supplier) => supplier.id === tx.supplierId)?.name ?? tx.supplierName ?? "Unknown supplier";
      const key = tx.supplierId ?? name;
      const group = supplierGroups.get(key) ?? { name, txs: [] };
      group.txs.push(tx);
      supplierGroups.set(key, group);
    }

    const outlet = tx.outletId
      ? data.outlets.find((item) => item.id === tx.outletId)?.name ?? tx.outletName ?? "Unknown outlet"
      : tx.kind === "purchase" ? "Central / company-wide" : "Unknown outlet";
    const key = tx.outletId ?? (tx.kind === "purchase" ? "central" : "unknown");
    const group = outletGroups.get(key) ?? { name: outlet, txs: [] };
    group.txs.push(tx);
    outletGroups.set(key, group);
  }

  let y = 37;
  y = addSection(doc, "Sales and purchases by outlet", ["Outlet", "Sales", "Purchases", "Cost %", "Difference"],
    [...outletGroups.values()].map(({ name, txs: groupTxs }) => {
      const result = totals(groupTxs);
      return [name, amount(result.sales), amount(result.purchases), percent(result.pct), amount(result.diff)];
    }), y);
  y = addSection(doc, "Purchases by supplier", ["Supplier", "Purchase total", "Records"],
    [...supplierGroups.values()].map(({ name, txs: groupTxs }) => [
      name,
      amount(groupTxs.reduce((sum, tx) => sum + tx.cents, 0)),
      String(groupTxs.length),
    ]), y);
  addSection(doc, "Transaction details", ["Date", "Type", "Supplier", "Outlet", "Amount", "Notes"],
    reportTransactions.length ? reportTransactions.map((tx) => [
      tx.date,
      tx.kind === "sale" ? "Sale" : "Purchase",
      data.suppliers.find((supplier) => supplier.id === tx.supplierId)?.name ?? tx.supplierName ?? "",
      data.outlets.find((outlet) => outlet.id === tx.outletId)?.name ?? tx.outletName ?? (tx.kind === "purchase" ? "Central / company-wide" : ""),
      amount(tx.cents),
      tx.notes,
    ]) : [["No records for this period.", "", "", "", "", ""]], y);

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`Page ${page} of ${pageCount}`, doc.internal.pageSize.getWidth() - margin, doc.internal.pageSize.getHeight() - 5, { align: "right" });
  }

  doc.save(`buy2sell-report-${from}-to-${to}.pdf`);
}
