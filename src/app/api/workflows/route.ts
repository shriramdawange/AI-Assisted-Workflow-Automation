import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { apiError, createWorkflowSchema, jsonBody } from '@/lib/api';
import { createWorkflow, listWorkflows } from '@/lib/workflows/service';

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return NextResponse.json({ workflows: await listWorkflows(user) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const parsed = createWorkflowSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 });
    const idempotencyKey = request.headers.get('idempotency-key')?.trim() || undefined;
    if (idempotencyKey && (idempotencyKey.length < 8 || idempotencyKey.length > 200)) {
      return NextResponse.json({ error: 'Idempotency-Key must be between 8 and 200 characters.' }, { status: 400 });
    }
    const workflow = await createWorkflow({ ...parsed.data, idempotencyKey }, user);
    return NextResponse.json({ workflow }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
