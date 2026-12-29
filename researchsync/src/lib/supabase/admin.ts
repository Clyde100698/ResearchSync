import "server-only";
import { createClient } from "@supabase/supabase-js";

/** Service-role client. Server-only: bypasses RLS, used for creating accounts. */
export function createAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
