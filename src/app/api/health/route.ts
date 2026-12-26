import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    database: process.env.DATABASE_URL ? 'supabase-postgres' : 'local-json-demo',
    planner: process.env.OPENROUTER_API_KEY ? 'openrouter' : 'deterministic-demo',
    timestamp: new Date().toISOString(),
  });
}
