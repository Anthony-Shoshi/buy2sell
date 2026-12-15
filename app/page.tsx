"use client";
import { useCallback, useEffect, useState } from "react";
import { LayoutDashboard, TrendingUp, ShoppingCart, Store, Truck, DatabaseBackup, Lock } from "lucide-react";
import { Data, Entity, Tx, Vault, deriveKey, entity, fromBackup, initialData, loadVault, saveVault, seal, toBackup, unseal } from "../lib/data";
import { csv, euro, iso, parseCents, percent, range, totals } from "../lib/calc";

type Session = { key: CryptoKey; user: string; salt: Uint8Array<ArrayBuffer>; data: Data };
const tabs = [["Dashboard", LayoutDashboard], ["Sales", TrendingUp], ["Purchases", ShoppingCart], ["Outlets", Store], ["Suppliers", Truck], ["Backup", DatabaseBackup]] as const;

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Auth({ onOpen }: { onOpen: (s: Session) => void }) {
  const [vault, setVault] = useState<Vault | null | undefined>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadVault().then(setVault).catch(() => setError("Browser storage is unavailable.")); }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const user = String(f.get("user")).trim(), pw = String(f.get("pw"));
    if (!vault && (pw.length < 10 || pw !== f.get("confirm"))) return setError("Use at least 10 characters and type the same password twice.");
    setBusy(true);
    try {
      const salt = vault ? vault.salt : crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(pw, salt);
      if (vault) {
        if (user !== vault.user) throw new Error();
        onOpen({ key, user, salt, data: await unseal(vault, key) });
      } else {
        const data = initialData();
        await saveVault(await seal(data, key, user, salt));
        onOpen({ key, user, salt, data });
      }
    } catch { setError("Incorrect username or password."); setBusy(false); }
  }
  async function restore(file?: File) {
    if (!file) return;
    try { const v = fromBackup(await file.text()); await saveVault(v); setVault(v); setError("Backup loaded. Sign in with its username and password."); }
    catch { setError("This file is not a valid Buy2Sell backup."); }
  }
  if (vault === null) return <p className="p-8">{error || "Loading…"}</p>;
  return (
    <form onSubmit={submit} className="card mx-auto mt-24 flex max-w-sm flex-col gap-3">
      <h1 className="text-2xl font-bold">Buy2Sell</h1>
      <p>{vault ? "Sign in" : "Create the owner account"}</p>
      <input name="user" placeholder="Username" required />
      <input name="pw" type="password" placeholder="Password" required />
      {!vault && <input name="confirm" type="password" placeholder="Confirm password" required />}
      <button className="btn" disabled={busy}>{busy ? "Please wait…" : vault ? "Sign in" : "Create account"}</button>
      {!vault && <label className="text-sm">Or restore a backup <input type="file" onChange={(e) => restore(e.target.files?.[0])} /></label>}
      <p role="alert" className="text-sm text-red-700">{error}</p>
    </form>
  );
}

