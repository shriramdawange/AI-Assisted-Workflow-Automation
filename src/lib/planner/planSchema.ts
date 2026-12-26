import type { JsonSchema, PlanDraft, PlanDraftTask, Task, ToolDefinition } from '../types';
import { getToolDefinition } from '../tools/registry';
import { asRecord, now } from '../utils';

export class PlanValidationError extends Error {}

function typeMatches(value: unknown, type: JsonSchema['type']): boolean {
  if (!type) return true;
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return !!value && typeof value === 'object' && !Array.isArray(value);
  return typeof value === type;
}

/** A small, strict JSON-schema validator for the registry's deliberately simple schemas. */
export function validateAgainstSchema(value: unknown, schema: JsonSchema, path = 'arguments'): string[] {
  const errors: string[] = [];
  if (schema.enum && !schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value))) {
    errors.push(`${path} must be one of ${schema.enum.join(', ')}`);
  }
  if (!typeMatches(value, schema.type)) {
    errors.push(`${path} must be ${schema.type ?? 'a valid value'}`);
    return errors;
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path} is too short`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path} is too long`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path} has an invalid format`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} needs at least ${schema.minItems} item(s)`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} has too many items`);
    if (schema.items) value.forEach((item, index) => errors.push(...validateAgainstSchema(item, schema.items!, `${path}[${index}]`)));
  }
  if (schema.type === 'object') {
    const record = asRecord(value);
    for (const required of schema.required ?? []) {
      if (!(required in record)) errors.push(`${path}.${required} is required`);
    }
    const properties = schema.properties ?? {};
    for (const [key, item] of Object.entries(record)) {
      if (properties[key]) errors.push(...validateAgainstSchema(item, properties[key], `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${path}.${key} is not an allowed argument`);
    }
  }
  return errors;
}

function assertNoSecretArguments(value: unknown, path = 'arguments'): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (/(secret|password|token|api[_-]?key|authorization|credential|private[_-]?key)/i.test(key)) {
      throw new PlanValidationError(`${path}.${key} is not allowed. Use a scoped environment credential instead.`);
    }
    assertNoSecretArguments(child, `${path}.${key}`);
  }
}

export function validateToolArguments(tool: ToolDefinition, args: unknown): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new PlanValidationError(`${tool.name} arguments must be an object.`);
  }
  assertNoSecretArguments(args);
  const errors = validateAgainstSchema(args, tool.inputSchema);
  if (errors.length) throw new PlanValidationError(`${tool.name}: ${errors.join('; ')}`);
  return asRecord(args);
}

function assertAcyclic(tasks: Array<{ taskKey: string; dependencies: string[] }>): void {
  const keys = new Set(tasks.map((task) => task.taskKey));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const byKey = new Map(tasks.map((task) => [task.taskKey, task]));
  const visit = (key: string): void => {
    if (visiting.has(key)) throw new PlanValidationError('Task dependencies contain a cycle.');
    if (visited.has(key)) return;
    visiting.add(key);
    for (const dependency of byKey.get(key)?.dependencies ?? []) {
      if (!keys.has(dependency)) throw new PlanValidationError(`Unknown dependency "${dependency}".`);
      visit(dependency);
    }
    visiting.delete(key);
    visited.add(key);
  };
  tasks.forEach((task) => visit(task.taskKey));
}

/**
 * Convert untrusted model output into a server-owned task. Risk, approval,
 * status and permissions are never copied from the model response.
 */
export function normalizePlan(
  draft: PlanDraft,
  workflowId: string,
  planVersion = 1,
): { tasks: Task[]; goal: string } {
  if (!draft || typeof draft !== 'object' || !Array.isArray(draft.tasks)) {
    throw new PlanValidationError('The planner did not return a valid task list.');
  }
  if (draft.tasks.length === 0 || draft.tasks.length > 12) {
    throw new PlanValidationError('A plan must contain between 1 and 12 tasks.');
  }
  const seen = new Set<string>();
  const tasks: Task[] = draft.tasks.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new PlanValidationError(`Task ${index + 1} is invalid.`);
    const taskKey = typeof raw.task_key === 'string' ? raw.task_key.trim() : `T${index + 1}`;
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(taskKey)) throw new PlanValidationError(`Invalid task key "${taskKey}".`);
    if (seen.has(taskKey)) throw new PlanValidationError(`Duplicate task key "${taskKey}".`);
    seen.add(taskKey);
    if (typeof raw.tool_name !== 'string') throw new PlanValidationError(`${taskKey} has no tool name.`);
    const tool = getToolDefinition(raw.tool_name);
    if (!tool) throw new PlanValidationError(`Tool "${raw.tool_name}" is not in the approved registry.`);
    if (!tool.enabled) throw new PlanValidationError(`Tool "${tool.name}" is disabled by policy.`);
    const args = validateToolArguments(tool, raw.arguments);
    const dependencies = Array.isArray(raw.depends_on) ? raw.depends_on : [];
    if (dependencies.some((dependency) => typeof dependency !== 'string')) {
      throw new PlanValidationError(`${taskKey} has an invalid dependency.`);
    }
    const timestamp = now();
    return {
      id: `task_${workflowId}_${taskKey}`,
      workflowId,
      taskKey,
      description: typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim().slice(0, 300)
        : `Run ${tool.name}`,
      toolName: tool.name,
      arguments: args,
      dependencies: dependencies.map((dependency) => dependency.trim()),
      expectedOutcome: typeof raw.expected_outcome === 'string'
        ? raw.expected_outcome.slice(0, 300)
        : `Verify that ${tool.name} completed its registered operation.`,
      failureBehavior: 'Stop dependent tasks and require reconciliation before retrying.',
      riskLevel: tool.defaultRisk,
      approvalRequired: tool.requiresApproval || tool.defaultRisk === 'HIGH' || tool.defaultRisk === 'CRITICAL',
      status: 'PENDING',
      attemptCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  });
  // Dependencies may refer to tasks that appear later in the list.
  for (const task of tasks) {
    for (const dependency of task.dependencies) {
      if (!seen.has(dependency)) throw new PlanValidationError(`Unknown dependency "${dependency}" in ${task.taskKey}.`);
      if (dependency === task.taskKey) throw new PlanValidationError('A task cannot depend on itself.');
    }
  }
  assertAcyclic(tasks);
  return { tasks, goal: typeof draft.goal === 'string' && draft.goal.trim() ? draft.goal.trim().slice(0, 300) : 'Complete the requested workflow' };
}

export function parsePlanDraft(value: unknown): PlanDraft {
  if (!value || typeof value !== 'object') throw new PlanValidationError('Planner response is not an object.');
  const record = asRecord(value);
  const tasks = Array.isArray(record.tasks) ? record.tasks : [];
  return {
    goal: typeof record.goal === 'string' ? record.goal : 'Complete the requested workflow',
    tasks: tasks.map((task, index) => {
      const item = asRecord(task);
      return {
        task_key: typeof item.task_key === 'string' ? item.task_key : `T${index + 1}`,
        description: typeof item.description === 'string' ? item.description : '',
        tool_name: typeof item.tool_name === 'string' ? item.tool_name : '',
        arguments: asRecord(item.arguments),
        depends_on: Array.isArray(item.depends_on) ? item.depends_on : [],
        expected_outcome: typeof item.expected_outcome === 'string' ? item.expected_outcome : undefined,
      };
    }),
  };
}
