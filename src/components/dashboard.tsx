'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type {
  AuditEvent,
  Receipt,
  Task,
  ToolDefinition,
  User,
  WorkflowAggregate,
  WorkflowSummary,
} from '@/lib/types';
import { Icon, Logo, type IconName } from './icons';
import { clearSupabaseTokens, getAccessToken, signInWithSupabase, supabaseAuthConfigured } from '@/lib/clientAuth';

type Section = 'overview' | 'workflows' | 'approvals' | 'activity' | 'registry';
type DetailTab = 'plan' | 'receipts' | 'audit';
type ApprovalModal = { task: Task; decision: 'APPROVED' | 'REJECTED' } | null;

const DEFAULT_REQUEST = 'Create a project folder called Q4 Reports in project Alpha and notify team@example.com';

const SECTION_LABELS: Record<Section, string> = {
  overview: 'Overview',
  workflows: 'Workflows',
  approvals: 'Approvals',
  activity: 'Activity',
  registry: 'Tool registry',
};

const NAV_ITEMS: Array<{ id: Section; label: string; icon: IconName }> = [
  { id: 'overview', label: 'Overview', icon: 'grid' },
  { id: 'workflows', label: 'Workflows', icon: 'workflow' },
  { id: 'approvals', label: 'Approvals', icon: 'approval' },
  { id: 'activity', label: 'Activity', icon: 'activity' },
  { id: 'registry', label: 'Tool registry', icon: 'shield' },
];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const accessToken = getAccessToken();
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...init?.headers,
    },
  });
  const data = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data as T;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function shortId(value: string): string {
  return value.length > 22 ? `${value.slice(0, 12)}…${value.slice(-5)}` : value;
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    COMPLETED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10',
    SUCCEEDED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10',
    APPROVED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10',
    RUNNING: 'bg-blue-50 text-blue-700 ring-blue-600/10',
    EXECUTING: 'bg-blue-50 text-blue-700 ring-blue-600/10',
    CHECKING: 'bg-blue-50 text-blue-700 ring-blue-600/10',
    READY: 'bg-indigo-50 text-indigo-700 ring-indigo-600/10',
    VALIDATING: 'bg-indigo-50 text-indigo-700 ring-indigo-600/10',
    DRAFT: 'bg-slate-100 text-slate-600 ring-slate-500/10',
    PENDING: 'bg-slate-100 text-slate-600 ring-slate-500/10',
    WAITING_FOR_APPROVAL: 'bg-amber-50 text-amber-700 ring-amber-600/10',
    NEEDS_INPUT: 'bg-amber-50 text-amber-700 ring-amber-600/10',
    BLOCKED: 'bg-amber-50 text-amber-700 ring-amber-600/10',
    FAILED: 'bg-rose-50 text-rose-700 ring-rose-600/10',
    UNKNOWN_RESULT: 'bg-rose-50 text-rose-700 ring-rose-600/10',
    REJECTED: 'bg-rose-50 text-rose-700 ring-rose-600/10',
    CANCELLED: 'bg-slate-100 text-slate-600 ring-slate-500/10',
    SKIPPED: 'bg-slate-100 text-slate-600 ring-slate-500/10',
    PARTIALLY_COMPLETED: 'bg-violet-50 text-violet-700 ring-violet-600/10',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ring-1 ring-inset ${styles[status] ?? styles.PENDING}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {status.replaceAll('_', ' ')}
    </span>
  );
}

