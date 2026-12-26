import { createPlan } from '../planner/planner';
import { deterministicPlan } from '../planner/deterministicPlanner';
import { normalizePlan, PlanValidationError } from '../planner/planSchema';
import { dependencyCheck, evaluateTaskPolicy } from '../policy/policyEngine';
import { buildReceipt, checkToolPrerequisites, executeRegisteredTool } from '../execution/controller';
import { getToolDefinition } from '../tools/registry';
import { getStore } from '../store';
import { assertTaskTransition, assertWorkflowTransition } from '../state';
import type {
  Approval,
  AuditEvent,
  Task,
  User,
  Workflow,
  WorkflowAggregate,
  WorkflowStatus,
  WorkflowSummary,
} from '../types';
import { asRecord, hashParameters, id, now, redact, safeParameterHash } from '../utils';

const APPROVAL_TTL_MS = 15 * 60 * 1000;
const TERMINAL_TASKS = new Set(['SUCCEEDED', 'SKIPPED', 'CANCELLED']);

const globalLocks = globalThis as typeof globalThis & { __flowguardWorkflowLocks?: Map<string, Promise<unknown>> };

function workflowLocks(): Map<string, Promise<unknown>> {
  if (!globalLocks.__flowguardWorkflowLocks) globalLocks.__flowguardWorkflowLocks = new Map();
  return globalLocks.__flowguardWorkflowLocks;
}

/** Serialize read-modify-write mutations within this serverless instance. */
async function withWorkflowLock<T>(workflowId: string, operation: () => Promise<T>): Promise<T> {
  const locks = workflowLocks();
  const previous = locks.get(workflowId) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const current = new Promise<void>((resolve) => { release = resolve; });
  const tail = previous.then(() => current);
  locks.set(workflowId, tail);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (locks.get(workflowId) === tail) locks.delete(workflowId);
  }
}

export class WorkflowServiceError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

export interface CreateWorkflowInput {
  request: string;
  context?: Record<string, unknown>;
  idempotencyKey?: string;
}

function isTerminalWorkflow(status: WorkflowStatus): boolean {
  return ['COMPLETED', 'REJECTED', 'CANCELLED', 'FAILED', 'NEEDS_INPUT'].includes(status);
}

function setWorkflow(aggregate: WorkflowAggregate, status: WorkflowStatus): void {
  if (aggregate.workflow.status === status) return;
  assertWorkflowTransition(aggregate.workflow.status, status);
  aggregate.workflow.status = status;
  aggregate.workflow.updatedAt = now();
}

function setTask(aggregate: WorkflowAggregate, task: Task, status: Task['status']): void {
  if (task.status === status) return;
  assertTaskTransition(task.status, status);
  task.status = status;
  task.updatedAt = now();
}

async function save(aggregate: WorkflowAggregate): Promise<void> {
  aggregate.workflow.updatedAt = now();
  await getStore().saveAggregate(aggregate);
}

async function record(
  aggregate: WorkflowAggregate,
  actor: User,
  eventType: string,
  payload: Record<string, unknown> = {},
  taskId?: string,
): Promise<void> {
  const event: AuditEvent = {
    id: id('evt'),
    workflowId: aggregate.workflow.id,
    taskId,
    actorId: actor.id,
    eventType,
    eventPayload: asRecord(redact(payload)),
    correlationId: `corr_${aggregate.workflow.id}`,
    createdAt: now(),
  };
  await getStore().appendAudit(event, aggregate.workflow.tenantId);
}

function assertAccess(aggregate: WorkflowAggregate, user: User): void {
  if (aggregate.workflow.tenantId !== user.tenantId) throw new WorkflowServiceError('Workflow not found.', 404);
}

function assertModifier(aggregate: WorkflowAggregate, user: User): void {
  assertAccess(aggregate, user);
  if (user.role !== 'ADMIN' && aggregate.workflow.createdBy !== user.id) {
    throw new WorkflowServiceError('Only the workflow owner or an administrator can change it.', 403);
  }
}

async function ownedAggregate(workflowId: string, user: User): Promise<WorkflowAggregate> {
  const aggregate = await getStore().getAggregate(user.tenantId, workflowId);
  if (!aggregate) throw new WorkflowServiceError('Workflow not found.', 404);
  assertAccess(aggregate, user);
  return aggregate;
}

