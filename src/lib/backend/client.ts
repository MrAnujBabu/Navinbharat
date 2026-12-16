// Connection to the existing backend project (carried over from the source app).
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { brokeredPreviewStorage } from './previewAuthStorage';
import { BACKEND_URL, BACKEND_PUBLISHABLE_KEY } from './config';

const SUPABASE_URL = BACKEND_URL;
const SUPABASE_PUBLISHABLE_KEY = BACKEND_PUBLISHABLE_KEY;

// Import the supabase client like this:
// import { supabase } from "@/lib/backend/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: brokeredPreviewStorage(),
    persistSession: true,
    autoRefreshToken: true,
  }
});