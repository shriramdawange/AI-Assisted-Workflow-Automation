import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { apiError } from '@/lib/api';
import { revalidateWorkflow } from '@/lib/workflows/service';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const { id } = await params;
    return NextResponse.json({ workflow: await revalidateWorkflow(id, user) });
  } catch (error) {
    return apiError(error);
  }
}
