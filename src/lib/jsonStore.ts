import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { WorkflowStore } from './store';
import { summarize } from './storeUtils';
import type { AuditEvent, WorkflowAggregate, WorkflowSummary } from './types';

interface JsonData {
  aggregates: Record<string, WorkflowAggregate>;
  audit: AuditEvent[];
}

const emptyData = (): JsonData => ({ aggregates: {}, audit: [] });

/** Durable local/demo persistence. Set DATA_FILE to a writable path. */
export class JsonStore implements WorkflowStore {
  private data: JsonData | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly filePath: string;

  constructor(filePath?: string) {
    this.filePath = path.resolve(
      filePath ?? process.env.DATA_FILE ?? (process.env.VERCEL ? '/tmp/flowguard.json' : '.data/flowguard.json'),
    );
  }

  private async load(): Promise<JsonData> {
    if (this.data) return this.data;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<JsonData>;
      this.data = { aggregates: parsed.aggregates ?? {}, audit: parsed.audit ?? [] };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      this.data = emptyData();
    }
    return this.data;
  }

  private async persist(data: JsonData): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(temporary, this.filePath);
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async listAggregates(tenantId: string): Promise<WorkflowAggregate[]> {
    const data = await this.load();
    return Object.values(data.aggregates)
      .filter((aggregate) => aggregate.workflow.tenantId === tenantId)
      .sort((a, b) => b.workflow.updatedAt.localeCompare(a.workflow.updatedAt))
      .map((aggregate) => structuredClone(aggregate));
  }

  async getAggregate(tenantId: string, workflowId: string): Promise<WorkflowAggregate | null> {
    const data = await this.load();
    const aggregate = data.aggregates[`${tenantId}:${workflowId}`];
    return aggregate ? structuredClone(aggregate) : null;
  }

  async saveAggregate(aggregate: WorkflowAggregate): Promise<void> {
    return this.enqueue(async () => {
      const data = await this.load();
      data.aggregates[`${aggregate.workflow.tenantId}:${aggregate.workflow.id}`] = structuredClone(aggregate);
      await this.persist(data);
    });
  }

  async listAudit(tenantId: string, workflowId: string): Promise<AuditEvent[]> {
    const data = await this.load();
    if (!data.aggregates[`${tenantId}:${workflowId}`]) return [];
    return data.audit
      .filter((event) => event.workflowId === workflowId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((event) => structuredClone(event));
  }

  async appendAudit(event: AuditEvent, tenantId: string): Promise<void> {
    return this.enqueue(async () => {
      const data = await this.load();
      if (!data.aggregates[`${tenantId}:${event.workflowId}`]) throw new Error('Audit workflow tenant mismatch.');
      data.audit.push(structuredClone(event));
      await this.persist(data);
    });
  }

  async summaries(tenantId: string): Promise<WorkflowSummary[]> {
    return (await this.listAggregates(tenantId)).map(summarize);
  }
}
