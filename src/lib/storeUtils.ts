import type { WorkflowAggregate, WorkflowSummary } from './types';

export function summarize(aggregate: WorkflowAggregate): WorkflowSummary {
  const { workflow, tasks, receipts, approvals } = aggregate;
  return {
    workflow,
    taskCount: tasks.length,
    completedTasks: tasks.filter((task) => task.status === 'SUCCEEDED').length,
    pendingApprovals: approvals.filter((approval) => approval.decision === 'PENDING').length,
    receiptCount: receipts.length,
  };
}
