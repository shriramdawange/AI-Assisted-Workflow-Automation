import type { Task, ToolCheck, User } from '../types';
import { getToolDefinition } from '../tools/registry';

const ROLE_SCOPES: Record<User['role'], string[]> = {
  ADMIN: ['*'],
  MEMBER: [
    'project:read',
    'project:folder:create',
    'project:member:read',
    'project:member:add',
    'notification:draft',
    'notification:send',
  ],
  VIEWER: ['project:read', 'project:member:read'],
};

export interface PolicyDecision {
  allowed: boolean;
  approvalRequired: boolean;
  reasons: string[];
  checks: ToolCheck[];
}

export function hasPermission(user: User, scope: string): boolean {
  const scopes = ROLE_SCOPES[user.role];
  return scopes.includes('*') || scopes.includes(scope);
}

export function evaluateTaskPolicy(task: Task, user: User): PolicyDecision {
  const tool = getToolDefinition(task.toolName);
  const reasons: string[] = [];
  const checks: ToolCheck[] = [];
  if (!tool) {
    return { allowed: false, approvalRequired: false, reasons: ['Tool is not registered.'], checks };
  }
  if (!tool.enabled) {
    reasons.push(`Tool ${tool.name} is disabled by policy.`);
    checks.push({ passed: false, code: 'TOOL_DISABLED', message: reasons[0] });
  }
  if (task.riskLevel !== tool.defaultRisk) {
    reasons.push('Risk level was changed outside the registry.');
    checks.push({ passed: false, code: 'RISK_TAMPERING', message: reasons.at(-1)! });
  }
  if (!hasPermission(user, tool.permissionScope)) {
    reasons.push(`Missing permission scope: ${tool.permissionScope}.`);
    checks.push({ passed: false, code: 'PERMISSION_DENIED', message: reasons.at(-1)! });
  }
  if (tool.defaultRisk === 'CRITICAL') {
    reasons.push('Critical operations are blocked by default in this deployment.');
    checks.push({ passed: false, code: 'CRITICAL_BLOCKED', message: reasons.at(-1)! });
  }
  const approvalRequired = tool.requiresApproval || tool.defaultRisk === 'HIGH' || tool.defaultRisk === 'CRITICAL';
  if (task.approvalRequired !== approvalRequired) {
    reasons.push('Approval requirement does not match the registered policy.');
    checks.push({ passed: false, code: 'APPROVAL_TAMPERING', message: reasons.at(-1)! });
  }
  return { allowed: reasons.length === 0, approvalRequired, reasons, checks };
}

export function dependencyCheck(task: Task, tasks: Task[]): ToolCheck {
  const byKey = new Map(tasks.map((item) => [item.taskKey, item]));
  const incomplete = task.dependencies
    .map((key) => byKey.get(key))
    .filter((dependency) => !dependency || dependency.status !== 'SUCCEEDED');
  if (incomplete.length) {
    return {
      passed: false,
      code: 'DEPENDENCY_NOT_READY',
      message: `Waiting for ${incomplete.map((item) => item?.taskKey ?? 'unknown').join(', ')} to complete successfully.`,
    };
  }
  return { passed: true, code: 'DEPENDENCIES_OK', message: 'All dependencies completed successfully.' };
}
