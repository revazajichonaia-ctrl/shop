import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const configured = Boolean(url && key);

// The client is only created when configured, so a missing .env shows a
// readable message instead of a blank page.
export const sb = configured ? createClient(url, key) : null;
