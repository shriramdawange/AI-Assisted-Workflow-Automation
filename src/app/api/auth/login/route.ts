import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSessionToken, demoLoginUser } from '@/lib/auth';
import { jsonBody } from '@/lib/api';

const loginSchema = z.object({ name: z.string().trim().max(100).optional().default(''), email: z.string().email() });

export async function POST(request: Request) {
  if (process.env.DEMO_MODE === 'false') {
    return NextResponse.json({ error: 'Use your Supabase/OIDC identity provider in production.' }, { status: 503 });
  }
  const parsed = loginSchema.safeParse(await jsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid name and email.' }, { status: 400 });
  const user = demoLoginUser(parsed.data.name, parsed.data.email);
  const response = NextResponse.json({ user });
  response.cookies.set('flowguard_session', createSessionToken(user), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  });
  return response;
}
