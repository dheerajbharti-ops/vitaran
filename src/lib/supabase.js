// ============================================================================
// SUPABASE CLIENT & DEMO MODE DETECTOR
// ============================================================================
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const FORCE_DEMO = import.meta.env.VITE_DEMO_MODE === 'true';

export const ENV_CONFIG_ERROR =
  import.meta.env.PROD && !FORCE_DEMO && (!SUPABASE_URL || !SUPABASE_ANON_KEY);

export const IS_DEMO_MODE =
  !ENV_CONFIG_ERROR &&
  (FORCE_DEMO || (!import.meta.env.PROD && (!SUPABASE_URL || !SUPABASE_ANON_KEY)));

export const supabase =
  IS_DEMO_MODE || ENV_CONFIG_ERROR
    ? null
    : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      });
