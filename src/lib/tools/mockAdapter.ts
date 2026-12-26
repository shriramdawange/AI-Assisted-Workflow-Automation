import type { ToolCheck, ToolResult } from '../types';
import { id } from '../utils';

interface MockProject {
  id: string;
  name: string;
  tenantId: string;
  folders: Record<string, { id: string; name: string; projectId: string }>;
  members: Array<{ email: string; role: string }>;
}

interface MockState {
  projects: Record<string, MockProject>;
  drafts: Record<string, Record<string, unknown>>;
  notifications: Record<string, Record<string, unknown>>;
  idempotency: Record<string, ToolResult>;
}

const globalMock = globalThis as typeof globalThis & { __flowguardMock?: MockState };

function initialState(): MockState {
  const project: MockProject = {
    id: 'project_123',
    name: 'Alpha',
    tenantId: 'demo-tenant',
    folders: {},
    members: [{ email: 'owner@example.com', role: 'ADMIN' }],
  };
  return { projects: { [project.id]: project }, drafts: {}, notifications: {}, idempotency: {} };
}

export function mockState(): MockState {
  if (!globalMock.__flowguardMock) globalMock.__flowguardMock = initialState();
  return globalMock.__flowguardMock;
}

export function resetMockState(): void {
  globalMock.__flowguardMock = initialState();
}

function projectOrError(projectId: string, tenantId?: string): { project?: MockProject; error?: ToolResult } {
  const project = mockState().projects[projectId];
  if (!project) {
    return { error: { ok: false, status: 404, errorCode: 'PROJECT_NOT_FOUND', errorMessage: `Project ${projectId} was not found.` } };
  }
  if (tenantId && project.tenantId !== tenantId) {
    return { error: { ok: false, status: 403, errorCode: 'TENANT_FORBIDDEN', errorMessage: 'The project belongs to another tenant.' } };
  }
  return { project };
}

export function checkMockTool(toolName: string, args: Record<string, unknown>, tenantId?: string): ToolCheck {
  const projectId = String(args.projectId ?? '');
  const { project, error } = projectOrError(projectId, tenantId);
  if (error) return { passed: false, code: error.errorCode ?? 'PREREQUISITE_FAILED', message: error.errorMessage ?? 'Prerequisite failed.' };
  if (!project) return { passed: false, code: 'PROJECT_NOT_FOUND', message: 'Project not found.' };
  if (toolName === 'project.add_member' && project.members.some((member) => member.email === String(args.email).toLowerCase())) {
    return { passed: true, code: 'MEMBER_ALREADY_PRESENT', message: 'Member already exists; the idempotent operation will return the existing resource.' };
  }
  if (toolName === 'project.create_folder' && Object.values(project.folders).some((folder) => folder.name === String(args.folderName))) {
    return { passed: true, code: 'FOLDER_ALREADY_PRESENT', message: 'Folder already exists; the idempotency key will prevent a duplicate.' };
  }
  return { passed: true, code: 'PREREQUISITES_OK', message: 'Project and caller prerequisites are satisfied.' };
}

export async function executeMockTool(
  toolName: string,
  args: Record<string, unknown>,
  context: { idempotencyKey: string; actorId: string; tenantId: string },
): Promise<ToolResult> {
  const state = mockState();
  const cached = state.idempotency[`${toolName}:${context.idempotencyKey}`];
  if (cached) return { ...cached, data: { ...cached.data, idempotentReplay: true } };
  const { project, error } = projectOrError(String(args.projectId ?? ''), context.tenantId);
  if (error || !project) return error ?? { ok: false, status: 404, errorCode: 'PROJECT_NOT_FOUND' };
  let result: ToolResult;
  switch (toolName) {
    case 'project.get':
      result = {
        ok: true, status: 200, resourceId: project.id, externalReference: `project:${project.id}`,
        data: { project: { id: project.id, name: project.name, tenantId: project.tenantId }, folderCount: Object.keys(project.folders).length },
      };
      break;
    case 'project.create_folder': {
      const folderName = String(args.folderName);
      const existing = Object.values(project.folders).find((folder) => folder.name === folderName);
      const folder = existing ?? { id: id('folder'), name: folderName, projectId: project.id };
      project.folders[folder.id] = folder;
      result = { ok: true, status: existing ? 200 : 201, resourceId: folder.id, externalReference: folder.id, data: { folder } };
      break;
    }
    case 'project.list_members':
      result = { ok: true, status: 200, resourceId: project.id, externalReference: `members:${project.id}`, data: { members: project.members } };
      break;
    case 'project.add_member': {
      const email = String(args.email).toLowerCase();
      const role = String(args.role);
      const existing = project.members.find((member) => member.email === email);
      if (!existing) project.members.push({ email, role });
      result = { ok: true, status: existing ? 200 : 201, resourceId: email, externalReference: `member:${project.id}:${email}`, data: { member: existing ?? { email, role }, projectId: project.id } };
      break;
    }
    case 'notification.draft': {
      const draftId = id('draft');
      const draft = { id: draftId, projectId: project.id, recipients: args.recipients, message: args.message, status: 'DRAFT' };
      state.drafts[draftId] = draft;
      result = { ok: true, status: 201, resourceId: draftId, externalReference: draftId, data: { draft } };
      break;
    }
    case 'notification.send': {
      const messageId = id('msg');
      const notification = { id: messageId, projectId: project.id, recipients: args.recipients, message: args.message, status: 'SENT' };
      state.notifications[messageId] = notification;
      result = { ok: true, status: 202, resourceId: messageId, externalReference: messageId, data: { notification } };
      break;
    }
    case 'project.delete_folder':
      result = { ok: false, status: 403, errorCode: 'CRITICAL_BLOCKED', errorMessage: 'Destructive operations are disabled.' };
      break;
    default:
      result = { ok: false, status: 400, errorCode: 'UNKNOWN_TOOL', errorMessage: `No mock adapter for ${toolName}.` };
  }
  // Cache successful idempotent results only. A known failure can be retried
  // with the same idempotency key; an uncertain result is never auto-retried.
  if (toolName !== 'notification.send' && result.ok) state.idempotency[`${toolName}:${context.idempotencyKey}`] = result;
  return result;
}
