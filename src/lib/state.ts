import type { TaskStatus, WorkflowStatus } from './types';

const workflowTransitions: Record<WorkflowStatus, WorkflowStatus[]> = {
  DRAFT: ['VALIDATING', 'NEEDS_INPUT', 'FAILED', 'CANCELLED'],
  VALIDATING: ['READY', 'NEEDS_INPUT', 'FAILED', 'CANCELLED'],
  READY: ['VALIDATING', 'RUNNING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'UNKNOWN_RESULT', 'WAITING_FOR_APPROVAL', 'NEEDS_INPUT', 'FAILED', 'CANCELLED'],
  RUNNING: ['VALIDATING', 'WAITING_FOR_APPROVAL', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'UNKNOWN_RESULT', 'NEEDS_INPUT', 'CANCELLED'],
  WAITING_FOR_APPROVAL: ['VALIDATING', 'RUNNING', 'REJECTED', 'PARTIALLY_COMPLETED', 'CANCELLED', 'FAILED'],
  COMPLETED: ['CANCELLED'],
  NEEDS_INPUT: ['VALIDATING', 'CANCELLED'],
  REJECTED: ['CANCELLED'],
  FAILED: ['VALIDATING', 'CANCELLED'],
  PARTIALLY_COMPLETED: ['VALIDATING', 'RUNNING', 'CANCELLED'],
  CANCELLED: [],
  UNKNOWN_RESULT: ['VALIDATING', 'RUNNING', 'FAILED', 'CANCELLED'],
};

const taskTransitions: Record<TaskStatus, TaskStatus[]> = {
  PENDING: ['CHECKING', 'BLOCKED', 'READY', 'WAITING_FOR_APPROVAL', 'CANCELLED', 'SKIPPED'],
  CHECKING: ['BLOCKED', 'READY', 'PENDING', 'WAITING_FOR_APPROVAL', 'EXECUTING', 'FAILED', 'CANCELLED'],
  BLOCKED: ['PENDING', 'CHECKING', 'READY', 'WAITING_FOR_APPROVAL', 'CANCELLED', 'SKIPPED'],
  READY: ['PENDING', 'CHECKING', 'WAITING_FOR_APPROVAL', 'EXECUTING', 'CANCELLED'],
  WAITING_FOR_APPROVAL: ['CHECKING', 'EXECUTING', 'SKIPPED', 'CANCELLED', 'PENDING'],
  EXECUTING: ['SUCCEEDED', 'FAILED', 'UNKNOWN_RESULT', 'CANCELLED'],
  SUCCEEDED: [],
  FAILED: ['PENDING', 'SKIPPED', 'CANCELLED'],
  UNKNOWN_RESULT: ['SKIPPED', 'CANCELLED'],
  SKIPPED: ['PENDING', 'CANCELLED'],
  CANCELLED: [],
};

export function canTransitionWorkflow(from: WorkflowStatus, to: WorkflowStatus): boolean {
  return from === to || workflowTransitions[from].includes(to);
}

export function canTransitionTask(from: TaskStatus, to: TaskStatus): boolean {
  return from === to || taskTransitions[from].includes(to);
}

export function assertWorkflowTransition(from: WorkflowStatus, to: WorkflowStatus): void {
  if (!canTransitionWorkflow(from, to)) throw new Error(`Invalid workflow transition: ${from} -> ${to}`);
}

export function assertTaskTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransitionTask(from, to)) throw new Error(`Invalid task transition: ${from} -> ${to}`);
}
