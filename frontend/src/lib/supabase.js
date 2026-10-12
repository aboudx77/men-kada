import { createClient } from '@supabase/supabase-js';

const env = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : {};
const supabaseUrl = env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseKey = env.VITE_SUPABASE_ANON_KEY || 'placeholder-anon-key';

if (!env.VITE_SUPABASE_URL) {
  console.warn('VITE_SUPABASE_URL is not set. Operating with local question bank fallback.');
}

export const supabase = createClient(supabaseUrl, supabaseKey);