function RiskBadge({ risk }: { risk: string }) {
  const style = risk === 'LOW' ? 'bg-emerald-50 text-emerald-700' : risk === 'MEDIUM' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700';
  return <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${style}`}>{risk}</span>;
}

function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} aria-label="Loading" />;
}

function EmptyState({ icon, title, description, action }: { icon: IconName; title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Icon name={icon} className="h-6 w-6" /></div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

function TaskStatusIcon({ task }: { task: Task }) {
  if (task.status === 'SUCCEEDED') return <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><Icon name="check" className="h-3.5 w-3.5" /></span>;
  if (task.status === 'FAILED' || task.status === 'UNKNOWN_RESULT') return <span className="flex h-7 w-7 items-center justify-center rounded-full bg-rose-100 text-rose-600"><Icon name="alert" className="h-3.5 w-3.5" /></span>;
  if (task.status === 'WAITING_FOR_APPROVAL') return <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-100 text-amber-600"><Icon name="lock" className="h-3.5 w-3.5" /></span>;
  if (task.status === 'EXECUTING' || task.status === 'CHECKING') return <Spinner className="h-5 w-5 text-indigo-500" />;
  if (task.status === 'SKIPPED' || task.status === 'CANCELLED') return <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Icon name="close" className="h-3.5 w-3.5" /></span>;
  return <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-slate-200 bg-white text-[10px] font-bold text-slate-400">{task.taskKey}</span>;
}

function ReceiptCard({ receipt }: { receipt: Receipt }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${receipt.resultStatus === 'SUCCEEDED' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
            <Icon name={receipt.resultStatus === 'SUCCEEDED' ? 'file' : 'alert'} className="h-4 w-4" />
          </div>
          <div><div className="text-sm font-semibold text-ink">{receipt.toolName}</div><div className="mt-0.5 font-mono text-[10px] text-slate-400">{shortId(receipt.id)}</div></div>
        </div>
        <StatusBadge status={receipt.resultStatus} />
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-600">{receipt.resultSummary}</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-[11px]">
        <div><dt className="text-slate-400">External reference</dt><dd className="mt-1 truncate font-mono text-slate-600">{receipt.externalReference ?? '—'}</dd></div>
        <div><dt className="text-slate-400">Input hash</dt><dd className="mt-1 truncate font-mono text-slate-600">{receipt.inputHash.slice(0, 16)}…</dd></div>
        <div><dt className="text-slate-400">Finished</dt><dd className="mt-1 text-slate-600">{formatDate(receipt.finishedAt)}</dd></div>
        <div><dt className="text-slate-400">Attempts</dt><dd className="mt-1 text-slate-600">{receipt.retryCount + 1}</dd></div>
      </dl>
      {receipt.errorCode && <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 font-mono text-[10px] text-rose-700">{receipt.errorCode}</div>}
    </div>
  );
}

function AuditTimeline({ events }: { events: AuditEvent[] }) {
  if (!events.length) return <EmptyState icon="activity" title="No audit events yet" description="Events will appear here as the workflow is planned and executed." />;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="mb-6 flex items-center justify-between"><div><h3 className="text-sm font-semibold text-ink">Append-only audit trail</h3><p className="mt-1 text-xs text-slate-500">Independent events for review and investigation.</p></div><span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500">{events.length} events</span></div>
      <div className="relative ml-2 space-y-0 border-l border-slate-200 pl-6">
        {events.map((event) => (
          <div key={event.id} className="relative pb-6 last:pb-0">
            <span className="absolute -left-[31px] top-0 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-indigo-500 ring-1 ring-indigo-100"><span className="h-1 w-1 rounded-full bg-white" /></span>
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-xs font-semibold text-ink">{event.eventType}</div><time className="text-[10px] text-slate-400">{formatDate(event.createdAt)}</time></div>
            <div className="mt-1 text-[10px] text-slate-400">{event.taskId ? `Task ${event.taskId.split('_').pop()}` : 'Workflow'} · {event.actorId}</div>
            <details className="mt-2"><summary className="cursor-pointer text-[10px] font-medium text-indigo-500">View event payload</summary><pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-[10px] leading-4 text-slate-600">{JSON.stringify(event.eventPayload, null, 2)}</pre></details>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Dashboard({ initialSection = 'overview' }: { initialSection?: Section }) {
  const [section, setSection] = useState<Section>(initialSection);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [selected, setSelected] = useState<WorkflowAggregate | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [tools, setTools] = useState<ToolDefinition[]>([]);
  const [request, setRequest] = useState(DEFAULT_REQUEST);
  const submissionKey = useRef('');
  const [projectId, setProjectId] = useState('project_123');
  const [detailTab, setDetailTab] = useState<DetailTab>('plan');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [approvalModal, setApprovalModal] = useState<ApprovalModal>(null);
  const [approvalReason, setApprovalReason] = useState('');
  const [loginName, setLoginName] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 4_000);
  };

  const loadLists = async () => {
    const [workflowData, toolData] = await Promise.all([
      api<{ workflows: WorkflowSummary[] }>('/api/workflows'),
      api<{ tools: ToolDefinition[] }>('/api/tools'),
    ]);
    setWorkflows(workflowData.workflows);
    setTools(toolData.tools);
  };

  useEffect(() => {
    const initialize = async () => {
      try {
        const me = await api<{ user: User }>('/api/auth/me');
        setUser(me.user);
        await loadLists();
      } catch (caught) {
        setUser(null);
        clearSupabaseTokens();
        if (!(caught instanceof Error && caught.message.includes('Authentication'))) setError(caught instanceof Error ? caught.message : 'Unable to load the dashboard.');
      } finally {
        setAuthLoading(false);
      }
    };
    void initialize();
  }, []);

  const openWorkflow = async (workflowId: string, nextSection: Section = 'workflows', tab: DetailTab = 'plan') => {
    setBusy(true);
    setError('');
    try {
      const [detail, events] = await Promise.all([
        api<{ workflow: WorkflowAggregate }>(`/api/workflows/${workflowId}`),
        api<{ events: AuditEvent[] }>(`/api/workflows/${workflowId}/audit`),
      ]);
      setSelected(detail.workflow);
      setAudit(events.events);
      setDetailTab(tab);
      setSection(nextSection);
      setMobileOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to open workflow.');
    } finally {
      setBusy(false);
    }
  };

  const refreshSelected = async () => {
    if (!selected) return;
    const [detail, events] = await Promise.all([
      api<{ workflow: WorkflowAggregate }>(`/api/workflows/${selected.workflow.id}`),
      api<{ events: AuditEvent[] }>(`/api/workflows/${selected.workflow.id}/audit`),
    ]);
    setSelected(detail.workflow);
    setAudit(events.events);
  };

  const goSection = (next: Section) => {
    setSection(next);
    setSelected(null);
    setDetailTab('plan');
    setError('');
    setMobileOpen(false);
  };

  const createWorkflow = async (event: FormEvent) => {
    event.preventDefault();
    if (!request.trim()) return setError('Describe the goal you want to automate.');
    setBusy(true);
    setError('');
    try {
      if (!submissionKey.current) submissionKey.current = crypto.randomUUID();
      const data = await api<{ workflow: WorkflowAggregate }>('/api/workflows', {
        method: 'POST',
        headers: { 'Idempotency-Key': submissionKey.current },
        body: JSON.stringify({ request, context: { project_id: projectId } }),
      });
      setSelected(data.workflow);
      setAudit([]);
      setDetailTab('plan');
      setSection('workflows');
      await loadLists();
      const events = await api<{ events: AuditEvent[] }>(`/api/workflows/${data.workflow.workflow.id}/audit`);
      setAudit(events.events);
      submissionKey.current = '';
      notify(data.workflow.workflow.status === 'WAITING_FOR_APPROVAL' ? 'Plan created. Review the approval gate.' : 'Workflow created and policy checks completed.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to create workflow.');
    } finally {
      setBusy(false);
    }
  };

  const revalidate = async () => {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const data = await api<{ workflow: WorkflowAggregate }>(`/api/workflows/${selected.workflow.id}/validate`, { method: 'POST', body: '{}' });
      setSelected(data.workflow);
      await refreshSelected();
      await loadLists();
      notify('Plan revalidated. Previous approvals were invalidated.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to revalidate.'); }
    finally { setBusy(false); }
  };

  const retryTask = async (taskId: string) => {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const data = await api<{ workflow: WorkflowAggregate }>(`/api/tasks/${taskId}/retry`, {
        method: 'POST', body: JSON.stringify({ workflowId: selected.workflow.id }),
      });
      setSelected(data.workflow);
      await refreshSelected();
      await loadLists();
      notify('Safe retry requested. Any sensitive action will require fresh approval.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to retry this task.'); }
    finally { setBusy(false); }
  };

  const cancel = async () => {
    if (!selected || !window.confirm('Cancel this workflow and all remaining tasks?')) return;
    setBusy(true);
    try {
      const data = await api<{ workflow: WorkflowAggregate }>(`/api/workflows/${selected.workflow.id}/cancel`, { method: 'POST', body: '{}' });
      setSelected(data.workflow);
      await refreshSelected();
      await loadLists();
      notify('Workflow cancelled. Remaining work will not execute.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to cancel.'); }
    finally { setBusy(false); }
  };

  const submitApproval = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !approvalModal) return;
    setBusy(true);
    setError('');
    try {
      const endpoint = approvalModal.decision === 'APPROVED' ? 'approve' : 'reject';
      const data = await api<{ workflow: WorkflowAggregate }>(`/api/tasks/${approvalModal.task.id}/${endpoint}`, {
        method: 'POST',
        body: JSON.stringify({ workflowId: selected.workflow.id, planVersion: selected.workflow.planVersion, reason: approvalReason }),
      });
      setSelected(data.workflow);
      setApprovalModal(null);
      setApprovalReason('');
      await refreshSelected();
      await loadLists();
      notify(approvalModal.decision === 'APPROVED' ? 'Approved. Execution continues under policy control.' : 'Rejected. The sensitive tool was not called.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to record decision.'); }
    finally { setBusy(false); }
  };

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setLoginLoading(true);
    setLoginError('');
    try {
      if (supabaseAuthConfigured()) {
        const supabaseUser = await signInWithSupabase(loginEmail, loginPassword);
        setUser(supabaseUser);
      } else {
        const data = await api<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ name: loginName, email: loginEmail }) });
        setUser(data.user);
      }
      await loadLists();
    } catch (caught) { setLoginError(caught instanceof Error ? caught.message : 'Unable to sign in.'); }
    finally { setLoginLoading(false); }
  };

  const logout = async () => {
    clearSupabaseTokens();
    await api('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => undefined);
    setUser(null);
    setSelected(null);
    setWorkflows([]);
  };

  const stats = useMemo(() => ({
    active: workflows.filter((item) => ['RUNNING', 'READY', 'VALIDATING', 'WAITING_FOR_APPROVAL'].includes(item.workflow.status)).length,
    pending: workflows.reduce((sum, item) => sum + item.pendingApprovals, 0),
    receipts: workflows.reduce((sum, item) => sum + item.receiptCount, 0),
    completed: workflows.filter((item) => item.workflow.status === 'COMPLETED').length,
  }), [workflows]);

  const waitingTasks = selected?.tasks.filter((task) => task.status === 'WAITING_FOR_APPROVAL') ?? [];
  const pendingWorkflows = workflows.filter((item) => item.pendingApprovals > 0);

  const renderOverview = () => (
    <div className="space-y-6 fade-in">
      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        <section className="overflow-hidden rounded-3xl bg-ink text-white shadow-soft">
          <div className="relative p-6 sm:p-8">
            <div className="absolute -right-16 -top-24 h-64 w-64 rounded-full bg-indigo-500/20 blur-3xl" />
            <div className="relative">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-indigo-200 ring-1 ring-white/10"><Icon name="sparkles" className="h-3.5 w-3.5" /> Controlled automation</div>
              <h1 className="max-w-xl text-3xl font-bold leading-tight tracking-tight sm:text-4xl">Turn intent into action.<br /><span className="text-indigo-300">Keep every step accountable.</span></h1>
              <p className="mt-4 max-w-lg text-sm leading-6 text-slate-300">Describe a goal in plain language. FlowGuard builds a plan, checks policy and prerequisites, and asks a human before sensitive actions.</p>
            </div>
          </div>
          <form onSubmit={createWorkflow} className="relative border-t border-white/10 bg-white/[0.06] p-6 sm:p-8">
            <label htmlFor="request-input" className="text-xs font-semibold text-white">What would you like to automate?</label>
            <textarea id="request-input" value={request} onChange={(event) => { setRequest(event.target.value); submissionKey.current = ''; }} rows={4} maxLength={4000} className="mt-3 w-full resize-none rounded-xl border border-white/10 bg-white px-4 py-3 text-sm leading-6 text-ink outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-400" placeholder="e.g. Create a project folder and notify the team…" />
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1"><label htmlFor="project-id" className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Project context</label><input id="project-id" value={projectId} onChange={(event) => setProjectId(event.target.value)} className="mt-1.5 w-full rounded-lg border border-white/10 bg-white/10 px-3 py-2.5 font-mono text-xs text-white outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-400" placeholder="project_123" /></div>
              <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/20 transition hover:bg-indigo-400 disabled:opacity-60">{busy ? <Spinner /> : <Icon name="sparkles" className="h-4 w-4" />} Generate secure plan <Icon name="arrow" className="h-4 w-4" /></button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2"><span className="py-1 text-[10px] text-slate-400">Try:</span>{[
              ['Folder + notification', DEFAULT_REQUEST],
              ['Read a project', 'Read project project_123 and show its description'],
              ['Add a member', 'Add member teammate@example.com to project project_123'],
            ].map(([label, value]) => <button key={label} type="button" onClick={() => { setRequest(value); submissionKey.current = ''; }} className="rounded-full border border-white/10 px-3 py-1 text-[10px] text-slate-300 transition hover:border-indigo-400 hover:text-white">{label}</button>)}</div>
          </form>
        </section>
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-card sm:p-7">
          <div className="flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-500">Safety by design</p><h2 className="mt-2 text-lg font-bold text-ink">AI proposes. Policy decides.</h2></div><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Icon name="shield" className="h-5 w-5" /></div></div>
          <div className="mt-6 space-y-5">{[
            ['01', 'Structured plan', 'Only approved tools can be selected.'],
            ['02', 'Policy & prerequisites', 'Permissions and dependencies are checked.'],
            ['03', 'Human approval', 'Sensitive actions pause for exact review.'],
            ['04', 'Verified receipts', 'Every execution leaves an independent record.'],
          ].map(([number, title, description]) => <div key={number} className="flex gap-3"><span className="mt-0.5 font-mono text-[10px] font-bold text-indigo-400">{number}</span><div><div className="text-xs font-semibold text-ink">{title}</div><div className="mt-1 text-[11px] leading-4 text-slate-500">{description}</div></div></div>)}</div>
          <div className="mt-6 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-3 text-[11px] font-medium text-emerald-700"><Icon name="lock" className="h-4 w-4" /> No unrestricted tool access. No Docker required.</div>
        </section>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[
        { label: 'Active workflows', value: stats.active, icon: 'workflow' as IconName, color: 'text-indigo-600 bg-indigo-50' },
        { label: 'Pending approvals', value: stats.pending, icon: 'clock' as IconName, color: 'text-amber-600 bg-amber-50' },
        { label: 'Execution receipts', value: stats.receipts, icon: 'file' as IconName, color: 'text-emerald-600 bg-emerald-50' },
        { label: 'Completed', value: stats.completed, icon: 'check' as IconName, color: 'text-violet-600 bg-violet-50' },
      ].map((stat) => <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card sm:p-5"><div className={`mb-4 flex h-9 w-9 items-center justify-center rounded-xl ${stat.color}`}><Icon name={stat.icon} className="h-4 w-4" /></div><div className="text-2xl font-bold tracking-tight text-ink">{stat.value}</div><div className="mt-1 text-[11px] text-slate-500">{stat.label}</div></div>)}</div>

      <section><div className="mb-4 flex items-center justify-between"><div><h2 className="text-base font-bold text-ink">Recent workflows</h2><p className="mt-1 text-xs text-slate-500">Your latest controlled automation runs.</p></div><button onClick={() => goSection('workflows')} className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">View all →</button></div>{workflows.length ? <WorkflowRows workflows={workflows.slice(0, 4)} onOpen={(id) => void openWorkflow(id)} /> : <EmptyState icon="workflow" title="No workflows yet" description="Submit your first request above to generate a validated execution plan." />}</section>
    </div>
  );

  const renderList = () => {
    const items = section === 'approvals' ? pendingWorkflows : workflows;
    const titles: Record<Section, [string, string]> = {
      overview: ['', ''], workflows: ['Workflows', 'Inspect plans, execution state, receipts, and audit history.'],
      approvals: ['Human approvals', 'Sensitive actions wait here until an authorized reviewer decides.'],
      activity: ['Activity', 'Select a workflow to inspect its independent audit timeline.'], registry: ['', ''],
    };
    return <div className="space-y-5 fade-in"><div className="flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-2xl font-bold tracking-tight text-ink">{titles[section][0]}</h1><p className="mt-2 text-sm text-slate-500">{titles[section][1]}</p></div><button onClick={() => goSection('overview')} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"><Icon name="plus" className="h-4 w-4" /> New workflow</button></div>{items.length ? <WorkflowRows workflows={items} onOpen={(id) => void openWorkflow(id, section, section === 'activity' ? 'audit' : 'plan')} /> : <EmptyState icon={section === 'approvals' ? 'approval' : 'workflow'} title={section === 'approvals' ? 'You’re all caught up' : 'No workflows found'} description={section === 'approvals' ? 'There are no sensitive actions waiting for review.' : 'Create a workflow to see it here.'} action={section !== 'approvals' ? <button onClick={() => goSection('overview')} className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white">Create a workflow</button> : undefined} />}</div>;
  };

  const renderReceipts = () => <div className="fade-in">{selected && selected.receipts.length ? <div className="grid gap-4 md:grid-cols-2">{selected.receipts.map((receipt) => <ReceiptCard key={receipt.id} receipt={receipt} />)}</div> : <EmptyState icon="file" title="No execution receipts" description="Receipts are created by the execution controller after a tool responds—not by the planner." />}</div>;

  const renderPlan = () => {
    if (!selected) return null;
    const approval = waitingTasks[0] ? selected.approvals.find((item) => item.taskId === waitingTasks[0].id && item.decision === 'PENDING') : undefined;
    return <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px] fade-in">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6"><div><h2 className="text-sm font-semibold text-ink">Execution plan</h2><p className="mt-1 text-[11px] text-slate-400">Server-validated tasks and dependencies</p></div><span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-[10px] text-slate-500">Plan v{selected.workflow.planVersion}</span></div><div className="p-5 sm:p-6"><div className="space-y-0">{selected.tasks.map((task, index) => <div key={task.id} className="relative flex gap-4 pb-6 last:pb-0">{index < selected.tasks.length - 1 && <span className="absolute left-[13px] top-8 h-[calc(100%-16px)] w-px bg-slate-200" />}<TaskStatusIcon task={task} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-[10px] font-bold text-slate-400">{task.taskKey}</span><RiskBadge risk={task.riskLevel} /><StatusBadge status={task.status} /></div><h3 className="mt-2 text-sm font-semibold leading-5 text-ink">{task.description}</h3><div className="mt-2 flex flex-wrap items-center gap-2"><code className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-600">{task.toolName}</code>{task.dependencies.length > 0 && <span className="text-[10px] text-slate-400">after {task.dependencies.join(', ')}</span>}{task.attemptCount > 0 && <span className="text-[10px] text-slate-400">· {task.attemptCount} attempt{task.attemptCount === 1 ? '' : 's'}</span>}</div><details className="mt-3"><summary className="cursor-pointer text-[10px] font-medium text-indigo-500">View exact inputs</summary><pre className="mt-2 overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-[10px] leading-4 text-slate-600">{JSON.stringify(task.arguments, null, 2)}</pre></details>{task.status === 'WAITING_FOR_APPROVAL' && <button onClick={() => setApprovalModal({ task, decision: 'APPROVED' })} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-[11px] font-semibold text-white hover:bg-amber-600"><Icon name="lock" className="h-3.5 w-3.5" /> Review approval</button>}{task.status === 'FAILED' && <button onClick={() => void retryTask(task.id)} className="mt-3 ml-2 inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50"><Icon name="refresh" className="h-3.5 w-3.5" /> Retry safe task</button>}</div></div>)}</div></div></section>
      <div className="space-y-5">{waitingTasks.length > 0 ? <section className="overflow-hidden rounded-2xl border border-amber-200 bg-amber-50/60 shadow-card"><div className="border-b border-amber-200/70 px-5 py-4"><div className="flex items-center gap-2 text-amber-800"><Icon name="lock" className="h-4 w-4" /><h2 className="text-sm font-bold">Approval required</h2></div><p className="mt-1 text-[11px] leading-4 text-amber-700">Review the exact action before anything external happens.</p></div><div className="p-5"><div className="text-[10px] font-bold uppercase tracking-wider text-amber-600">{waitingTasks[0].toolName}</div><p className="mt-2 text-xs font-semibold leading-5 text-ink">{waitingTasks[0].description}</p><pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-white/80 p-3 font-mono text-[10px] leading-4 text-slate-600">{JSON.stringify(waitingTasks[0].arguments, null, 2)}</pre>{approval && <div className="mt-3 flex items-center gap-1.5 text-[10px] text-amber-700"><Icon name="clock" className="h-3.5 w-3.5" /> Expires {formatDate(approval.expiresAt)}</div>}<div className="mt-4 grid grid-cols-2 gap-2"><button onClick={() => setApprovalModal({ task: waitingTasks[0], decision: 'APPROVED' })} className="rounded-lg bg-emerald-600 px-3 py-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700">Approve</button><button onClick={() => setApprovalModal({ task: waitingTasks[0], decision: 'REJECTED' })} className="rounded-lg border border-rose-200 bg-white px-3 py-2.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50">Reject</button></div></div></section> : <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card"><div className="flex items-center gap-2"><Icon name={selected.workflow.status === 'COMPLETED' ? 'check' : 'shield'} className={`h-4 w-4 ${selected.workflow.status === 'COMPLETED' ? 'text-emerald-500' : 'text-indigo-500'}`} /><h2 className="text-sm font-semibold text-ink">{selected.workflow.status === 'COMPLETED' ? 'Workflow complete' : 'Policy is in control'}</h2></div><p className="mt-2 text-[11px] leading-5 text-slate-500">{selected.workflow.status === 'COMPLETED' ? 'All tasks have verified receipts. The audit trail is ready for review.' : 'The planner cannot execute tools or grant itself permissions. Execution remains server-controlled.'}</p></section>}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card"><h2 className="text-sm font-semibold text-ink">Workflow health</h2><dl className="mt-4 space-y-3 text-[11px]">{[['Tasks', `${selected.tasks.filter((task) => task.status === 'SUCCEEDED').length}/${selected.tasks.length} succeeded`], ['Receipts', String(selected.receipts.length)], ['Approvals', String(selected.approvals.filter((item) => item.decision === 'PENDING').length)], ['Planner', selected.workflow.planSource === 'openrouter' ? 'OpenRouter' : 'Deterministic demo']].map(([label, value]) => <div key={label} className="flex items-center justify-between border-b border-slate-100 pb-3 last:border-0 last:pb-0"><dt className="text-slate-400">{label}</dt><dd className="font-semibold text-slate-600">{value}</dd></div>)}</dl><div className="mt-4 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-[10px] font-medium text-emerald-700"><Icon name="shield" className="h-3.5 w-3.5" /> Tenant & permission checks active</div></section>
      </div>
    </div>;
  };

  const renderDetail = () => {
    if (!selected) return null;
    const { workflow } = selected;
    return <div className="space-y-5 fade-in"><button onClick={() => { setSelected(null); setSection('workflows'); }} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-indigo-600">← Back to workflows</button><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><div><div className="flex flex-wrap items-center gap-3"><StatusBadge status={workflow.status} /><span className="font-mono text-[10px] text-slate-400">{shortId(workflow.id)}</span></div><h1 className="mt-3 max-w-3xl text-2xl font-bold tracking-tight text-ink">{workflow.goal}</h1><p className="mt-2 max-w-3xl text-xs leading-5 text-slate-500">“{workflow.originalRequest}”</p></div><div className="flex shrink-0 gap-2">{!['COMPLETED', 'CANCELLED', 'REJECTED'].includes(workflow.status) && <><button onClick={() => void revalidate()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 hover:border-indigo-300 hover:text-indigo-600 disabled:opacity-50"><Icon name="refresh" className="h-3.5 w-3.5" /> Revalidate</button><button onClick={() => void cancel()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"><Icon name="trash" className="h-3.5 w-3.5" /> Cancel</button></>}</div></div><div className="flex flex-wrap items-center gap-4 text-[10px] text-slate-400"><span>Plan v{workflow.planVersion}</span><span>·</span><span>{workflow.planSource === 'openrouter' ? 'OpenRouter planner' : 'Deterministic planner'}</span><span>·</span><span>Created {formatDate(workflow.createdAt)}</span></div>{workflow.status === 'NEEDS_INPUT' && <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-800"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" /><div><div className="text-xs font-semibold">More information is needed</div><p className="mt-1 text-[11px] leading-5">{workflow.goal}</p></div></div>}<div className="flex gap-1 border-b border-slate-200">{([{ id: 'plan', label: 'Plan', icon: 'workflow' as IconName }, { id: 'receipts', label: `Receipts (${selected.receipts.length})`, icon: 'file' as IconName }, { id: 'audit', label: `Audit (${audit.length})`, icon: 'activity' as IconName }]).map((tab) => <button key={tab.id} onClick={() => setDetailTab(tab.id as DetailTab)} className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${detailTab === tab.id ? 'border-indigo-500 text-indigo-600' : 'border-transparent text-slate-400 hover:text-slate-600'}`}><Icon name={tab.icon} className="h-4 w-4" />{tab.label}</button>)}</div>{detailTab === 'plan' ? renderPlan() : detailTab === 'receipts' ? renderReceipts() : <AuditTimeline events={audit} />}</div>;
  };

  const renderRegistry = () => <div className="space-y-5 fade-in"><div><h1 className="text-2xl font-bold tracking-tight text-ink">Approved tool registry</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">The model can propose a tool name, but only these server-owned definitions can execute. Risk and approval rules cannot be changed by the model.</p></div><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{tools.map((tool) => <article key={tool.name} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card"><div className="flex items-start justify-between gap-3"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Icon name={tool.enabled ? 'zap' : 'lock'} className="h-4 w-4" /></div><div className="flex gap-2"><RiskBadge risk={tool.defaultRisk} /><span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${tool.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{tool.enabled ? 'ENABLED' : 'DISABLED'}</span></div></div><h2 className="mt-4 font-mono text-sm font-bold text-ink">{tool.name}</h2><p className="mt-2 min-h-10 text-[11px] leading-5 text-slate-500">{tool.description}</p><dl className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-[10px]"><div className="flex justify-between gap-3"><dt className="text-slate-400">Version</dt><dd className="font-mono text-slate-600">v{tool.version}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-400">Permission</dt><dd className="text-right font-mono text-slate-600">{tool.permissionScope}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-400">Approval</dt><dd className="font-semibold text-slate-600">{tool.requiresApproval ? 'Required' : 'Policy controlled'}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-400">Idempotent</dt><dd className="font-semibold text-slate-600">{tool.idempotencySupported ? 'Yes' : 'No — reconcile first'}</dd></div></dl></article>)}</div><div className="flex items-start gap-3 rounded-2xl border border-indigo-100 bg-indigo-50 p-5 text-indigo-800"><Icon name="shield" className="mt-0.5 h-5 w-5 shrink-0" /><div><h3 className="text-xs font-bold">Defense in depth</h3><p className="mt-1 text-[11px] leading-5">Registry definitions, JSON-schema validation, role scopes, tenant checks, parameter-bound approvals, idempotency keys, and independent receipts are enforced in backend code.</p></div></div></div>;

  if (authLoading) return <div className="flex min-h-screen items-center justify-center bg-[#f6f7fb]"><div className="flex flex-col items-center gap-4"><Logo /><Spinner className="h-5 w-5 text-indigo-500" /><p className="text-xs text-slate-400">Loading your secure workspace…</p></div></div>;

  if (!user) return <div className="flex min-h-screen items-center justify-center bg-[#f6f7fb] p-5"><div className="w-full max-w-md"><div className="mb-8 flex justify-center"><div className="rounded-2xl bg-ink p-4"><Logo /></div></div><form onSubmit={login} className="rounded-3xl border border-slate-200 bg-white p-7 shadow-soft"><h1 className="text-xl font-bold text-ink">Welcome to FlowGuard</h1><p className="mt-2 text-xs leading-5 text-slate-500">{supabaseAuthConfigured() ? 'Sign in with your Supabase account to open your controlled automation workspace.' : 'Sign in to your controlled automation workspace. Demo mode uses a local sandbox identity.'}</p>{!supabaseAuthConfigured() && <label className="mt-6 block text-xs font-semibold text-slate-600">Name<input value={loginName} onChange={(event) => setLoginName(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal outline-none focus:ring-2 focus:ring-indigo-500" placeholder="Your name" /></label>}<label className="mt-4 block text-xs font-semibold text-slate-600">Email<input required type="email" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal outline-none focus:ring-2 focus:ring-indigo-500" placeholder="you@example.com" /></label>{supabaseAuthConfigured() && <label className="mt-4 block text-xs font-semibold text-slate-600">Password<input required type="password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal outline-none focus:ring-2 focus:ring-indigo-500" placeholder="Your Supabase password" /></label>}{loginError && <p className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{loginError}</p>}<button disabled={loginLoading} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">{loginLoading ? <Spinner /> : <Icon name="arrow" className="h-4 w-4" />} Continue to workspace</button><p className="mt-4 text-center text-[10px] leading-4 text-slate-400">{supabaseAuthConfigured() ? 'Your Supabase session is verified by the FlowGuard API.' : 'For production, disable DEMO_MODE and configure Supabase Auth/OIDC.'}</p></form></div></div>;

  return <div className="min-h-screen bg-[#f6f7fb]">
    {mobileOpen && <button aria-label="Close navigation" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" />}
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-ink px-4 py-6 transition-transform lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}><div className="px-2"><Logo /></div><nav className="mt-10 space-y-1"><a href="/" className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-xs font-medium text-slate-400 transition hover:bg-white/5 hover:text-slate-200"><Icon name="news" className="h-4 w-4" />Daily Tech News<span className="ml-auto rounded-md bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">NEW</span></a>{NAV_ITEMS.map((item) => <button key={item.id} onClick={() => goSection(item.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-xs font-medium transition ${section === item.id ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'}`}><Icon name={item.icon} className={`h-4 w-4 ${section === item.id ? 'text-indigo-300' : ''}`} />{item.label}{item.id === 'approvals' && stats.pending > 0 && <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-amber-950">{stats.pending}</span>}</button>)}</nav><div className="mt-auto"><div className="mb-4 rounded-xl border border-white/10 bg-white/5 p-3"><div className="flex items-center gap-2 text-[10px] font-semibold text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400" /> Sandbox connected</div><p className="mt-1.5 text-[10px] leading-4 text-slate-500">Mock APIs are safe for demos.<br />No real account changes.</p></div><div className="flex items-center gap-3 border-t border-white/10 px-2 pt-4"><div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-500 text-xs font-bold text-white">{user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</div><div className="min-w-0 flex-1"><div className="truncate text-xs font-semibold text-white">{user.name}</div><div className="mt-0.5 text-[10px] text-slate-500">{user.role} · {user.tenantId}</div></div><button title="Sign out" onClick={() => void logout()} className="text-slate-500 hover:text-white"><Icon name="logout" className="h-4 w-4" /></button></div></div></aside>
    <div className="lg:pl-64"><header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/90 px-5 backdrop-blur-md sm:px-8"><div className="flex items-center gap-3"><button onClick={() => setMobileOpen(true)} className="text-slate-500 lg:hidden"><Icon name="menu" className="h-5 w-5" /></button><div><div className="text-sm font-semibold text-ink">{selected && section !== 'overview' && section !== 'registry' ? 'Workflow detail' : SECTION_LABELS[section]}</div><div className="mt-0.5 hidden text-[10px] text-slate-400 sm:block">AI-Assisted Workflow Automation</div></div></div><div className="flex items-center gap-3"><span className="hidden items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-medium text-slate-500 sm:inline-flex"><Icon name="database" className="h-3.5 w-3.5" /> Vercel ready</span><button onClick={() => goSection('overview')} className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-[11px] font-semibold text-white hover:bg-indigo-700"><Icon name="plus" className="h-3.5 w-3.5" /> New workflow</button></div></header><main className="mx-auto max-w-[1500px] p-5 sm:p-8">{error && <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700"><span>{error}</span><button onClick={() => setError('')}><Icon name="close" className="h-4 w-4" /></button></div>}{section === 'registry' ? renderRegistry() : selected ? renderDetail() : section === 'overview' ? renderOverview() : renderList()}{busy && <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-4 py-2 text-[11px] text-white shadow-xl"><Spinner className="h-3.5 w-3.5" /> Working securely…</div>}</main></div>
    {approvalModal && selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"><form onSubmit={submitApproval} className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-3xl bg-white shadow-2xl fade-in"><div className="flex items-start justify-between border-b border-slate-100 p-6"><div className="flex items-center gap-3"><div className={`flex h-10 w-10 items-center justify-center rounded-xl ${approvalModal.decision === 'APPROVED' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}><Icon name={approvalModal.decision === 'APPROVED' ? 'approval' : 'alert'} className="h-5 w-5" /></div><div><h2 className="text-base font-bold text-ink">{approvalModal.decision === 'APPROVED' ? 'Approve this action?' : 'Reject this action?'}</h2><p className="mt-1 text-[11px] text-slate-400">Plan v{selected.workflow.planVersion} · {approvalModal.task.taskKey}</p></div></div><button type="button" onClick={() => setApprovalModal(null)} className="text-slate-400 hover:text-slate-600"><Icon name="close" className="h-5 w-5" /></button></div><div className="p-6"><div className="rounded-xl bg-slate-50 p-4"><div className="flex items-center justify-between gap-3"><code className="font-mono text-xs font-bold text-indigo-600">{approvalModal.task.toolName}</code><RiskBadge risk={approvalModal.task.riskLevel} /></div><p className="mt-3 text-sm font-semibold leading-5 text-ink">{approvalModal.task.description}</p><pre className="mt-3 max-h-48 overflow-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-[10px] leading-4 text-slate-600">{JSON.stringify(approvalModal.task.arguments, null, 2)}</pre></div><div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-800"><strong>Exact-parameter approval:</strong> this decision is bound to plan v{selected.workflow.planVersion} and input hash <code className="font-mono text-[10px]">{approvalModal.task.arguments ? 'SHA-256' : '—'}</code>. Changed inputs require a new approval.</div><label className="mt-5 block text-xs font-semibold text-slate-600">Reviewer note<textarea value={approvalReason} onChange={(event) => setApprovalReason(event.target.value)} rows={3} className="mt-2 w-full resize-none rounded-xl border border-slate-200 px-3 py-3 text-xs font-normal outline-none focus:ring-2 focus:ring-indigo-500" placeholder={approvalModal.decision === 'APPROVED' ? 'Confirm the target and expected effect…' : 'Explain why this action is not approved…'} /></label></div><div className="flex justify-end gap-3 border-t border-slate-100 px-6 py-4"><button type="button" onClick={() => setApprovalModal(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Back</button><button disabled={busy} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-60 ${approvalModal.decision === 'APPROVED' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'}`}>{busy ? <Spinner /> : <Icon name={approvalModal.decision === 'APPROVED' ? 'check' : 'close'} className="h-4 w-4" />}{approvalModal.decision === 'APPROVED' ? 'Approve & execute' : 'Reject & stop'}</button></div></form></div>}
    {toast && <div className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-3 rounded-xl bg-ink px-4 py-3 text-xs text-white shadow-2xl fade-in"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-400 text-emerald-950"><Icon name="check" className="h-3 w-3" /></span>{toast}</div>}
  </div>;
}

