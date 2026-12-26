import type { ToolDefinition, ToolResult } from '../types';

function allowedOrigins(): string[] {
  return (process.env.ALLOWED_HTTP_BASE_URLS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function targetFor(tool: ToolDefinition): URL {
  if (!tool.http) throw new Error(`Tool ${tool.name} has no HTTP definition.`);
  const origin = new URL(tool.http.baseUrl).origin;
  if (!allowedOrigins().includes(origin)) throw new Error(`HTTP origin ${origin} is not allowlisted.`);
  if (!tool.http.path.startsWith('/') || tool.http.path.startsWith('//') || tool.http.path.includes('..')) {
    throw new Error('HTTP tool paths must be absolute, same-origin paths.');
  }
  const target = new URL(tool.http.path, `${origin}/`);
  if (target.origin !== origin) throw new Error('HTTP tool target escaped the allowlisted origin.');
  return target;
}

/** Strict HTTP adapter for future approved API tools. It never accepts a URL from the model. */
export async function executeHttpTool(
  tool: ToolDefinition,
  args: Record<string, unknown>,
  idempotencyKey: string,
): Promise<ToolResult> {
  const target = targetFor(tool);
  const method = tool.http!.method;
  if (method === 'GET') {
    for (const [key, value] of Object.entries(args)) target.searchParams.set(key, String(value));
  }
  const token = process.env.HTTP_TOOL_AUTH_TOKEN;
  const response = await fetch(target, {
    method,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(tool.idempotencySupported ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(args),
    redirect: 'manual',
    signal: AbortSignal.timeout(tool.timeoutMs),
    cache: 'no-store',
  });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  const resourceId = typeof data.resourceId === 'string' ? data.resourceId : typeof data.id === 'string' ? data.id : undefined;
  const externalReference = response.headers.get('x-request-id') ?? resourceId;
  return {
    ok: response.ok,
    status: response.status,
    resourceId,
    externalReference: externalReference ?? undefined,
    data,
    errorCode: response.ok ? undefined : `HTTP_${response.status}`,
    errorMessage: response.ok ? undefined : `HTTP request failed with status ${response.status}. Response body withheld from receipts.`,
    uncertain: response.status === 408 || response.status === 504,
  };
}
