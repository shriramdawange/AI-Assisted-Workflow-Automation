import { Pool, type PoolClient } from 'pg';
import type { WorkflowStore } from './store';
import { summarize } from './storeUtils';
import type { Approval, AuditEvent, Receipt, Task, Workflow, WorkflowAggregate, WorkflowSummary } from './types';
import { asRecord, asString } from './utils';

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workflows (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  created_by text NOT NULL,
  original_request text NOT NULL,
  goal text NOT NULL,
  status text NOT NULL,
  plan_version integer NOT NULL DEFAULT 1,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  plan_source text NOT NULL DEFAULT 'deterministic',
  idempotency_key text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE TABLE IF NOT EXISTS workflow_tasks (
  id text PRIMARY KEY,
  workflow_id text NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  task_key text NOT NULL,
  description text NOT NULL,
  tool_name text NOT NULL,
  arguments_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  dependencies_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  expected_outcome text NOT NULL,
  failure_behavior text NOT NULL,
  risk_level text NOT NULL,
  approval_required boolean NOT NULL DEFAULT false,
  status text NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE(workflow_id, task_key)
);
CREATE TABLE IF NOT EXISTS approvals (
  id text PRIMARY KEY,
  workflow_id text NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  task_id text NOT NULL REFERENCES workflow_tasks(id) ON DELETE CASCADE,
  plan_version integer NOT NULL,
  requested_by text NOT NULL,
  decided_by text,
  decision text NOT NULL,
  approved_parameters_hash text,
  reason text,
  expires_at timestamptz NOT NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS execution_receipts (
  id text PRIMARY KEY,
  workflow_id text NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  task_id text NOT NULL REFERENCES workflow_tasks(id) ON DELETE CASCADE,
  actor_id text NOT NULL,
  tool_name text NOT NULL,
  tool_version text NOT NULL,
  execution_key text NOT NULL UNIQUE,
  input_hash text NOT NULL,
  external_reference text,
  result_status text NOT NULL,
  result_summary text NOT NULL,
  error_code text,
  retry_count integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_events (
  id text PRIMARY KEY,
  workflow_id text NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  task_id text,
  actor_id text NOT NULL,
  event_type text NOT NULL,
  event_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS workflows_tenant_idx ON workflows(tenant_id, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS workflows_idempotency_idx ON workflows(tenant_id, created_by, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS tasks_workflow_idx ON workflow_tasks(workflow_id, task_key);
CREATE INDEX IF NOT EXISTS approvals_workflow_idx ON approvals(workflow_id, decision);
CREATE INDEX IF NOT EXISTS receipts_workflow_idx ON execution_receipts(workflow_id, created_at);
CREATE INDEX IF NOT EXISTS audit_workflow_idx ON audit_events(workflow_id, created_at);
CREATE TABLE IF NOT EXISTS tool_registry (
  id text PRIMARY KEY,
  name text NOT NULL,
  version text NOT NULL,
  description text NOT NULL,
  input_schema jsonb NOT NULL,
  risk_default text NOT NULL,
  requires_approval boolean NOT NULL,
  permission_scope text NOT NULL,
  idempotency_supported boolean NOT NULL,
  enabled boolean NOT NULL,
  definition jsonb NOT NULL,
  UNIQUE(name, version)
);
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit events are append-only';
END;
$$;
DROP TRIGGER IF EXISTS audit_events_immutable ON audit_events;
CREATE TRIGGER audit_events_immutable BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
`;

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : asString(value, new Date().toISOString());
}

function workflowFromRow(row: Record<string, unknown>): Workflow {
  return {
    id: asString(row.id), tenantId: asString(row.tenant_id), createdBy: asString(row.created_by),
    originalRequest: asString(row.original_request), goal: asString(row.goal), status: asString(row.status) as Workflow['status'],
    planVersion: Number(row.plan_version), context: asRecord(row.context), planSource: asString(row.plan_source) as Workflow['planSource'],
    idempotencyKey: row.idempotency_key ? asString(row.idempotency_key) : undefined,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  };
}

function taskFromRow(row: Record<string, unknown>): Task {
  return {
    id: asString(row.id), workflowId: asString(row.workflow_id), taskKey: asString(row.task_key), description: asString(row.description),
    toolName: asString(row.tool_name), arguments: asRecord(row.arguments_json),
    dependencies: Array.isArray(row.dependencies_json) ? row.dependencies_json as string[] : [],
    expectedOutcome: asString(row.expected_outcome), failureBehavior: asString(row.failure_behavior),
    riskLevel: asString(row.risk_level) as Task['riskLevel'], approvalRequired: Boolean(row.approval_required), status: asString(row.status) as Task['status'],
    attemptCount: Number(row.attempt_count), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  };
}

function approvalFromRow(row: Record<string, unknown>): Approval {
  return {
    id: asString(row.id), workflowId: asString(row.workflow_id), taskId: asString(row.task_id), planVersion: Number(row.plan_version),
    requestedBy: asString(row.requested_by), decidedBy: row.decided_by ? asString(row.decided_by) : undefined, decision: asString(row.decision) as Approval['decision'],
    approvedParametersHash: row.approved_parameters_hash ? asString(row.approved_parameters_hash) : undefined,
    reason: row.reason ? asString(row.reason) : undefined, expiresAt: iso(row.expires_at),
    decidedAt: row.decided_at ? iso(row.decided_at) : undefined, createdAt: iso(row.created_at),
  };
}

function receiptFromRow(row: Record<string, unknown>): Receipt {
  return {
    id: asString(row.id), workflowId: asString(row.workflow_id), taskId: asString(row.task_id), actorId: asString(row.actor_id),
    toolName: asString(row.tool_name), toolVersion: asString(row.tool_version), executionKey: asString(row.execution_key), inputHash: asString(row.input_hash),
    externalReference: row.external_reference ? asString(row.external_reference) : undefined, resultStatus: asString(row.result_status) as Receipt['resultStatus'],
    resultSummary: asString(row.result_summary), errorCode: row.error_code ? asString(row.error_code) : undefined, retryCount: Number(row.retry_count),
    startedAt: iso(row.started_at), finishedAt: iso(row.finished_at), createdAt: iso(row.created_at),
  };
}

function auditFromRow(row: Record<string, unknown>): AuditEvent {
  return {
    id: asString(row.id), workflowId: asString(row.workflow_id), taskId: row.task_id ? asString(row.task_id) : undefined,
    actorId: asString(row.actor_id), eventType: asString(row.event_type), eventPayload: asRecord(row.event_payload),
    correlationId: asString(row.correlation_id), createdAt: iso(row.created_at),
  };
}

export class PostgresStore implements WorkflowStore {
  private readonly pool: Pool;
  private schemaPromise?: Promise<void>;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 5,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    });
  }

  private async ready(): Promise<void> {
    if (!this.schemaPromise) this.schemaPromise = this.pool.query(SCHEMA_SQL).then(() => undefined);
    return this.schemaPromise;
  }

  private async transaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    await this.ready();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async listAggregates(tenantId: string): Promise<WorkflowAggregate[]> {
    await this.ready();
    const rows = await this.pool.query('SELECT id FROM workflows WHERE tenant_id = $1 ORDER BY updated_at DESC', [tenantId]);
    const aggregates: WorkflowAggregate[] = [];
    for (const row of rows.rows) {
      const aggregate = await this.getAggregate(tenantId, asString(row.id));
      if (aggregate) aggregates.push(aggregate);
    }
    return aggregates;
  }

  async getAggregate(tenantId: string, workflowId: string): Promise<WorkflowAggregate | null> {
    await this.ready();
    const workflowResult = await this.pool.query('SELECT * FROM workflows WHERE id = $1 AND tenant_id = $2', [workflowId, tenantId]);
    if (!workflowResult.rows[0]) return null;
    const [tasks, approvals, receipts] = await Promise.all([
      this.pool.query('SELECT * FROM workflow_tasks WHERE workflow_id = $1 AND tenant_id = $2 ORDER BY created_at, task_key', [workflowId, tenantId]),
      this.pool.query('SELECT * FROM approvals WHERE workflow_id = $1 AND tenant_id = $2 ORDER BY created_at', [workflowId, tenantId]),
      this.pool.query('SELECT * FROM execution_receipts WHERE workflow_id = $1 AND tenant_id = $2 ORDER BY created_at', [workflowId, tenantId]),
    ]);
    return {
      workflow: workflowFromRow(workflowResult.rows[0]),
      tasks: tasks.rows.map(taskFromRow),
      approvals: approvals.rows.map(approvalFromRow),
      receipts: receipts.rows.map(receiptFromRow),
    };
  }

  async saveAggregate(aggregate: WorkflowAggregate): Promise<void> {
    const { workflow, tasks, approvals, receipts } = aggregate;
    await this.transaction(async (client) => {
      const existing = await client.query('SELECT tenant_id FROM workflows WHERE id = $1', [workflow.id]);
      if (existing.rows[0] && existing.rows[0].tenant_id !== workflow.tenantId) throw new Error('Workflow tenant mismatch.');
      await client.query(
        `INSERT INTO workflows (id, tenant_id, created_by, original_request, goal, status, plan_version, context, plan_source, idempotency_key, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12)
         ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status, plan_version=EXCLUDED.plan_version, goal=EXCLUDED.goal,
         context=EXCLUDED.context, plan_source=EXCLUDED.plan_source, updated_at=EXCLUDED.updated_at`,
        [workflow.id, workflow.tenantId, workflow.createdBy, workflow.originalRequest, workflow.goal, workflow.status, workflow.planVersion,
          JSON.stringify(workflow.context), workflow.planSource, workflow.idempotencyKey ?? null, workflow.createdAt, workflow.updatedAt],
      );
      for (const task of tasks) {
        await client.query(
          `INSERT INTO workflow_tasks (id, workflow_id, tenant_id, task_key, description, tool_name, arguments_json, dependencies_json, expected_outcome, failure_behavior, risk_level, approval_required, status, attempt_count, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (id) DO UPDATE SET description=EXCLUDED.description, tool_name=EXCLUDED.tool_name, arguments_json=EXCLUDED.arguments_json,
           dependencies_json=EXCLUDED.dependencies_json, expected_outcome=EXCLUDED.expected_outcome, failure_behavior=EXCLUDED.failure_behavior,
           risk_level=EXCLUDED.risk_level, approval_required=EXCLUDED.approval_required, status=EXCLUDED.status, attempt_count=EXCLUDED.attempt_count, updated_at=EXCLUDED.updated_at`,
          [task.id, task.workflowId, workflow.tenantId, task.taskKey, task.description, task.toolName, JSON.stringify(task.arguments), JSON.stringify(task.dependencies),
            task.expectedOutcome, task.failureBehavior, task.riskLevel, task.approvalRequired, task.status, task.attemptCount, task.createdAt, task.updatedAt],
        );
      }
      for (const approval of approvals) {
        await client.query(
          `INSERT INTO approvals (id, workflow_id, tenant_id, task_id, plan_version, requested_by, decided_by, decision, approved_parameters_hash, reason, expires_at, decided_at, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           ON CONFLICT (id) DO UPDATE SET decided_by=EXCLUDED.decided_by, decision=EXCLUDED.decision, approved_parameters_hash=EXCLUDED.approved_parameters_hash,
           reason=EXCLUDED.reason, expires_at=EXCLUDED.expires_at, decided_at=EXCLUDED.decided_at`,
          [approval.id, approval.workflowId, workflow.tenantId, approval.taskId, approval.planVersion, approval.requestedBy, approval.decidedBy ?? null,
            approval.decision, approval.approvedParametersHash ?? null, approval.reason ?? null, approval.expiresAt, approval.decidedAt ?? null, approval.createdAt],
        );
      }
      for (const receipt of receipts) {
        await client.query(
          `INSERT INTO execution_receipts (id, workflow_id, tenant_id, task_id, actor_id, tool_name, tool_version, execution_key, input_hash, external_reference, result_status, result_summary, error_code, retry_count, started_at, finished_at, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           ON CONFLICT (id) DO NOTHING`,
          [receipt.id, receipt.workflowId, workflow.tenantId, receipt.taskId, receipt.actorId, receipt.toolName, receipt.toolVersion, receipt.executionKey,
            receipt.inputHash, receipt.externalReference ?? null, receipt.resultStatus, receipt.resultSummary, receipt.errorCode ?? null, receipt.retryCount,
            receipt.startedAt, receipt.finishedAt, receipt.createdAt],
        );
      }
    });
  }

  async listAudit(tenantId: string, workflowId: string): Promise<AuditEvent[]> {
    await this.ready();
    const result = await this.pool.query(
      `SELECT a.* FROM audit_events a JOIN workflows w ON w.id=a.workflow_id
       WHERE a.workflow_id=$1 AND a.tenant_id=$2 AND w.tenant_id=$2 ORDER BY a.created_at`, [workflowId, tenantId],
    );
    return result.rows.map(auditFromRow);
  }

  async appendAudit(event: AuditEvent, tenantId: string): Promise<void> {
    await this.ready();
    const result = await this.pool.query(
      `INSERT INTO audit_events (id, workflow_id, tenant_id, task_id, actor_id, event_type, event_payload, correlation_id, created_at)
       SELECT $1, w.id, w.tenant_id, $2, $3, $4, $5::jsonb, $6, $7 FROM workflows w WHERE w.id=$8 AND w.tenant_id=$9`,
      [event.id, event.taskId ?? null, event.actorId, event.eventType, JSON.stringify(event.eventPayload), event.correlationId, event.createdAt, event.workflowId, tenantId],
    );
    if (result.rowCount !== 1) throw new Error('Audit workflow tenant mismatch.');
  }

  async summaries(tenantId: string): Promise<WorkflowSummary[]> {
    return (await this.listAggregates(tenantId)).map(summarize);
  }
}