function currentApproval(aggregate: WorkflowAggregate, task: Task): Approval | undefined {
  const parameterHash = hashParameters(task.arguments);
  return aggregate.approvals
    .filter((approval) =>
      approval.taskId === task.id &&
      approval.planVersion === aggregate.workflow.planVersion &&
      approval.approvedParametersHash === parameterHash &&
      (approval.decision === 'PENDING' || approval.decision === 'APPROVED') &&
      new Date(approval.expiresAt).getTime() > Date.now(),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

function expireStaleApprovals(aggregate: WorkflowAggregate, task: Task): void {
  const parameterHash = hashParameters(task.arguments);
  for (const approval of aggregate.approvals) {
    if (
      approval.taskId === task.id &&
      approval.planVersion === aggregate.workflow.planVersion &&
      (approval.decision === 'PENDING' || approval.decision === 'APPROVED') &&
      (approval.approvedParametersHash !== parameterHash || new Date(approval.expiresAt).getTime() <= Date.now())
    ) {
      approval.decision = 'EXPIRED';
      approval.decidedAt = now();
      approval.reason = 'Approval expired or no longer matches the exact task parameters.';
    }
  }
}

async function ensureApproval(aggregate: WorkflowAggregate, task: Task, user: User): Promise<{ approval: Approval; created: boolean }> {
  expireStaleApprovals(aggregate, task);
  const existing = currentApproval(aggregate, task);
  if (existing) return { approval: existing, created: false };
  const timestamp = now();
  const approval: Approval = {
    id: id('appr'),
    workflowId: aggregate.workflow.id,
    taskId: task.id,
    planVersion: aggregate.workflow.planVersion,
    requestedBy: user.id,
    decision: 'PENDING',
    // Even a pending request carries the hash of the exact parameters shown to
    // the reviewer. The decision is only valid while this hash still matches.
    approvedParametersHash: hashParameters(task.arguments),
    expiresAt: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(),
    createdAt: timestamp,
  };
  aggregate.approvals.push(approval);
  return { approval, created: true };
}

function skipRemaining(aggregate: WorkflowAggregate, exceptTaskId?: string): void {
  for (const task of aggregate.tasks) {
    if (task.id === exceptTaskId || task.status === 'SUCCEEDED' || task.status === 'FAILED' || task.status === 'UNKNOWN_RESULT') continue;
    if (task.status === 'EXECUTING' || task.status === 'CHECKING') {
      throw new WorkflowServiceError('Cannot skip a task while it is executing.', 409);
    }
    if (!TERMINAL_TASKS.has(task.status)) setTask(aggregate, task, 'SKIPPED');
  }
}

async function finalize(aggregate: WorkflowAggregate, user: User): Promise<void> {
  const { tasks, workflow } = aggregate;
  if (!tasks.length) {
    setWorkflow(aggregate, 'NEEDS_INPUT');
    await save(aggregate);
    await record(aggregate, user, 'workflow.needs_input', { reason: 'No executable tasks were produced.' });
    return;
  }
  if (tasks.every((task) => task.status === 'SUCCEEDED')) {
    setWorkflow(aggregate, 'COMPLETED');
    await save(aggregate);
    await record(aggregate, user, 'workflow.completed', { receiptCount: aggregate.receipts.length });
    return;
  }
  if (tasks.some((task) => task.status === 'UNKNOWN_RESULT')) {
    setWorkflow(aggregate, 'UNKNOWN_RESULT');
    await save(aggregate);
    await record(aggregate, user, 'workflow.unknown_result', { reason: 'A tool outcome must be reconciled before retrying.' });
    return;
  }
  if (tasks.some((task) => task.status === 'FAILED')) {
    const target = tasks.some((task) => task.status === 'SUCCEEDED') ? 'PARTIALLY_COMPLETED' : 'FAILED';
    setWorkflow(aggregate, target);
    await save(aggregate);
    await record(aggregate, user, 'workflow.failed', { reason: 'At least one task failed; dependent work was skipped.' });
    return;
  }
  if (tasks.some((task) => task.status === 'BLOCKED')) {
    setWorkflow(aggregate, 'NEEDS_INPUT');
    await save(aggregate);
    await record(aggregate, user, 'workflow.needs_input', { reason: 'A prerequisite or permission check is not satisfied.' });
    return;
  }
  if (tasks.some((task) => task.status === 'WAITING_FOR_APPROVAL')) {
    setWorkflow(aggregate, 'WAITING_FOR_APPROVAL');
    await save(aggregate);
    return;
  }
  if (tasks.some((task) => task.status === 'SKIPPED' || task.status === 'CANCELLED')) {
    setWorkflow(aggregate, 'PARTIALLY_COMPLETED');
    await save(aggregate);
    await record(aggregate, user, 'workflow.partially_completed', { reason: 'Some tasks were skipped or cancelled.' });
    return;
  }
  // Unresolved dependencies are not permission to execute anything.
  setWorkflow(aggregate, 'NEEDS_INPUT');
  await save(aggregate);
  await record(aggregate, user, 'workflow.needs_input', { reason: 'The remaining tasks are waiting on unresolved dependencies.' });
  if (workflow.status === 'RUNNING') workflow.updatedAt = now();
}

async function runReadyTasks(aggregate: WorkflowAggregate, user: User): Promise<void> {
  const { workflow, tasks } = aggregate;
  if (isTerminalWorkflow(workflow.status) && workflow.status !== 'PARTIALLY_COMPLETED') return;
  let guard = 0;
  while (guard++ < 40) {
    if (workflow.status === 'CANCELLED' || workflow.status === 'REJECTED' || workflow.status === 'COMPLETED') return;
    let didWork = false;
    for (const task of tasks) {
      if (TERMINAL_TASKS.has(task.status) || task.status === 'FAILED' || task.status === 'UNKNOWN_RESULT') continue;
      if (task.status === 'EXECUTING' || task.status === 'CHECKING') {
        throw new WorkflowServiceError(`Task ${task.taskKey} is already in progress.`, 409);
      }
      const dependencies = dependencyCheck(task, tasks);
      if (!dependencies.passed) {
        const failedDependency = task.dependencies.some((key) => {
          const dependency = tasks.find((item) => item.taskKey === key);
          return dependency?.status === 'FAILED' || dependency?.status === 'UNKNOWN_RESULT';
        });
        if (failedDependency) {
          setTask(aggregate, task, 'SKIPPED');
          await save(aggregate);
          await record(aggregate, user, 'task.skipped', { reason: dependencies.message }, task.id);
          didWork = true;
          continue;
        }
        continue;
      }
      const policy = evaluateTaskPolicy(task, user);
      if (!policy.allowed) {
        if (task.status !== 'BLOCKED') setTask(aggregate, task, 'BLOCKED');
        skipRemaining(aggregate, task.id);
        setWorkflow(aggregate, 'FAILED');
        await save(aggregate);
        await record(aggregate, user, 'policy.failed', { reasons: policy.reasons, checks: policy.checks }, task.id);
        return;
      }
      if (task.approvalRequired) {
        const approval = currentApproval(aggregate, task);
        const approved = approval?.decision === 'APPROVED';
        if (!approved) {
          const ensured = await ensureApproval(aggregate, task, user);
          setTask(aggregate, task, 'WAITING_FOR_APPROVAL');
          setWorkflow(aggregate, 'WAITING_FOR_APPROVAL');
          await save(aggregate);
          if (ensured.created) {
            await record(aggregate, user, 'approval.requested', {
              taskKey: task.taskKey,
              toolName: task.toolName,
              parametersHash: safeParameterHash(task.arguments),
              expiresAt: ensured.approval.expiresAt,
            }, task.id);
          }
          return;
        }
      }

      // Re-check policy and prerequisites immediately before execution. An
      // approval is never a substitute for a current permission check.
      const freshPolicy = evaluateTaskPolicy(task, user);
      if (!freshPolicy.allowed) throw new WorkflowServiceError('Permissions changed before execution.', 403);
      setTask(aggregate, task, 'CHECKING');
      setWorkflow(aggregate, 'RUNNING');
      await save(aggregate);
      await record(aggregate, user, 'prerequisite.check_started', { toolName: task.toolName }, task.id);
      const tool = getToolDefinition(task.toolName);
      if (!tool) throw new WorkflowServiceError('Tool registry entry disappeared.', 500);
      const check = await checkToolPrerequisites(tool, task, user);
      if (!check.passed) {
        setTask(aggregate, task, 'BLOCKED');
        skipRemaining(aggregate, task.id);
        const target = tasks.some((item) => item.status === 'SUCCEEDED') ? 'PARTIALLY_COMPLETED' : 'NEEDS_INPUT';
        setWorkflow(aggregate, target);
        await save(aggregate);
        await record(aggregate, user, 'prerequisite.check_failed', { ...check }, task.id);
        return;
      }
      await record(aggregate, user, 'prerequisite.check_passed', { ...check }, task.id);
      setTask(aggregate, task, 'EXECUTING');
      task.attemptCount += 1;
      const executionKey = `exec_${task.id}_${task.attemptCount}`;
      const idempotencyKey = `idem_${task.id}`;
      await save(aggregate);
      await record(aggregate, user, 'execution.started', { toolName: task.toolName, executionKey, idempotencyKey, attempt: task.attemptCount }, task.id);
      const startedAt = now();
      const result = await executeRegisteredTool(tool, task, { idempotencyKey, actorId: user.id, tenantId: user.tenantId });
      const receipt = buildReceipt(task, user, result, executionKey, startedAt, task.attemptCount - 1);
      aggregate.receipts.push(receipt);
      setTask(aggregate, task, receipt.resultStatus === 'SUCCEEDED' ? 'SUCCEEDED' : receipt.resultStatus);
      await save(aggregate);
      await record(aggregate, user, 'execution.completed', {
        toolName: task.toolName,
        executionKey,
        resultStatus: receipt.resultStatus,
        externalReference: receipt.externalReference,
        errorCode: receipt.errorCode,
      }, task.id);
      await record(aggregate, user, 'receipt.created', { receiptId: receipt.id, resultStatus: receipt.resultStatus }, task.id);
      if (receipt.resultStatus !== 'SUCCEEDED') {
        skipRemaining(aggregate, task.id);
        const target = receipt.resultStatus === 'UNKNOWN_RESULT'
          ? 'UNKNOWN_RESULT'
          : tasks.some((item) => item.status === 'SUCCEEDED') ? 'PARTIALLY_COMPLETED' : 'FAILED';
        setWorkflow(aggregate, target);
        await save(aggregate);
        await record(aggregate, user, 'workflow.recovery_required', { reason: receipt.resultSummary, receiptId: receipt.id });
        return;
      }
      didWork = true;
      break;
    }
    if (didWork) continue;
    await finalize(aggregate, user);
    return;
  }
  throw new WorkflowServiceError('Workflow scheduling exceeded its safety limit.', 500);
}

async function validateAndRun(aggregate: WorkflowAggregate, user: User): Promise<void> {
  if (aggregate.workflow.status !== 'VALIDATING') setWorkflow(aggregate, 'VALIDATING');
  if (!aggregate.tasks.length) {
    setWorkflow(aggregate, 'NEEDS_INPUT');
    await save(aggregate);
    await record(aggregate, user, 'workflow.needs_input', { reason: 'The plan contains no tasks.' });
    return;
  }
  const invalid = aggregate.tasks
    .map((task) => ({ task, decision: evaluateTaskPolicy(task, user) }))
    .filter((item) => !item.decision.allowed);
  if (invalid.length) {
    for (const { task, decision } of invalid) {
      if (task.status === 'PENDING') setTask(aggregate, task, 'BLOCKED');
      await record(aggregate, user, 'policy.failed', { reasons: decision.reasons, checks: decision.checks }, task.id);
    }
    setWorkflow(aggregate, 'FAILED');
    await save(aggregate);
    return;
  }
  setWorkflow(aggregate, 'READY');
  await save(aggregate);
  await record(aggregate, user, 'plan.validated', { planVersion: aggregate.workflow.planVersion, taskCount: aggregate.tasks.length });
  await runReadyTasks(aggregate, user);
}

async function createWorkflowUnlocked(input: CreateWorkflowInput, user: User): Promise<WorkflowAggregate> {
  const idempotencyKey = input.idempotencyKey?.trim();
  if (idempotencyKey) {
    const existing = (await getStore().listAggregates(user.tenantId)).find((aggregate) =>
      aggregate.workflow.createdBy === user.id && aggregate.workflow.idempotencyKey === idempotencyKey,
    );
    if (existing) return existing;
  }
  const timestamp = now();
  const workflowId = id('wf');
  const aggregate: WorkflowAggregate = {
    workflow: {
      id: workflowId,
      tenantId: user.tenantId,
      createdBy: user.id,
      originalRequest: input.request,
      goal: 'Understanding the request',
      status: 'DRAFT',
      planVersion: 1,
      context: asRecord(redact(input.context ?? {})),
      planSource: 'deterministic',
      idempotencyKey,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    tasks: [],
    approvals: [],
    receipts: [],
  };
  // Save the aggregate before writing its first audit event so both stores can
  // enforce the workflow/tenant foreign key.
  try {
    await save(aggregate);
  } catch (error) {
    // A unique Postgres idempotency index closes the cross-instance race.
    if (idempotencyKey) {
      const existing = (await getStore().listAggregates(user.tenantId)).find((aggregate) =>
        aggregate.workflow.createdBy === user.id && aggregate.workflow.idempotencyKey === idempotencyKey,
      );
      if (existing) return existing;
    }
    throw error;
  }
  await record(aggregate, user, 'request.received', { requestLength: input.request.length });
  let planResult: Awaited<ReturnType<typeof createPlan>>;
  try {
    planResult = await createPlan(input.request, aggregate.workflow.context, user);
    if (!planResult.draft.tasks.length) throw new PlanValidationError('Please provide the missing action or recipient details.');
    let normalized;
    try {
      normalized = normalizePlan(planResult.draft, workflowId, aggregate.workflow.planVersion);
    } catch (error) {
      if (planResult.source !== 'openrouter') throw error;
      const fallbackDraft = deterministicPlan(input.request, aggregate.workflow.context, user);
      normalized = normalizePlan(fallbackDraft, workflowId, aggregate.workflow.planVersion);
      planResult = { ...planResult, source: 'deterministic', fallbackReason: error instanceof Error ? error.message : 'Invalid model plan.' };
    }
    aggregate.tasks = normalized.tasks;
    aggregate.workflow.goal = normalized.goal;
    aggregate.workflow.planSource = planResult.source;
    setWorkflow(aggregate, 'VALIDATING');
    await save(aggregate);
    await record(aggregate, user, 'plan.created', {
      planVersion: aggregate.workflow.planVersion,
      planner: planResult.source,
      taskCount: aggregate.tasks.length,
      fallbackReason: planResult.fallbackReason,
    });
    await validateAndRun(aggregate, user);
  } catch (error) {
    if (aggregate.workflow.status === 'DRAFT' || aggregate.workflow.status === 'VALIDATING') {
      setWorkflow(aggregate, 'NEEDS_INPUT');
      aggregate.workflow.goal = error instanceof Error ? error.message : 'More information is needed.';
      await save(aggregate);
      await record(aggregate, user, 'plan.needs_input', { reason: aggregate.workflow.goal });
    } else {
      throw error;
    }
  }
  return (await ownedAggregate(workflowId, user))!;
}

export async function createWorkflow(input: CreateWorkflowInput, user: User): Promise<WorkflowAggregate> {
  const key = input.idempotencyKey?.trim();
  if (!key) return createWorkflowUnlocked(input, user);
  return withWorkflowLock(`create:${user.tenantId}:${user.id}:${key}`, () => createWorkflowUnlocked(input, user));
}

export async function listWorkflows(user: User): Promise<WorkflowSummary[]> {
  return getStore().summaries(user.tenantId);
}

export async function getWorkflow(workflowId: string, user: User): Promise<WorkflowAggregate> {
  return ownedAggregate(workflowId, user);
}

export async function getAudit(workflowId: string, user: User): Promise<AuditEvent[]> {
  await ownedAggregate(workflowId, user);
  return getStore().listAudit(user.tenantId, workflowId);
}

async function revalidateWorkflowUnlocked(workflowId: string, user: User): Promise<WorkflowAggregate> {
  const aggregate = await ownedAggregate(workflowId, user);
  assertModifier(aggregate, user);
  if (['RUNNING', 'COMPLETED', 'CANCELLED', 'REJECTED'].includes(aggregate.workflow.status)) {
    throw new WorkflowServiceError('This workflow cannot be revalidated in its current state.', 409);
  }
  if (aggregate.tasks.some((task) => task.status === 'EXECUTING' || task.status === 'CHECKING')) {
    throw new WorkflowServiceError('Wait for active tasks to finish before revalidating.', 409);
  }
  if (aggregate.tasks.some((task) => task.status === 'FAILED' || task.status === 'UNKNOWN_RESULT')) {
    throw new WorkflowServiceError('Use the safe retry path for known failures, or reconcile uncertain outcomes first.', 409);
  }
  setWorkflow(aggregate, 'VALIDATING');
  aggregate.workflow.planVersion += 1;
  for (const approval of aggregate.approvals) {
    if (approval.decision === 'PENDING' || approval.decision === 'APPROVED') {
      approval.decision = 'EXPIRED';
      approval.decidedAt = now();
      approval.reason = 'Superseded by a new plan version.';
    }
  }
  for (const task of aggregate.tasks) {
    if (['BLOCKED', 'READY', 'WAITING_FOR_APPROVAL'].includes(task.status)) setTask(aggregate, task, 'PENDING');
  }
  await save(aggregate);
  await record(aggregate, user, 'plan.revalidated', { planVersion: aggregate.workflow.planVersion });
  await validateAndRun(aggregate, user);
  return ownedAggregate(workflowId, user);
}

export async function revalidateWorkflow(workflowId: string, user: User): Promise<WorkflowAggregate> {
  return withWorkflowLock(workflowId, () => revalidateWorkflowUnlocked(workflowId, user));
}

async function decideApprovalUnlocked(
  workflowId: string,
  taskId: string,
  decision: 'APPROVED' | 'REJECTED',
  planVersion: number,
  reason: string,
  user: User,
): Promise<WorkflowAggregate> {
  const aggregate = await ownedAggregate(workflowId, user);
  assertModifier(aggregate, user);
  const task = aggregate.tasks.find((item) => item.id === taskId);
  if (!task) throw new WorkflowServiceError('Task not found.', 404);
  if (task.status !== 'WAITING_FOR_APPROVAL') throw new WorkflowServiceError('This task is not waiting for approval.', 409);
  if (planVersion !== aggregate.workflow.planVersion) throw new WorkflowServiceError('The plan version is stale. Revalidate the workflow.', 409);
  const approval = aggregate.approvals
    .filter((item) => item.taskId === taskId && item.planVersion === planVersion && item.decision === 'PENDING')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!approval) throw new WorkflowServiceError('No active approval request was found.', 409);
  if (new Date(approval.expiresAt).getTime() <= Date.now()) {
    approval.decision = 'EXPIRED';
    await save(aggregate);
    throw new WorkflowServiceError('The approval request has expired. Request a new approval.', 410);
  }
  if (approval.approvedParametersHash !== hashParameters(task.arguments)) {
    throw new WorkflowServiceError('Task parameters changed; a new approval is required.', 409);
  }
  approval.decision = decision;
  approval.decidedBy = user.id;
  approval.decidedAt = now();
  approval.reason = reason.trim() || (decision === 'APPROVED' ? 'Approved by the authorized reviewer.' : 'Rejected by the authorized reviewer.');
  await save(aggregate);
  await record(aggregate, user, decision === 'APPROVED' ? 'approval.approved' : 'approval.rejected', {
    approvalId: approval.id,
    planVersion,
    parametersHash: safeParameterHash(task.arguments),
    reason: approval.reason,
  }, task.id);
  if (decision === 'REJECTED') {
    setTask(aggregate, task, 'SKIPPED');
    skipRemaining(aggregate, task.id);
    setWorkflow(aggregate, 'REJECTED');
    await save(aggregate);
    await record(aggregate, user, 'workflow.rejected', { reason: approval.reason }, task.id);
    return ownedAggregate(workflowId, user);
  }
  await runReadyTasks(aggregate, user);
  return ownedAggregate(workflowId, user);
}

export async function decideApproval(
  workflowId: string,
  taskId: string,
  decision: 'APPROVED' | 'REJECTED',
  planVersion: number,
  reason: string,
  user: User,
): Promise<WorkflowAggregate> {
  return withWorkflowLock(workflowId, () => decideApprovalUnlocked(workflowId, taskId, decision, planVersion, reason, user));
}

async function retryTaskUnlocked(workflowId: string, taskId: string, user: User): Promise<WorkflowAggregate> {
  const aggregate = await ownedAggregate(workflowId, user);
  assertModifier(aggregate, user);
  if (!['FAILED', 'PARTIALLY_COMPLETED'].includes(aggregate.workflow.status)) {
    throw new WorkflowServiceError('Only a failed or partially completed workflow can be retried.', 409);
  }
  const task = aggregate.tasks.find((item) => item.id === taskId);
  if (!task) throw new WorkflowServiceError('Task not found.', 404);
  if (task.status === 'UNKNOWN_RESULT' || aggregate.receipts.some((receipt) => receipt.taskId === task.id && receipt.resultStatus === 'UNKNOWN_RESULT')) {
    throw new WorkflowServiceError('The outcome is uncertain. Reconcile the external resource before any retry.', 409);
  }
  if (task.status !== 'FAILED') throw new WorkflowServiceError('Only a known failed task can be retried.', 409);
  const tool = getToolDefinition(task.toolName);
  if (!tool?.idempotencySupported) {
    throw new WorkflowServiceError('This tool is not idempotent. Create a new workflow instead of retrying blindly.', 409);
  }
  setWorkflow(aggregate, 'VALIDATING');
  setTask(aggregate, task, 'PENDING');
  for (const item of aggregate.tasks) {
    if (item.id !== task.id && item.status === 'SKIPPED') setTask(aggregate, item, 'PENDING');
  }
  for (const approval of aggregate.approvals) {
    if (approval.taskId === task.id && (approval.decision === 'PENDING' || approval.decision === 'APPROVED')) {
      approval.decision = 'EXPIRED';
      approval.decidedAt = now();
      approval.reason = 'A retry requires a fresh approval.';
    }
  }
  await save(aggregate);
  await record(aggregate, user, 'task.retry_requested', { toolName: task.toolName, idempotencyKey: `idem_${task.id}` }, task.id);
  await validateAndRun(aggregate, user);
  return ownedAggregate(workflowId, user);
}

async function cancelWorkflowUnlocked(workflowId: string, user: User): Promise<WorkflowAggregate> {
  const aggregate = await ownedAggregate(workflowId, user);
  assertModifier(aggregate, user);
  if (aggregate.workflow.status === 'CANCELLED') return aggregate;
  if (aggregate.tasks.some((task) => task.status === 'EXECUTING' || task.status === 'CHECKING')) {
    throw new WorkflowServiceError('Cannot cancel while a tool call is active; reconcile it first.', 409);
  }
  for (const approval of aggregate.approvals) {
    if (approval.decision === 'PENDING' || approval.decision === 'APPROVED') {
      approval.decision = 'EXPIRED';
      approval.decidedAt = now();
      approval.reason = 'Workflow cancelled.';
    }
  }
  for (const task of aggregate.tasks) {
    if (!TERMINAL_TASKS.has(task.status) && task.status !== 'FAILED' && task.status !== 'UNKNOWN_RESULT') setTask(aggregate, task, 'CANCELLED');
  }
  setWorkflow(aggregate, 'CANCELLED');
  await save(aggregate);
  await record(aggregate, user, 'workflow.cancelled', { reason: 'Cancelled by the workflow owner.' });
  return ownedAggregate(workflowId, user);
}

export async function retryTask(workflowId: string, taskId: string, user: User): Promise<WorkflowAggregate> {
  return withWorkflowLock(workflowId, () => retryTaskUnlocked(workflowId, taskId, user));
}

export async function cancelWorkflow(workflowId: string, user: User): Promise<WorkflowAggregate> {
  return withWorkflowLock(workflowId, () => cancelWorkflowUnlocked(workflowId, user));
}
