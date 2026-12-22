"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { LayoutDashboard, TrendingUp, ShoppingCart, Store, Truck, DatabaseBackup, Lock } from "lucide-react";
import { Entity, Tx, Vault, deriveKey, entity, fromBackup, loadVault, unseal } from "../lib/data";
import { getSupabaseClient } from "../lib/supabase";
import { loadSharedData, mergeLegacyData, OwnedEntity, OwnedTx, saveOwnedChanges, SharedData } from "../lib/shared-data";
import { csv, euro, iso, parseCents, percent, range, totals } from "../lib/calc";
import { downloadPdfReport } from "../lib/pdf-report";

type Session = { userId: string; email: string; data: SharedData };
type Data = SharedData;
const tabs = [["Dashboard", LayoutDashboard], ["Sales", TrendingUp], ["Purchases", ShoppingCart], ["Outlets", Store], ["Suppliers", Truck], ["Backup", DatabaseBackup]] as const;

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function errorMessage(reason: unknown, fallback: string) {
  if (reason instanceof Error) return reason.message;
  if (reason && typeof reason === "object" && "message" in reason && typeof reason.message === "string") return reason.message;
  return fallback;
}

function Auth({ onOpen, notice = "" }: { onOpen: (user: User) => Promise<void>; notice?: string }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")).trim(), password = String(f.get("pw"));
    if (mode === "register" && password !== f.get("confirm")) return setError("Passwords do not match.");
    setError("");
    setMessage("");
    setBusy(true);
    let signedIn = false;
    try {
      const supabase = getSupabaseClient();
      if (mode === "register") {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (data.session && data.user) {
          signedIn = true;
          await onOpen(data.user);
        } else {
          setMessage("Account created. Check your email to confirm your address, then sign in.");
          setMode("login");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (!data.user) throw new Error("Sign-in did not return a user.");
        signedIn = true;
        await onOpen(data.user);
      }
    } catch (reason) {
      const message = errorMessage(reason, "Unable to authenticate.");
      setError(signedIn ? `Signed in, but could not load shared data: ${message}` : message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card mx-auto mt-24 flex max-w-sm flex-col gap-3">
      <h1 className="text-2xl font-bold">Buy2Sell</h1>
      <p>{mode === "login" ? "Sign in to your shared workspace" : "Create an account"}</p>
      <input name="email" type="email" autoComplete="email" placeholder="Email" required />
      <input name="pw" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={6} placeholder="Password (at least 6 characters)" required />
      {mode === "register" && <input name="confirm" type="password" autoComplete="new-password" placeholder="Confirm password" required />}
      <button className="btn" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
      <p className="text-sm">{mode === "login" ? "No account?" : "Already have an account?"}{" "}
        <button type="button" className="link" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); setMessage(""); }}>
          {mode === "login" ? "Register" : "Sign in"}
        </button>
      </p>
      {message && <p role="status" className="text-sm text-slate-600">{message}</p>}
      <p role="alert" className="text-sm text-red-700">{error}</p>
    </form>
  );
}

function Transactions({ kind, data, ownerId, commit }: { kind: Tx["kind"]; data: Data; ownerId: string; commit: (d: Data) => Promise<boolean> }) {
  const [edit, setEdit] = useState<OwnedTx | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState({ date: "", who: "" });
  const sale = kind === "sale";
  const options = (list: Entity[], current?: string) => list.filter((x) => x.active || x.id === current).map((x) => <option key={x.id} value={x.id}>{x.name}</option>);
  const list = data.txs.filter((t) => t.kind === kind && (!filter.date || t.date === filter.date) && (!filter.who || (filter.who === "central" ? !t.outletId : t.outletId === filter.who || t.supplierId === filter.who))).sort((a, b) => b.date.localeCompare(a.date));
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    const cents = parseCents(String(f.get("amount")));
    if (cents === null) return setError("Enter an amount such as 2000 or 2000,50, without thousands separators.");
    const s = data.suppliers.find((x) => x.id === f.get("supplier"));
    const o = data.outlets.find((x) => x.id === f.get("outlet"));
    const now = new Date().toISOString();
    const tx: OwnedTx = { id: edit?.id ?? crypto.randomUUID(), ownerId: edit?.ownerId ?? ownerId, kind, date: String(f.get("date")), cents, notes: String(f.get("notes")),
      supplierId: s?.id, supplierName: s && (s.id === edit?.supplierId ? edit.supplierName : s.name) || edit?.supplierName,
      outletId: o?.id, outletName: o && (o.id === edit?.outletId ? edit.outletName : o.name), createdAt: edit?.createdAt ?? now, updatedAt: now };
    // keep a deleted entity's identity when its old transaction is edited
    if (edit && !s && !sale) tx.supplierId = edit.supplierId;
    if (edit?.outletId && !o && f.get("outlet") === edit.outletId) { tx.outletId = edit.outletId; tx.outletName = edit.outletName; }
    if (await commit({ ...data, txs: [...data.txs.filter((t) => t.id !== tx.id), tx] })) {
      setEdit(null); setError(""); form.reset();
    }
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
          <td>{t.ownerId === ownerId ? <><button className="link" onClick={() => setEdit(t)}>Edit</button><button className="link" onClick={async () => { if (confirm("Delete this record?")) await commit({ ...data, txs: data.txs.filter((x) => x.id !== t.id) }); }}>Delete</button></> : <span className="text-sm text-slate-500">Team</span>}</td></tr>)}
      </tbody></table>{!list.length && <p>No records yet.</p>}</div>
    </div>
  );
}

