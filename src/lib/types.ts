export const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const WORKFLOW_STATUSES = [
  'DRAFT',
  'VALIDATING',
  'READY',
  'RUNNING',
  'WAITING_FOR_APPROVAL',
  'COMPLETED',
  'NEEDS_INPUT',
  'REJECTED',
  'FAILED',
  'PARTIALLY_COMPLETED',
  'CANCELLED',
  'UNKNOWN_RESULT',
] as const;
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

export const TASK_STATUSES = [
  'PENDING',
  'CHECKING',
  'BLOCKED',
  'READY',
  'WAITING_FOR_APPROVAL',
  'EXECUTING',
  'SUCCEEDED',
  'FAILED',
  'UNKNOWN_RESULT',
  'SKIPPED',
  'CANCELLED',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type UserRole = 'ADMIN' | 'MEMBER' | 'VIEWER';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tenantId: string;
}

export interface Workflow {
  id: string;
  tenantId: string;
  createdBy: string;
  originalRequest: string;
  goal: string;
  status: WorkflowStatus;
  planVersion: number;
  context: Record<string, unknown>;
  planSource: 'openrouter' | 'deterministic';
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  workflowId: string;
  taskKey: string;
  description: string;
  toolName: string;
  arguments: Record<string, unknown>;
  dependencies: string[];
  expectedOutcome: string;
  failureBehavior: string;
  riskLevel: RiskLevel;
  approvalRequired: boolean;
  status: TaskStatus;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
}

export type ApprovalDecision = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

export interface Approval {
  id: string;
  workflowId: string;
  taskId: string;
  planVersion: number;
  requestedBy: string;
  decidedBy?: string;
  decision: ApprovalDecision;
  approvedParametersHash?: string;
  reason?: string;
  expiresAt: string;
  decidedAt?: string;
  createdAt: string;
}

export interface Receipt {
  id: string;
  workflowId: string;
  taskId: string;
  actorId: string;
  toolName: string;
  toolVersion: string;
  executionKey: string;
  inputHash: string;
  externalReference?: string;
  resultStatus: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN_RESULT';
  resultSummary: string;
  errorCode?: string;
  retryCount: number;
  startedAt: string;
  finishedAt: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  workflowId: string;
  taskId?: string;
  actorId: string;
  eventType: string;
  eventPayload: Record<string, unknown>;
  correlationId: string;
  createdAt: string;
}

export interface WorkflowAggregate {
  workflow: Workflow;
  tasks: Task[];
  approvals: Approval[];
  receipts: Receipt[];
}

export interface WorkflowSummary {
  workflow: Workflow;
  taskCount: number;
  completedTasks: number;
  pendingApprovals: number;
  receiptCount: number;
}

export interface JsonSchema {
  type?: 'object' | 'string' | 'array' | 'number' | 'boolean';
  required?: string[];
  properties?: Record<string, JsonSchema>;
  additionalProperties?: boolean;
  items?: JsonSchema;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  enum?: unknown[];
}

export interface ToolDefinition {
  name: string;
  version: string;
  description: string;
  inputSchema: JsonSchema;
  defaultRisk: RiskLevel;
  requiresApproval: boolean;
  permissionScope: string;
  idempotencySupported: boolean;
  reversible: boolean;
  enabled: boolean;
  owner: string;
  timeoutMs: number;
  maxRetries: number;
  transport: 'mock' | 'http';
  http?: {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    path: string;
    baseUrl: string;
  };
}

export interface ToolCheck {
  passed: boolean;
  code: string;
  message: string;
}

export interface ToolResult {
  ok: boolean;
  status: number;
  resourceId?: string;
  externalReference?: string;
  data?: Record<string, unknown>;
  errorCode?: string;
  errorMessage?: string;
  uncertain?: boolean;
}

export interface PlanDraftTask {
  task_key: string;
  description: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  depends_on: string[];
  expected_outcome?: string;
}

export interface PlanDraft {
  goal: string;
  tasks: PlanDraftTask[];
}
