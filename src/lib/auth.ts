import { createHmac, timingSafeEqual } from 'node:crypto';
import type { JWTPayload } from 'jose';
import type { User, UserRole } from './types';

const DEMO_USER: User = {
  id: 'user_demo_admin',
  name: 'Aarav Sharma',
  email: 'aarav@example.com',
  role: 'ADMIN',
  tenantId: 'demo-tenant',
};

interface SessionPayload {
  user: User;
  exp: number;
}

function secret(): string {
  return process.env.AUTH_SECRET || 'flowguard-local-development-secret-change-me';
}

function signature(value: string): string {
  return createHmac('sha256', secret()).update(value).digest('base64url');
}

export function createSessionToken(user: User): string {
  const payload: SessionPayload = { user, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${signature(encoded)}`;
}

export function verifySessionToken(token?: string): User | null {
  if (!token) return null;
  const [encoded, supplied] = token.split('.');
  if (!encoded || !supplied) return null;
  const expected = signature(encoded);
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.exp || payload.exp < Date.now() || !payload.user?.tenantId) return null;
    return payload.user;
  } catch {
    return null;
  }
}

function cookieValue(request: Request, name: string): string | undefined {
  const cookies = request.headers.get('cookie') ?? '';
  for (const part of cookies.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

async function supabaseUser(token: string): Promise<User | null> {
  try {
    const { createRemoteJWKSet, jwtVerify } = await import('jose');
    const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
    const jwtSecret = process.env.SUPABASE_JWT_SECRET;
    if (!supabaseUrl && !jwtSecret) return null;
    const issuer = supabaseUrl ? `${supabaseUrl.replace(/\/$/, '')}/auth/v1` : undefined;
    let payload: JWTPayload;
    if (supabaseUrl) {
      const verified = await jwtVerify(
        token,
        createRemoteJWKSet(new URL(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/keys`)),
        { issuer, audience: 'authenticated' },
      );
      payload = verified.payload;
    } else {
      const verified = await jwtVerify(token, new TextEncoder().encode(jwtSecret!), { issuer, audience: 'authenticated' });
      payload = verified.payload;
    }
    if (!payload.sub) return null;
    const metadata = (payload.user_metadata ?? {}) as Record<string, unknown>;
    const appMetadata = (payload.app_metadata ?? {}) as Record<string, unknown>;
    const role = appMetadata.role === 'admin' || metadata.role === 'admin' ? 'ADMIN' : 'MEMBER';
    const email = typeof payload.email === 'string' ? payload.email : '';
    return {
      id: payload.sub,
      name: typeof metadata.full_name === 'string' ? metadata.full_name : email.split('@')[0] || 'Supabase user',
      email,
      role: role as UserRole,
      tenantId: typeof appMetadata.tenant_id === 'string' ? appMetadata.tenant_id : payload.sub,
    };
  } catch {
    return null;
  }
}

/** Demo mode is explicit and must be disabled for production authentication. */
export async function getCurrentUser(request: Request): Promise<User | null> {
  const authorization = request.headers.get('authorization');
  if (authorization?.startsWith('Bearer ')) return supabaseUser(authorization.slice(7));
  const session = verifySessionToken(cookieValue(request, 'flowguard_session'));
  if (session) return session;
  return process.env.DEMO_MODE === 'false' ? null : { ...DEMO_USER };
}

export function demoLoginUser(name: string, email: string): User {
  return {
    id: `user_${Buffer.from(email.toLowerCase()).toString('base64url').slice(0, 24)}`,
    name: name.trim() || 'Demo user',
    email: email.toLowerCase(),
    role: email.toLowerCase() === 'admin@flowguard.dev' ? 'ADMIN' : 'MEMBER',
    tenantId: 'demo-tenant',
  };
}
