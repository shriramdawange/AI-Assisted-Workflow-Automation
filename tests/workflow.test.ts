import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { JsonStore } from '../src/lib/jsonStore';
import { setStoreForTests } from '../src/lib/store';
import { resetMockState, mockState } from '../src/lib/tools/mockAdapter';
import {
  cancelWorkflow,
  createWorkflow,
  decideApproval,
  getAudit,
  getWorkflow,
  listWorkflows,
} from '../src/lib/workflows/service';
import { normalizePlan, PlanValidationError } from '../src/lib/planner/planSchema';
import { deterministicPlan } from '../src/lib/planner/deterministicPlanner';
import { hashParameters, safeParameterHash } from '../src/lib/utils';
import { canTransitionTask, canTransitionWorkflow } from '../src/lib/state';
import type { User } from '../src/lib/types';

const user: User = { id: 'user_test', name: 'Test Admin', email: 'admin@example.com', role: 'ADMIN', tenantId: 'demo-tenant' };
const otherTenantUser: User = { ...user, id: 'user_other', tenantId: 'tenant-b' };
let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'flowguard-test-'));
  setStoreForTests(new JsonStore(path.join(directory, 'store.json')));
  resetMockState();
  delete process.env.OPENROUTER_API_KEY;
});

afterEach(async () => {
  setStoreForTests(undefined);
  await rm(directory, { recursive: true, force: true });
});

describe('controlled workflow execution', () => {
  it('plans, checks prerequisites, waits for approval, and verifies every receipt', async () => {
    const created = await createWorkflow({
      request: 'Create a project folder called Q4 Reports in project Alpha and notify team@example.com',
      context: { project_id: 'project_123' },
    }, user);
    expect(created.workflow.status).toBe('WAITING_FOR_APPROVAL');
    expect(created.tasks).toHaveLength(3);
    expect(created.receipts).toHaveLength(2);
    expect(created.tasks[2].status).toBe('WAITING_FOR_APPROVAL');
    expect(created.approvals[0].decision).toBe('PENDING');

    const approved = await decideApproval(created.workflow.id, created.tasks[2].id, 'APPROVED', 1, 'Recipients verified', user);
    expect(approved.workflow.status).toBe('COMPLETED');
    expect(approved.tasks.every((task) => task.status === 'SUCCEEDED')).toBe(true);
    expect(approved.receipts).toHaveLength(3);
    expect(approved.receipts.every((receipt) => receipt.resultStatus === 'SUCCEEDED')).toBe(true);
    expect(Object.keys(mockState().notifications)).toHaveLength(1);

    const events = await getAudit(created.workflow.id, user);
    expect(events.map((event) => event.eventType)).toEqual(expect.arrayContaining([
      'request.received', 'plan.created', 'plan.validated', 'prerequisite.check_passed',
      'execution.started', 'receipt.created', 'approval.requested', 'approval.approved', 'workflow.completed',
    ]));
  });

  it('does not call a sensitive adapter when approval is rejected', async () => {
    const created = await createWorkflow({ request: 'Create a folder called Reports and notify team@example.com' }, user);
    const rejected = await decideApproval(created.workflow.id, created.tasks[2].id, 'REJECTED', 1, 'Do not send', user);
    expect(rejected.workflow.status).toBe('REJECTED');
    expect(rejected.tasks[2].status).toBe('SKIPPED');
    expect(Object.keys(mockState().notifications)).toHaveLength(0);
    expect(rejected.receipts).toHaveLength(2);
  });

  it('deduplicates concurrent submissions with the same idempotency key', async () => {
    const input = { request: 'Read project project_123', idempotencyKey: 'submission-test-key-123' };
    const [first, second] = await Promise.all([createWorkflow(input, user), createWorkflow(input, user)]);
    expect(first.workflow.id).toBe(second.workflow.id);
    expect(await listWorkflows(user)).toHaveLength(1);
  });

  it('serializes concurrent approval decisions without a duplicate send', async () => {
    const created = await createWorkflow({ request: 'Create a folder called Reports and notify team@example.com' }, user);
    const task = created.tasks[2];
    const results = await Promise.allSettled([
      decideApproval(created.workflow.id, task.id, 'APPROVED', 1, 'First', user),
      decideApproval(created.workflow.id, task.id, 'APPROVED', 1, 'Second', user),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(Object.keys(mockState().notifications)).toHaveLength(1);
  });

  it('enforces tenant isolation', async () => {
    const created = await createWorkflow({ request: 'Read project project_123' }, user);
    await expect(getWorkflow(created.workflow.id, otherTenantUser)).rejects.toMatchObject({ status: 404 });
  });

  it('does not expose a sandbox resource owned by another tenant', async () => {
    const created = await createWorkflow({ request: 'Read project project_123', context: { project_id: 'project_123' } }, otherTenantUser);
    expect(created.workflow.status).toBe('NEEDS_INPUT');
    expect(created.receipts).toHaveLength(0);
    expect(created.tasks[0].status).toBe('BLOCKED');
  });

  it('cancels pending work without executing it', async () => {
    const created = await createWorkflow({ request: 'Create a folder called Reports and notify team@example.com' }, user);
    const cancelled = await cancelWorkflow(created.workflow.id, user);
    expect(cancelled.workflow.status).toBe('CANCELLED');
    expect(cancelled.tasks[2].status).toBe('CANCELLED');
    expect(Object.keys(mockState().notifications)).toHaveLength(0);
  });
});

describe('plan and policy safety', () => {
  it('rejects model-invented tools', () => {
    expect(() => normalizePlan({
      goal: 'Unsafe',
      tasks: [{ task_key: 'T1', description: 'Delete', tool_name: 'not_registered', arguments: {}, depends_on: [] }],
    }, 'wf_test')).toThrow(PlanValidationError);
  });

  it('rejects disabled critical tools', () => {
    expect(() => normalizePlan({
      goal: 'Delete',
      tasks: [{ task_key: 'T1', description: 'Delete', tool_name: 'project.delete_folder', arguments: { projectId: 'project_123', folderId: 'folder_1' }, depends_on: [] }],
    }, 'wf_test')).toThrow(/disabled/);
  });

  it('supports combined folder, member, and notification planning with explicit context', () => {
    const plan = deterministicPlan(
      'Create a project folder called Reports, add the approved team member, and send them a notification',
      { project_id: 'project_123', members: [{ email: 'member@example.com' }] },
      user,
    );
    expect(plan.tasks.map((task) => task.tool_name)).toEqual([
      'project.get', 'project.create_folder', 'project.add_member', 'notification.send',
    ]);
    expect(plan.tasks[1].arguments.folderName).toBe('Reports');
  });

  it('binds approvals to exact values while keeping receipt hashes redacted', () => {
    expect(hashParameters({ token: 'first' })).not.toBe(hashParameters({ token: 'second' }));
    expect(safeParameterHash({ token: 'first' })).toBe(safeParameterHash({ token: 'second' }));
  });

  it('enforces explicit state transitions', () => {
    expect(canTransitionWorkflow('RUNNING', 'COMPLETED')).toBe(true);
    expect(canTransitionWorkflow('COMPLETED', 'RUNNING')).toBe(false);
    expect(canTransitionTask('EXECUTING', 'SUCCEEDED')).toBe(true);
    expect(canTransitionTask('PENDING', 'SUCCEEDED')).toBe(false);
  });
});