function Entities({ type, data, ownerId, commit }: { type: "outlets" | "suppliers"; data: Data; ownerId: string; commit: (d: Data) => Promise<boolean> }) {
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const set = (l: OwnedEntity[]) => commit({ ...data, [type]: l });
  return (
    <div className="card space-y-3 overflow-x-auto">
      <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && await set([...data[type], { ...entity(name.trim()), ownerId }])) setName(""); }}>
        <input placeholder="New name" value={name} onChange={(e) => setName(e.target.value)} required /><button className="btn">Add</button>
        <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <table><tbody>{data[type].filter((x) => x.name.toLowerCase().includes(q.toLowerCase())).map((x) => (
        <tr key={x.id}><td>{x.name}</td><td>{x.active ? "Active" : "Inactive"}</td><td>Added {x.createdAt.slice(0, 10)}</td><td>
          {x.ownerId === ownerId ? <>
            <button className="link" onClick={async () => { const n = prompt("New name", x.name)?.trim(); if (n) await set(data[type].map((y) => (y.id === x.id ? { ...y, name: n } : y))); }}>Rename</button>
            <button className="link" onClick={async () => { await set(data[type].map((y) => (y.id === x.id ? { ...y, active: !y.active } : y))); }}>{x.active ? "Deactivate" : "Activate"}</button>
            <button className="link" onClick={async () => { if (confirm(`Delete ${x.name}? Its transactions are kept.`)) await set(data[type].filter((y) => y.id !== x.id)); }}>Delete</button>
          </> : <span className="text-sm text-slate-500">Team</span>}
        </td></tr>))}</tbody></table>
    </div>
  );
}

