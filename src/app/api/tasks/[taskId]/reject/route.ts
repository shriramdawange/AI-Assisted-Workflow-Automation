import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { apiError, approvalSchema, jsonBody } from '@/lib/api';
import { decideApproval } from '@/lib/workflows/service';

export async function POST(request: Request, { params }: { params: Promise<{ taskId: string }> }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const { taskId } = await params;
    const parsed = approvalSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'workflowId and planVersion are required.' }, { status: 400 });
    const workflow = await decideApproval(parsed.data.workflowId, taskId, 'REJECTED', parsed.data.planVersion, parsed.data.reason, user);
    return NextResponse.json({ workflow });
  } catch (error) {
    return apiError(error);
  }
}