function WorkflowRows({ workflows, onOpen }: { workflows: WorkflowSummary[]; onOpen: (id: string) => void }) {
  return <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card"><div className="hidden grid-cols-[1.5fr_1fr_0.7fr_0.7fr_24px] gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 md:grid"><span>Workflow</span><span>Status</span><span>Progress</span><span>Receipts</span><span /></div><div className="divide-y divide-slate-100">{workflows.map((item) => <button key={item.workflow.id} onClick={() => onOpen(item.workflow.id)} className="grid w-full grid-cols-1 gap-3 px-5 py-4 text-left transition hover:bg-indigo-50/40 md:grid-cols-[1.5fr_1fr_0.7fr_0.7fr_24px] md:items-center md:gap-4"><div className="min-w-0"><div className="truncate text-sm font-semibold text-ink">{item.workflow.goal}</div><div className="mt-1 truncate text-[11px] text-slate-400">{item.workflow.originalRequest}</div><div className="mt-2 font-mono text-[9px] text-slate-300">{shortId(item.workflow.id)} · {formatDate(item.workflow.updatedAt)}</div></div><div><StatusBadge status={item.workflow.status} /></div><div><div className="text-[11px] font-semibold text-slate-600">{item.completedTasks}/{item.taskCount} tasks</div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${item.taskCount ? (item.completedTasks / item.taskCount) * 100 : 0}%` }} /></div></div><div className="text-[11px] text-slate-500">{item.receiptCount} <span className="text-slate-400">receipts</span>{item.pendingApprovals > 0 && <div className="mt-1 text-[10px] font-semibold text-amber-600">{item.pendingApprovals} approval</div>}</div><Icon name="chevron" className="hidden h-4 w-4 text-slate-300 md:block" /></button>)}</div></div>;
}
