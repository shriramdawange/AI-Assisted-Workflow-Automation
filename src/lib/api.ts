import { NextResponse } from 'next/server';
import { z } from 'zod';
import { WorkflowServiceError } from './workflows/service';

export const createWorkflowSchema = z.object({
  request: z.string().trim().min(3, 'Describe the goal in at least 3 characters.').max(4_000),
  context: z.record(z.string(), z.unknown()).optional().default({}),
});

export const approvalSchema = z.object({
  workflowId: z.string().min(1),
  planVersion: z.number().int().positive(),
  reason: z.string().trim().max(1_000).optional().default(''),
});

export function apiError(error: unknown): NextResponse {
  if (error instanceof WorkflowServiceError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error('API request failed:', error instanceof Error ? error.message : 'Unknown error');
  return NextResponse.json({ error: 'The request could not be completed.' }, { status: 500 });
}

export async function jsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new WorkflowServiceError('Request body must be valid JSON.', 400);
  }
}
