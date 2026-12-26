'use client';

import type { User } from './types';

const ACCESS_TOKEN_KEY = 'flowguard_supabase_access_token';
const REFRESH_TOKEN_KEY = 'flowguard_supabase_refresh_token';

export function supabaseAuthConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function clearSupabaseTokens(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
}

interface SupabaseTokenResponse {
  access_token?: string;
  refresh_token?: string;
  error_description?: string;
  msg?: string;
}

/** Supabase Auth password grant. The access token is verified again by the API. */
export async function signInWithSupabase(email: string, password: string): Promise<User> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('Supabase Auth is not configured.');
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await response.json().catch(() => ({})) as SupabaseTokenResponse;
  if (!response.ok || !data.access_token) throw new Error(data.error_description ?? data.msg ?? 'Supabase sign-in failed.');
  window.localStorage.setItem(ACCESS_TOKEN_KEY, data.access_token);
  if (data.refresh_token) window.localStorage.setItem(REFRESH_TOKEN_KEY, data.refresh_token);
  const meResponse = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${data.access_token}` } });
  const me = await meResponse.json().catch(() => ({})) as { user?: User; error?: string };
  if (!meResponse.ok || !me.user) {
    clearSupabaseTokens();
    throw new Error(me.error ?? 'The API could not verify your Supabase session.');
  }
  return me.user;
}
