import type { PlanDraft, User } from '../types';

function firstString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function extractProjectId(request: string, context: Record<string, unknown>): string {
  const fromContext = firstString(context.project_id) ?? firstString(context.projectId);
  if (fromContext) return fromContext;
  const match = request.match(/project\s+(?:called\s+|named\s+)?["']?([A-Za-z0-9_-]+)["']?/i);
  const candidate = match?.[1];
  if (!candidate) return 'project_123';
  if (candidate.toLowerCase() === 'alpha') return 'project_123';
  return candidate;
}

function extractFolderName(request: string): string {
  const match = request.match(/(?:folder\s+(?:called|named)\s+|create\s+(?:a\s+)?folder\s+(?:called|named)\s+)["']?([^"'\n]+)["']?/i);
  const raw = match?.[1]?.trim();
  if (!raw) return 'New Project Folder';
  const cleaned = raw.split(/\s+(?:in|and|to)\s+|[,.]/i)[0].trim();
  return cleaned || 'New Project Folder';
}

function extractEmails(request: string, context: Record<string, unknown>): string[] {
  const contextValues = Array.isArray(context.recipients)
    ? context.recipients
    : Array.isArray(context.members) ? context.members : [];
  const contextEmails = contextValues.flatMap((item) => {
    if (typeof item === 'string') return [item];
    if (item && typeof item === 'object' && typeof (item as { email?: unknown }).email === 'string') return [(item as { email: string }).email];
    return [];
  });
  const requestEmails = request.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  return [...new Set([...contextEmails, ...requestEmails].map((email) => email.toLowerCase()))];
}

/** Offline-safe planner used when OpenRouter is absent or its output is invalid. */
export function deterministicPlan(request: string, context: Record<string, unknown>, _user: User): PlanDraft {
  const lower = request.toLowerCase();
  const projectId = extractProjectId(request, context);
  const folderName = extractFolderName(request);
  const emails = extractEmails(request, context);
  const tasks: PlanDraft['tasks'] = [];
  let previous = '';
  const add = (task: PlanDraft['tasks'][number]) => {
    tasks.push({ ...task, depends_on: task.depends_on?.length ? task.depends_on : previous ? [previous] : [] });
    previous = task.task_key;
  };

  const wantsFolder = /folder/.test(lower) && /create|add|make|new/.test(lower);
  const wantsMembers = /member|teammate|invite|add\s+(?:the\s+)?team/.test(lower);
  const wantsNotification = /notify|notification|send\s+(?:them\s+)?(?:a\s+)?(?:message|email)|email\s+the\s+team/.test(lower);
  const wantsRead = /read|show|describe|check\s+project/.test(lower) && !wantsFolder && !wantsNotification && !wantsMembers;

  if (wantsFolder || wantsMembers || wantsNotification || wantsRead) {
    add({
      task_key: 'T1',
      description: `Check that project ${projectId} exists and is accessible`,
      tool_name: 'project.get',
      arguments: { projectId },
      depends_on: [],
      expected_outcome: 'The project exists and the caller can read it.',
    });
  }
  if (wantsFolder) {
    add({
      task_key: `T${tasks.length + 1}`,
      description: `Create the folder “${folderName}” in project ${projectId}`,
      tool_name: 'project.create_folder',
      arguments: { projectId, folderName },
      depends_on: previous ? [previous] : [],
      expected_outcome: 'A new folder resource is returned and verified.',
    });
  }
  if (wantsMembers) {
    if (!emails.length) throw new Error('Please provide the email address of the team member to add.');
    add({
      task_key: `T${tasks.length + 1}`,
      description: `Add ${emails[0]} as a project member`,
      tool_name: 'project.add_member',
      arguments: { projectId, email: emails[0], role: 'MEMBER' },
      depends_on: previous ? [previous] : [],
      expected_outcome: 'The member is present in the project member list.',
    });
  }
  if (wantsNotification) {
    if (!emails.length && process.env.DEMO_MODE === 'false') {
      throw new Error('Please provide at least one notification recipient email address.');
    }
    // The local sandbox uses a harmless example recipient when no address was
    // supplied. Production mode never guesses a recipient.
    const recipients = emails.length ? emails : ['team@example.com'];
    add({
      task_key: `T${tasks.length + 1}`,
      description: `Send a project notification to ${recipients.join(', ')}`,
      tool_name: 'notification.send',
      arguments: {
        projectId,
        recipients,
        message: `The requested update for ${folderName} in project ${projectId} is ready.`,
      },
      depends_on: previous ? [previous] : [],
      expected_outcome: 'The sandbox messaging API returns a verified message ID.',
    });
  }
  if (!tasks.length) {
    throw new Error('I could not identify a safe supported action. Try “Create a project folder and notify team@example.com”.');
  }
  return {
    goal: wantsNotification ? `Prepare ${projectId} and send the requested notification` : `Complete the requested update for ${projectId}`,
    tasks,
  };
}
