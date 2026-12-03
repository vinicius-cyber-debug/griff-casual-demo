import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { handleRequest } from './handler.js';

function adminClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Backend configuration unavailable');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const handler = (request: Request) => handleRequest(request, adminClient, Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
Deno.serve(handler);
