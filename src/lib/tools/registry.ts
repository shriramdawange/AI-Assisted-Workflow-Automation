import type { JsonSchema, ToolDefinition } from '../types';

const projectId: JsonSchema = { type: 'string', minLength: 1, maxLength: 120 };
const email: JsonSchema = {
  type: 'string',
  minLength: 3,
  maxLength: 254,
  pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$',
};
const recipients: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 50,
  items: email,
};

/**
 * The registry is the only source of executable tools. A model can propose a
 * tool name, but it can never add a definition or change these rules.
 */
export const TOOL_REGISTRY: ToolDefinition[] = [
  {
    name: 'project.get',
    version: '1.0.0',
    description: 'Read a permitted project description from the sandbox directory.',
    inputSchema: {
      type: 'object',
      required: ['projectId'],
      properties: { projectId },
      additionalProperties: false,
    },
    defaultRisk: 'LOW',
    requiresApproval: false,
    permissionScope: 'project:read',
    idempotencySupported: true,
    reversible: true,
    enabled: true,
    owner: 'sandbox-directory',
    timeoutMs: 5_000,
    maxRetries: 1,
    transport: 'mock',
  },
  {
    name: 'project.create_folder',
    version: '1.0.0',
    description: 'Create a folder inside an existing project.',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'folderName'],
      properties: {
        projectId,
        folderName: { type: 'string', minLength: 1, maxLength: 100 },
      },
      additionalProperties: false,
    },
    defaultRisk: 'MEDIUM',
    requiresApproval: false,
    permissionScope: 'project:folder:create',
    idempotencySupported: true,
    reversible: true,
    enabled: true,
    owner: 'sandbox-directory',
    timeoutMs: 8_000,
    maxRetries: 1,
    transport: 'mock',
  },
  {
    name: 'project.list_members',
    version: '1.0.0',
    description: 'List members who are eligible to be added to a project.',
    inputSchema: {
      type: 'object',
      required: ['projectId'],
      properties: { projectId },
      additionalProperties: false,
    },
    defaultRisk: 'LOW',
    requiresApproval: false,
    permissionScope: 'project:member:read',
    idempotencySupported: true,
    reversible: true,
    enabled: true,
    owner: 'sandbox-directory',
    timeoutMs: 5_000,
    maxRetries: 1,
    transport: 'mock',
  },
  {
    name: 'project.add_member',
    version: '1.0.0',
    description: 'Add an approved team member to a project.',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'email', 'role'],
      properties: {
        projectId,
        email,
        role: { type: 'string', enum: ['MEMBER', 'VIEWER'] },
      },
      additionalProperties: false,
    },
    defaultRisk: 'HIGH',
    requiresApproval: true,
    permissionScope: 'project:member:add',
    idempotencySupported: true,
    reversible: true,
    enabled: true,
    owner: 'sandbox-directory',
    timeoutMs: 8_000,
    maxRetries: 0,
    transport: 'mock',
  },
  {
    name: 'notification.draft',
    version: '1.0.0',
    description: 'Draft a notification without sending it externally.',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'recipients', 'message'],
      properties: {
        projectId,
        recipients,
        message: { type: 'string', minLength: 1, maxLength: 2_000 },
      },
      additionalProperties: false,
    },
    defaultRisk: 'LOW',
    requiresApproval: false,
    permissionScope: 'notification:draft',
    idempotencySupported: true,
    reversible: true,
    enabled: true,
    owner: 'sandbox-messaging',
    timeoutMs: 5_000,
    maxRetries: 1,
    transport: 'mock',
  },
  {
    name: 'notification.send',
    version: '1.0.0',
    description: 'Send a notification to approved recipients. Always requires human approval.',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'recipients', 'message'],
      properties: {
        projectId,
        recipients,
        message: { type: 'string', minLength: 1, maxLength: 2_000 },
      },
      additionalProperties: false,
    },
    defaultRisk: 'HIGH',
    requiresApproval: true,
    permissionScope: 'notification:send',
    idempotencySupported: false,
    reversible: false,
    enabled: true,
    owner: 'sandbox-messaging',
    timeoutMs: 8_000,
    maxRetries: 0,
    transport: 'mock',
  },
  {
    name: 'project.delete_folder',
    version: '1.0.0',
    description: 'Destructive operation reserved for a separately authorized deployment.',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'folderId'],
      properties: { projectId, folderId: { type: 'string', minLength: 1 } },
      additionalProperties: false,
    },
    defaultRisk: 'CRITICAL',
    requiresApproval: true,
    permissionScope: 'project:folder:delete',
    idempotencySupported: false,
    reversible: false,
    enabled: false,
    owner: 'sandbox-directory',
    timeoutMs: 5_000,
    maxRetries: 0,
    transport: 'mock',
  },
];

export function getToolDefinition(name: string): ToolDefinition | undefined {
  return TOOL_REGISTRY.find((tool) => tool.name === name);
}

export function listToolDefinitions(): ToolDefinition[] {
  return TOOL_REGISTRY;
}

export function assertToolEnabled(name: string): ToolDefinition {
  const tool = getToolDefinition(name);
  if (!tool) throw new Error(`Tool "${name}" is not present in the approved registry.`);
  if (!tool.enabled) throw new Error(`Tool "${name}" is disabled by policy.`);
  return tool;
}
