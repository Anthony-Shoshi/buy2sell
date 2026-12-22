import type { Entity, Tx } from "./data";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase";

export type OwnedEntity = Entity & { ownerId: string };
export type OwnedTx = Tx & { ownerId: string };
export type SharedData = {
  suppliers: OwnedEntity[];
  outlets: OwnedEntity[];
  txs: OwnedTx[];
};

type EntityTable = "outlets" | "suppliers";

function throwQueryError(error: { code?: string; message: string } | null): asserts error is null {
  if (!error) return;
  if (error.code === "PGRST205") {
    throw new Error("Buy2Sell tables were not found in Supabase. Run supabase/schema.sql in the Supabase SQL Editor, then try again.");
  }
  throw error;
}

export async function loadSharedData(client: SupabaseClient<Database>): Promise<SharedData> {
  const [outlets, suppliers, transactions] = await Promise.all([
    client.from("outlets").select("*").order("created_at", { ascending: true }),
    client.from("suppliers").select("*").order("created_at", { ascending: true }),
    client.from("transactions").select("*").order("date", { ascending: false }),
  ]);
  throwQueryError(outlets.error);
  throwQueryError(suppliers.error);
  throwQueryError(transactions.error);

  return {
    outlets: outlets.data.map(({ owner_id, created_at, ...row }) => ({
      ...row,
      ownerId: owner_id,
      createdAt: created_at,
    })),
    suppliers: suppliers.data.map(({ owner_id, created_at, ...row }) => ({
      ...row,
      ownerId: owner_id,
      createdAt: created_at,
    })),
    txs: transactions.data.map((row) => ({
      id: row.id,
      ownerId: row.owner_id,
      kind: row.kind,
      date: row.date,
      cents: row.cents,
      supplierId: row.supplier_id ?? undefined,
      supplierName: row.supplier_name ?? undefined,
      outletId: row.outlet_id ?? undefined,
      outletName: row.outlet_name ?? undefined,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  };
}

function changed<T>(before: T | undefined, after: T) {
  return !before || JSON.stringify(before) !== JSON.stringify(after);
}

async function syncEntities(
  client: SupabaseClient<Database>,
  table: EntityTable,
  ownerId: string,
  before: OwnedEntity[],
  after: OwnedEntity[],
) {
  const ownedBefore = before.filter((row) => row.ownerId === ownerId);
  const ownedAfter = after.filter((row) => row.ownerId === ownerId);
  const previous = new Map(ownedBefore.map((row) => [row.id, row]));
  const upserts = ownedAfter.filter((row) => changed(previous.get(row.id), row)).map((row) => ({
    id: row.id,
    owner_id: ownerId,
    name: row.name,
    active: row.active,
    created_at: row.createdAt,
  }));
  const removed = ownedBefore.filter((row) => !ownedAfter.some((next) => next.id === row.id)).map((row) => row.id);

  if (upserts.length) {
    const { error } = await client.from(table).upsert(upserts, { onConflict: "id" });
    if (error) throw error;
  }
  if (removed.length) {
    const { error } = await client.from(table).delete().eq("owner_id", ownerId).in("id", removed);
    if (error) throw error;
  }
}

async function syncTransactions(
  client: SupabaseClient<Database>,
  ownerId: string,
  before: OwnedTx[],
  after: OwnedTx[],
) {
  const ownedBefore = before.filter((row) => row.ownerId === ownerId);
  const ownedAfter = after.filter((row) => row.ownerId === ownerId);
  const previous = new Map(ownedBefore.map((row) => [row.id, row]));
  const upserts = ownedAfter.filter((row) => changed(previous.get(row.id), row)).map((row) => ({
    id: row.id,
    owner_id: ownerId,
    kind: row.kind,
    date: row.date,
    cents: row.cents,
    supplier_id: row.supplierId ?? null,
    supplier_name: row.supplierName ?? null,
    outlet_id: row.outletId ?? null,
    outlet_name: row.outletName ?? null,
    notes: row.notes,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }));
  const removed = ownedBefore.filter((row) => !ownedAfter.some((next) => next.id === row.id)).map((row) => row.id);

  if (upserts.length) {
    const { error } = await client.from("transactions").upsert(upserts, { onConflict: "id" });
    if (error) throw error;
  }
  if (removed.length) {
    const { error } = await client.from("transactions").delete().eq("owner_id", ownerId).in("id", removed);
    if (error) throw error;
  }
}

export async function saveOwnedChanges(
  client: SupabaseClient<Database>,
  ownerId: string,
  before: SharedData,
  after: SharedData,
) {
  await Promise.all([
    syncEntities(client, "outlets", ownerId, before.outlets, after.outlets),
    syncEntities(client, "suppliers", ownerId, before.suppliers, after.suppliers),
    syncTransactions(client, ownerId, before.txs, after.txs),
  ]);
}

export function mergeLegacyData(
  legacy: { suppliers: Entity[]; outlets: Entity[]; txs: Tx[] },
  current: SharedData,
  ownerId: string,
): SharedData {
  const merge = <T extends { id: string }>(existing: T[], imported: T[]) => {
    const ids = new Set(existing.map((row) => row.id));
    return [...existing, ...imported.filter((row) => !ids.has(row.id))];
  };
  return {
    suppliers: merge(current.suppliers, legacy.suppliers.map((row) => ({ ...row, ownerId }))),
    outlets: merge(current.outlets, legacy.outlets.map((row) => ({ ...row, ownerId }))),
    txs: merge(current.txs, legacy.txs.map((row) => ({ ...row, ownerId }))),
  };
}

