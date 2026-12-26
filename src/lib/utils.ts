import { createHash, randomUUID } from 'node:crypto';

export function id(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
}

export function now(): string {
  return new Date().toISOString();
}

export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

const SECRET_KEY = /(secret|password|token|api[_-]?key|authorization|credential|private[_-]?key)/i;

export function redact(value: unknown, key = ''): unknown {
  if (SECRET_KEY.test(key)) return '[REDACTED]';
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([childKey, item]) => [
        childKey,
        redact(item, childKey),
      ]),
    );
  }
  return value;
}

/** Exact parameter binding for approvals. The raw parameters are never stored. */
export function hashParameters(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');
}

/** Redacted hash for receipts and audit payloads, where no secret material is needed. */
export function safeParameterHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonicalize(redact(value)))).digest('hex');
}

export function shortHash(value: unknown): string {
  return safeParameterHash(value).slice(0, 16);
}

export function safeSummary(value: unknown, maxLength = 240): string {
  const text = typeof value === 'string' ? value : JSON.stringify(redact(value));
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