function Transactions({ kind, data, commit }: { kind: Tx["kind"]; data: Data; commit: (d: Data) => void }) {
  const [edit, setEdit] = useState<Tx | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState({ date: "", who: "" });
  const sale = kind === "sale";
  const options = (list: Entity[], current?: string) => list.filter((x) => x.active || x.id === current).map((x) => <option key={x.id} value={x.id}>{x.name}</option>);
  const list = data.txs.filter((t) => t.kind === kind && (!filter.date || t.date === filter.date) && (!filter.who || (filter.who === "central" ? !t.outletId : t.outletId === filter.who || t.supplierId === filter.who))).sort((a, b) => b.date.localeCompare(a.date));
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    const cents = parseCents(String(f.get("amount")));
    if (cents === null) return setError("Enter an amount such as 2000 or 2000,50, without thousands separators.");
    const s = data.suppliers.find((x) => x.id === f.get("supplier"));
    const o = data.outlets.find((x) => x.id === f.get("outlet"));
    const now = new Date().toISOString();
    const tx: Tx = { id: edit?.id ?? crypto.randomUUID(), kind, date: String(f.get("date")), cents, notes: String(f.get("notes")),
      supplierId: s?.id, supplierName: s && (s.id === edit?.supplierId ? edit.supplierName : s.name) || edit?.supplierName,
      outletId: o?.id, outletName: o && (o.id === edit?.outletId ? edit.outletName : o.name), createdAt: edit?.createdAt ?? now, updatedAt: now };
    // keep a deleted entity's identity when its old transaction is edited
    if (edit && !s && !sale) tx.supplierId = edit.supplierId;
    if (edit?.outletId && !o && f.get("outlet") === edit.outletId) { tx.outletId = edit.outletId; tx.outletName = edit.outletName; }
    commit({ ...data, txs: [...data.txs.filter((t) => t.id !== tx.id), tx] });
    setEdit(null); setError(""); form.reset();
  }
  const gone = (id: string | undefined, name: string | undefined, l: Entity[]) => id && !l.some((x) => x.id === id) && <option value={id}>{name} (deleted)</option>;
  return (
    <div className="space-y-4">
      <form key={edit?.id ?? "new"} onSubmit={submit} className="card grid gap-2 md:grid-cols-3">
        <input name="date" type="date" required defaultValue={edit?.date ?? iso(new Date())} />
        {!sale && <select name="supplier" required defaultValue={edit?.supplierId ?? ""}><option value="">Supplier…</option>{options(data.suppliers, edit?.supplierId)}{gone(edit?.supplierId, edit?.supplierName, data.suppliers)}</select>}
        <select name="outlet" required={sale} defaultValue={edit?.outletId ?? ""}><option value="">{sale ? "Outlet…" : "Central / company-wide"}</option>{options(data.outlets, edit?.outletId)}{gone(edit?.outletId, edit?.outletName, data.outlets)}</select>
        <input name="amount" inputMode="decimal" placeholder="Amount €" required defaultValue={edit ? (edit.cents / 100).toFixed(2) : ""} />
        <input name="notes" placeholder="Notes (optional)" defaultValue={edit?.notes} />
        <div><button className="btn">{edit ? "Save changes" : `Add ${kind}`}</button>{edit && <button type="button" className="link ml-3" onClick={() => setEdit(null)}>Cancel</button>}</div>
        {error && <p role="alert" className="text-red-700 md:col-span-3">{error}</p>}
      </form>
      <div className="flex flex-wrap gap-2">
        <input type="date" aria-label="Filter date" value={filter.date} onChange={(e) => setFilter({ ...filter, date: e.target.value })} />
        <select aria-label="Filter" value={filter.who} onChange={(e) => setFilter({ ...filter, who: e.target.value })}><option value="">All</option>{!sale && <option value="central">Central only</option>}{[...data.outlets, ...(sale ? [] : data.suppliers)].map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <strong className="self-center">Total {euro(list.reduce((a, t) => a + t.cents, 0))}</strong>
      </div>
      <div className="card overflow-x-auto"><table><tbody>
        {list.map((t) => <tr key={t.id}><td>{t.date}</td>{!sale && <td>{t.supplierName}</td>}<td>{t.outletName ?? "Central"}</td><td>{euro(t.cents)}</td><td>{t.notes}</td>
          <td><button className="link" onClick={() => setEdit(t)}>Edit</button><button className="link" onClick={() => confirm("Delete this record?") && commit({ ...data, txs: data.txs.filter((x) => x.id !== t.id) })}>Delete</button></td></tr>)}
      </tbody></table>{!list.length && <p>No records yet.</p>}</div>
    </div>
  );
}

function Entities({ type, data, commit }: { type: "outlets" | "suppliers"; data: Data; commit: (d: Data) => void }) {
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const set = (l: Entity[]) => commit({ ...data, [type]: l });
  return (
    <div className="card space-y-3 overflow-x-auto">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) set([...data[type], entity(name.trim())]); setName(""); }}>
        <input placeholder="New name" value={name} onChange={(e) => setName(e.target.value)} required /><button className="btn">Add</button>
        <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <table><tbody>{data[type].filter((x) => x.name.toLowerCase().includes(q.toLowerCase())).map((x) => (
        <tr key={x.id}><td>{x.name}</td><td>{x.active ? "Active" : "Inactive"}</td><td>Added {x.createdAt.slice(0, 10)}</td><td>
          <button className="link" onClick={() => { const n = prompt("New name", x.name)?.trim(); if (n) set(data[type].map((y) => (y.id === x.id ? { ...y, name: n } : y))); }}>Rename</button>
          <button className="link" onClick={() => set(data[type].map((y) => (y.id === x.id ? { ...y, active: !y.active } : y)))}>{x.active ? "Deactivate" : "Activate"}</button>
          <button className="link" onClick={() => confirm(`Delete ${x.name}? Its transactions are kept.`) && set(data[type].filter((y) => y.id !== x.id))}>Delete</button>
        </td></tr>))}</tbody></table>
    </div>
  );
}

