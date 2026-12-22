import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type EntityRow = {
  id: string;
  owner_id: string;
  name: string;
  active: boolean;
  created_at: string;
};

type TransactionRow = {
  id: string;
  owner_id: string;
  kind: "sale" | "purchase";
  date: string;
  cents: number;
  supplier_id: string | null;
  supplier_name: string | null;
  outlet_id: string | null;
  outlet_name: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      outlets: {
        Row: EntityRow;
        Insert: Omit<EntityRow, "created_at"> & { created_at?: string };
        Update: Partial<EntityRow>;
        Relationships: [];
      };
      suppliers: {
        Row: EntityRow;
        Insert: Omit<EntityRow, "created_at"> & { created_at?: string };
        Update: Partial<EntityRow>;
        Relationships: [];
      };
      transactions: {
        Row: TransactionRow;
        Insert: Omit<TransactionRow, "created_at" | "updated_at"> & {
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<TransactionRow>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

let client: SupabaseClient<Database> | undefined;

export function getSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to your environment.");
  }
  client ??= createClient<Database, "public">(url, anonKey);
  return client;
}
