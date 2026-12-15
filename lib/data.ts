import { openDB } from "idb";

export type Entity = { id: string; name: string; active: boolean; createdAt: string };
export type Tx = { id: string; kind: "sale" | "purchase"; date: string; cents: number; supplierId?: string; supplierName?: string; outletId?: string; outletName?: string; notes: string; createdAt: string; updatedAt: string };
export type Data = { suppliers: Entity[]; outlets: Entity[]; txs: Tx[] };
export type Vault = { app: "Buy2Sell"; version: 1; createdAt: string; user: string; salt: Uint8Array<ArrayBuffer>; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };

export const entity = (name: string): Entity => ({ id: crypto.randomUUID(), name, active: true, createdAt: new Date().toISOString() });
export const initialData = (): Data => ({ outlets: [], txs: [], suppliers: ["Hanos", "Rungis", "Bunzl", "Drissen Hilversum", "Nice to Meat", "Jan van As", "Novitalia", "Bakkers Brigade", "Almost Ready Frozen"].map(entity) });

export async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function seal(data: Data, key: CryptoKey, user: string, salt: Uint8Array<ArrayBuffer>): Promise<Vault> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  return { app: "Buy2Sell", version: 1, createdAt: new Date().toISOString(), user, salt, iv, data: enc };
}
export async function unseal(v: Vault, key: CryptoKey): Promise<Data> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: v.iv }, key, v.data);
  return JSON.parse(new TextDecoder().decode(plain));
}
const db = () => openDB("buy2sell", 1, { upgrade: (d) => { d.createObjectStore("vault"); } });
export const loadVault = async (): Promise<Vault | undefined> => (await db()).get("vault", "main");
export const saveVault = async (v: Vault) => { await (await db()).put("vault", v, "main"); };

const b64 = (b: ArrayBuffer | Uint8Array) => { let s = ""; new Uint8Array(b).forEach((x) => (s += String.fromCharCode(x))); return btoa(s); };
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const toBackup = (v: Vault) => JSON.stringify({ ...v, salt: b64(v.salt), iv: b64(v.iv), data: b64(v.data) });
export function fromBackup(text: string): Vault {
  const j = JSON.parse(text);
  if (j.app !== "Buy2Sell" || j.version !== 1) throw new Error("Incompatible backup");
  return { ...j, salt: bytes(j.salt), iv: bytes(j.iv), data: bytes(j.data).buffer };
}