function Dashboard({ data }: { data: Data }) {
  const [preset, setPreset] = useState("Today");
  const [[from, to], setDates] = useState(() => range("Today"));
  const txs = data.txs.filter((t) => t.date >= from && t.date <= to);
  const all = totals(txs);
  const purchases = txs.filter((t) => t.kind === "purchase");
  const group = (list: Tx[], id: (t: Tx) => string | undefined) => [...new Set(list.map(id))].filter((x): x is string => !!x);
  const outletIds = [...new Set([...data.outlets.map((o) => o.id), ...group(txs, (t) => t.outletId)])];
  const cards = [["Total sales", euro(all.sales)], ["Total purchases", euro(all.purchases)], ["Purchasing cost", percent(all.pct)], ["Sales minus purchases", euro(all.diff)],
    ["Central purchases", euro(totals(purchases.filter((t) => !t.outletId)).purchases)], ["Active outlets", data.outlets.filter((o) => o.active).length], ["Active suppliers", data.suppliers.filter((s) => s.active).length]];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <select aria-label="Period" value={preset} onChange={(e) => { setPreset(e.target.value); if (e.target.value !== "Custom") setDates(range(e.target.value)); }}>{["Today", "Yesterday", "This week", "This month", "Custom"].map((p) => <option key={p}>{p}</option>)}</select>
        <input type="date" aria-label="From" value={from} onChange={(e) => { setPreset("Custom"); setDates([e.target.value, to]); }} />
        <input type="date" aria-label="To" value={to} onChange={(e) => { setPreset("Custom"); setDates([from, e.target.value]); }} />
        <button className="btn" onClick={() => download(`buy2sell-report-${from}-to-${to}.csv`, csv(txs))}>Export CSV</button>
      </div>
      {!txs.length && <p className="card">No records in this period. Add a sale or purchase to see figures.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{cards.map(([k, v]) => <div key={k} className="card"><p className="text-sm text-slate-500">{k}</p><p className="text-2xl font-semibold">{v}</p></div>)}</div>
      <div className="card overflow-x-auto"><h2 className="font-semibold">Outlets (central purchases excluded)</h2><table>
        <thead><tr>{["Outlet", "Sales", "Purchases", "Cost %", "Difference"].map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{outletIds.map((id) => { const l = txs.filter((t) => t.outletId === id), r = totals(l); return <tr key={id}><td>{data.outlets.find((o) => o.id === id)?.name ?? l[0]?.outletName}</td><td>{euro(r.sales)}</td><td>{euro(r.purchases)}</td><td>{percent(r.pct)}</td><td>{euro(r.diff)}</td></tr>; })}</tbody>
      </table></div>
      <div className="card"><h2 className="font-semibold">Purchases by supplier</h2><table><tbody>
        {group(purchases, (t) => t.supplierId).map((id) => { const l = purchases.filter((t) => t.supplierId === id); return <tr key={id}><td>{data.suppliers.find((s) => s.id === id)?.name ?? l[0].supplierName}</td><td>{euro(totals(l).purchases)}</td></tr>; })}
      </tbody></table></div>
    </div>
  );
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<string>("Dashboard");
  const [error, setError] = useState("");
  const lock = useCallback(() => setSession(null), []);
  useEffect(() => {
    if (!session) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ["pointerdown", "keydown"];
    events.forEach((e) => addEventListener(e, touch));
    const timer = setInterval(() => { if (Date.now() - last > 10 * 60000) lock(); }, 5000);
    return () => { clearInterval(timer); events.forEach((e) => removeEventListener(e, touch)); };
  }, [session, lock]);
  if (!session) return <Auth onOpen={setSession} />;
  const commit = async (data: Data) => {
    setSession({ ...session, data });
    try { await saveVault(await seal(data, session.key, session.user, session.salt)); setError(""); }
    catch { setError("Saving failed. Your last change is not stored."); }
  };
  async function restore(file?: File) {
    if (!file || !confirm("Replace ALL current data and login with this backup?")) return;
    try { await saveVault(fromBackup(await file.text())); lock(); }
    catch { setError("This file is not a valid Buy2Sell backup."); }
  }
  const data = session.data;
  return (
    <div className="min-h-screen md:flex">
      <nav className="flex flex-wrap gap-1 bg-[#14213d] p-3 text-white md:w-52 md:flex-col">
        <strong className="p-2 text-xl">Buy2Sell</strong>
        {tabs.map(([t, Icon]) => <button key={t} onClick={() => setTab(t)} className={`flex items-center gap-2 rounded p-2 ${tab === t ? "bg-[#157347]" : ""}`}><Icon size={18} />{t}</button>)}
        <button onClick={lock} className="flex items-center gap-2 p-2"><Lock size={18} />Lock / log out</button>
      </nav>
      <main className="min-w-0 flex-1 space-y-4 p-4 md:p-8">
        <h1 className="text-2xl font-bold">{tab}</h1>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {tab === "Dashboard" && <Dashboard data={data} />}
        {tab === "Sales" && <Transactions key="s" kind="sale" data={data} commit={commit} />}
        {tab === "Purchases" && <Transactions key="p" kind="purchase" data={data} commit={commit} />}
        {tab === "Outlets" && <Entities key="o" type="outlets" data={data} commit={commit} />}
        {tab === "Suppliers" && <Entities key="u" type="suppliers" data={data} commit={commit} />}
        {tab === "Backup" && <div className="card space-y-3">
          <p>Backups are encrypted with your login password. Devices do not sync automatically.</p>
          <button className="btn" onClick={async () => { const v = await loadVault(); if (v) download(`buy2sell-backup-${iso(new Date())}.json`, toBackup(v)); }}>Download backup</button>
          <label className="block">Restore (replaces everything) <input type="file" onChange={(e) => restore(e.target.files?.[0])} /></label>
        </div>}
      </main>
    </div>
  );
}
