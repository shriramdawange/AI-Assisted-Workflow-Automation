import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { apiError, jsonBody } from '@/lib/api';
import { retryTask } from '@/lib/workflows/service';
import { z } from 'zod';

const retrySchema = z.object({ workflowId: z.string().min(1) });

export async function POST(request: Request, { params }: { params: Promise<{ taskId: string }> }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const { taskId } = await params;
    const parsed = retrySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'workflowId is required.' }, { status: 400 });
    return NextResponse.json({ workflow: await retryTask(parsed.data.workflowId, taskId, user) });
  } catch (error) {
    return apiError(error);
  }
}
