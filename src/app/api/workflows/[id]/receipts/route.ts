import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { apiError } from '@/lib/api';
import { getWorkflow } from '@/lib/workflows/service';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const { id } = await params;
    const aggregate = await getWorkflow(id, user);
    return NextResponse.json({ receipts: aggregate.receipts });
  } catch (error) {
    return apiError(error);
  }
}