function Dashboard({ data }: { data: Data }) {
  const [preset, setPreset] = useState("Today");
  const [[from, to], setDates] = useState(() => range("Today"));
  const txs = data.txs.filter((t) => t.date >= from && t.date <= to);
  const validRange = Boolean(from && to && from <= to);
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
        <button className="btn" disabled={!validRange} onClick={() => download(`buy2sell-report-${from}-to-${to}.csv`, csv(txs))}>Export CSV</button>
        <button className="btn" disabled={!validRange} onClick={() => downloadPdfReport(data, txs, from, to)}>Download PDF report</button>
      </div>
      {!validRange && <p role="alert" className="text-sm text-red-700">Select a valid from and to date range.</p>}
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

function Backup({ data, ownerId, commit }: { data: Data; ownerId: string; commit: (d: Data) => Promise<boolean> }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [file, setFile] = useState<File>();
  const [hasLocalVault, setHasLocalVault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    loadVault().then((vault) => setHasLocalVault(!!vault)).catch((reason) => {
      setError(errorMessage(reason, "Could not read local legacy data."));
    });
  }, []);

  async function importOldData(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const vault: Vault | undefined = file ? fromBackup(await file.text()) : await loadVault();
      if (!vault) throw new Error("No old Buy2Sell data was found on this device. Choose an encrypted backup file instead.");
      if (username.trim() !== vault.user) throw new Error("The old username or password is incorrect.");
      const oldData = await unseal(vault, await deriveKey(password, vault.salt));
      const merged = mergeLegacyData(oldData, data, ownerId);
      if (await commit(merged)) setMessage("Old records were imported and are now shared with your team.");
    } catch (reason) {
      setError(errorMessage(reason, "Could not import old data."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card space-y-4">
      <p>Your records are stored in the shared Supabase workspace. You can export the visible shared data or import an encrypted backup from the previous device-only version.</p>
      <button className="btn" onClick={() => download(`buy2sell-data-${iso(new Date())}.json`, JSON.stringify(data, null, 2))}>Export shared data</button>
      <form className="grid gap-2 md:max-w-xl" onSubmit={importOldData}>
        <h2 className="font-semibold">Import old device data</h2>
        <p className="text-sm text-slate-600">{hasLocalVault ? "An old local data vault was found on this device." : "Choose the encrypted Buy2Sell backup file if you have one."} Imported records will belong to your account.</p>
        <input name="legacy-user" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Old username" required />
        <input name="legacy-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Old password" required />
        <input type="file" accept=".json,application/json" onChange={(e) => setFile(e.target.files?.[0])} />
        <button className="btn justify-self-start" disabled={busy}>{busy ? "Importing…" : "Import old data"}</button>
      </form>
      {message && <p role="status" className="text-green-800">{message}</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<string>("Dashboard");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [authNotice, setAuthNotice] = useState("");
  const saving = useRef(false);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (data.session) {
          const shared = await loadSharedData(supabase);
          if (active) setSession({ userId: data.session.user.id, email: data.session.user.email ?? "", data: shared });
        }
      } catch (reason) {
        if (active) setAuthNotice(errorMessage(reason, "Unable to connect to the shared workspace."));
      } finally {
        if (active) setReady(true);
      }
    }
    void restoreSession();
    return () => { active = false; };
  }, []);

  const openUser = async (user: User) => {
    const data = await loadSharedData(getSupabaseClient());
    setSession({ userId: user.id, email: user.email ?? "", data });
    setError("");
    setAuthNotice("");
  };
  const lock = useCallback(async () => {
    const { error } = await getSupabaseClient().auth.signOut();
    if (error) throw error;
    setSession(null);
  }, []);
  const userId = session?.userId;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const supabase = getSupabaseClient();
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const data = await loadSharedData(supabase);
          if (active) setSession((current) => current?.userId === userId ? { ...current, data } : current);
        } catch (reason) {
          if (active) setError(`Live update failed: ${errorMessage(reason, "Unknown error.")}`);
        }
      }, 200);
    };
    const channel = supabase
      .channel(`shared-data-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "outlets" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "suppliers" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, refresh)
      .subscribe((status, reason) => {
        if (status === "CHANNEL_ERROR" && active) {
          setError(reason?.message ?? "Live updates could not connect.");
        }
      });
    return () => {
      active = false;
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [userId]);
  useEffect(() => {
    if (!session) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ["pointerdown", "keydown"];
    events.forEach((e) => addEventListener(e, touch));
    const timer = setInterval(() => {
      if (Date.now() - last > 10 * 60000) void lock().catch((reason) => setError(errorMessage(reason, "Unable to sign out.")));
    }, 5000);
    return () => { clearInterval(timer); events.forEach((e) => removeEventListener(e, touch)); };
  }, [session, lock]);
  if (!ready) return <p className="p-8">Loading shared workspace…</p>;
  if (!session) return <Auth onOpen={openUser} notice={authNotice} />;
  const commit = async (data: Data) => {
    if (saving.current) {
      setError("A save is already in progress. Please try again in a moment.");
      return false;
    }
    saving.current = true;
    try {
      await saveOwnedChanges(getSupabaseClient(), session.userId, session.data, data);
      setSession({ ...session, data });
      setError("");
      return true;
    } catch (reason) {
      setError(`Saving failed: ${errorMessage(reason, "Your last change was not stored.")}`);
      return false;
    } finally {
      saving.current = false;
    }
  }
  const data = session.data;
  return (
    <div className="min-h-screen md:flex">
      <nav className="flex flex-wrap gap-1 bg-[#14213d] p-3 text-white md:w-52 md:flex-col">
        <strong className="p-2 text-xl">Buy2Sell</strong>
        {tabs.map(([t, Icon]) => <button key={t} onClick={() => setTab(t)} className={`flex items-center gap-2 rounded p-2 ${tab === t ? "bg-[#157347]" : ""}`}><Icon size={18} />{t}</button>)}
        <span className="break-all px-2 py-1 text-xs text-slate-300">{session.email}</span>
        <button onClick={() => { void lock().catch((reason) => setError(errorMessage(reason, "Unable to sign out."))); }} className="flex items-center gap-2 p-2"><Lock size={18} />Log out</button>
      </nav>
      <main className="min-w-0 flex-1 space-y-4 p-4 md:p-8">
        <h1 className="text-2xl font-bold">{tab}</h1>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {tab === "Dashboard" && <Dashboard data={data} />}
        {tab === "Sales" && <Transactions key="s" kind="sale" data={data} ownerId={session.userId} commit={commit} />}
        {tab === "Purchases" && <Transactions key="p" kind="purchase" data={data} ownerId={session.userId} commit={commit} />}
        {tab === "Outlets" && <Entities key="o" type="outlets" data={data} ownerId={session.userId} commit={commit} />}
        {tab === "Suppliers" && <Entities key="u" type="suppliers" data={data} ownerId={session.userId} commit={commit} />}
        {tab === "Backup" && <Backup data={data} ownerId={session.userId} commit={commit} />}
      </main>
    </div>
  );
}
