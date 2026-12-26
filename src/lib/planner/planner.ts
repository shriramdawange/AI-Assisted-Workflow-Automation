import type { PlanDraft, User } from '../types';
import { deterministicPlan } from './deterministicPlanner';
import { draftWithOpenRouter } from './openRouter';

export interface PlannerResult {
  draft: PlanDraft;
  source: 'openrouter' | 'deterministic';
  fallbackReason?: string;
}

export async function createPlan(request: string, context: Record<string, unknown>, user: User): Promise<PlannerResult> {
  let deterministicError: string | undefined;
  let fallback: PlanDraft | undefined;
  try {
    fallback = deterministicPlan(request, context, user);
  } catch (error) {
    deterministicError = error instanceof Error ? error.message : 'The request needs more information.';
  }

  if (process.env.OPENROUTER_API_KEY) {
    try {
      const draft = await draftWithOpenRouter(request, context, user);
      // An empty task list is a valid request for more information. Let the
      // service turn it into NEEDS_INPUT instead of inventing an action.
      if (draft.tasks.length === 0) return { draft, source: 'openrouter' };
      return { draft, source: 'openrouter' };
    } catch (error) {
      if (!fallback) throw new Error(deterministicError ?? (error instanceof Error ? error.message : 'Planning failed.'));
      return {
        draft: fallback,
        source: 'deterministic',
        fallbackReason: error instanceof Error ? error.message : 'OpenRouter plan was unavailable.',
      };
    }
  }
  if (!fallback) throw new Error(deterministicError ?? 'The request needs more information.');
  return { draft: fallback, source: 'deterministic' };
}
