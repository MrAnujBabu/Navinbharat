// Typed handle on the Lovable Cloud client for the migrated code.
// The generated types stay empty until the source schema is applied to Lovable Cloud, so the
// migrated screens are typed against the source project's schema (src/types/source-database.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as generatedClient } from "@/integrations/supabase/client";
import type { Database } from "@/types/source-database";

export const supabase = generatedClient as unknown as SupabaseClient<Database>;
export type { Database };
