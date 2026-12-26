import type { Receipt, Task, ToolCheck, ToolDefinition, ToolResult, User } from '../types';
import { getToolDefinition } from '../tools/registry';
import { checkMockTool, executeMockTool } from '../tools/mockAdapter';
import { executeHttpTool } from '../tools/httpAdapter';
import { id, now, safeParameterHash, safeSummary } from '../utils';

export interface ExecutionContext {
  /** Stable across retries for idempotent tools. */
  idempotencyKey: string;
  actorId: string;
  tenantId: string;
}

export async function checkToolPrerequisites(
  tool: ToolDefinition,
  task: Task,
  user: User,
): Promise<ToolCheck> {
  if (tool.transport === 'mock') return checkMockTool(tool.name, task.arguments, user.tenantId);
  // HTTP prerequisites are validated by the strict adapter and the response
  // validator. A non-GET call is never used as a speculative prerequisite check.
  return { passed: true, code: 'HTTP_ADAPTER_CHECK', message: 'The registered HTTP adapter will validate the response before completion.' };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function executeRegisteredTool(
  tool: ToolDefinition,
  task: Task,
  context: ExecutionContext,
): Promise<ToolResult> {
  const execute = tool.transport === 'mock'
    ? executeMockTool(tool.name, task.arguments, context)
    : executeHttpTool(tool, task.arguments, context.idempotencyKey);
  try {
    return await withTimeout(execute, tool.timeoutMs + 1_000, {
      ok: false,
      status: 0,
      errorCode: 'TIMEOUT',
      errorMessage: `The tool did not return a result within ${tool.timeoutMs}ms. Reconcile before retrying.`,
      uncertain: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The tool adapter failed.';
    return {
      ok: false,
      status: 0,
      errorCode: error instanceof Error && error.name === 'AbortError' ? 'TIMEOUT' : 'ADAPTER_ERROR',
      errorMessage: message.slice(0, 300),
      uncertain: error instanceof Error && error.name === 'AbortError',
    };
  }
}

export function validateToolResult(tool: ToolDefinition, result: ToolResult): { valid: boolean; message: string } {
  if (!result.ok) return { valid: false, message: result.errorMessage ?? `Tool returned status ${result.status}.` };
  if (result.status < 200 || result.status >= 300) return { valid: false, message: `Unexpected HTTP status ${result.status}.` };
  if (!result.resourceId && !result.externalReference) {
    return { valid: false, message: 'The tool response did not include a resource or request reference.' };
  }
  if (result.data && (typeof result.data !== 'object' || Array.isArray(result.data))) {
    return { valid: false, message: 'The tool response payload was not an object.' };
  }
  return { valid: true, message: 'Tool response status and resource reference validated.' };
}

export function buildReceipt(
  task: Task,
  user: User,
  result: ToolResult,
  executionKey: string,
  startedAt: string,
  retryCount = 0,
): Receipt {
  const tool = getToolDefinition(task.toolName);
  if (!tool) throw new Error('Cannot build a receipt for an unregistered tool.');
  const validation = validateToolResult(tool, result);
  const finishedAt = now();
  const resultStatus = result.uncertain
    ? 'UNKNOWN_RESULT'
    : result.ok && validation.valid
      ? 'SUCCEEDED'
      : 'FAILED';
  return {
    id: id('rcpt'),
    workflowId: task.workflowId,
    taskId: task.id,
    actorId: user.id,
    toolName: tool.name,
    toolVersion: tool.version,
    executionKey,
    inputHash: safeParameterHash(task.arguments),
    externalReference: result.externalReference ?? result.resourceId,
    resultStatus,
    resultSummary: result.ok && validation.valid
      ? `Verified ${tool.name} result${result.resourceId ? ` for ${result.resourceId}` : ''}.`
      : safeSummary(result.errorMessage ?? validation.message),
    errorCode: result.errorCode ?? (validation.valid ? undefined : 'RESULT_VALIDATION_FAILED'),
    retryCount,
    startedAt,
    finishedAt,
    createdAt: finishedAt,
  };
}
