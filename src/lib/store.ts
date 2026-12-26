import type { AuditEvent, WorkflowAggregate, WorkflowSummary } from './types';
import { JsonStore } from './jsonStore';
import { PostgresStore } from './postgresStore';

export { summarize } from './storeUtils';

export interface WorkflowStore {
  listAggregates(tenantId: string): Promise<WorkflowAggregate[]>;
  getAggregate(tenantId: string, workflowId: string): Promise<WorkflowAggregate | null>;
  saveAggregate(aggregate: WorkflowAggregate): Promise<void>;
  listAudit(tenantId: string, workflowId: string): Promise<AuditEvent[]>;
  appendAudit(event: AuditEvent, tenantId: string): Promise<void>;
  summaries(tenantId: string): Promise<WorkflowSummary[]>;
}

const globalStore = globalThis as typeof globalThis & { __flowguardStore?: WorkflowStore };

export function getStore(): WorkflowStore {
  if (!globalStore.__flowguardStore) {
    globalStore.__flowguardStore = process.env.DATABASE_URL
      ? new PostgresStore(process.env.DATABASE_URL)
      : new JsonStore();
  }
  return globalStore.__flowguardStore;
}

/** Test-only seam; application routes always use getStore(). */
export function setStoreForTests(store?: WorkflowStore): void {
  globalStore.__flowguardStore = store;
}
