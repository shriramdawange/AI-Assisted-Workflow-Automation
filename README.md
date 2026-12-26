# TechPulse Daily — Daily Tech News Scraper + FlowGuard Workflow Automation

The landing page is now a **daily tech news scraper and dashboard** covering
**Tech, Innovation, AI, Agentic AI, Startups, Gadgets, and Web & Dev**. It
scrapes 17 public RSS/Atom feeds (TechCrunch, The Verge, Ars Technica, Wired,
MIT Technology Review, VentureBeat, OpenAI, Anthropic, Google DeepMind, The
Register, DEV, Product Hunt, plus Google News topic searches for Agentic AI,
Generative AI, chips/semiconductors, and innovation) — no API keys needed.

- **Scraper** (`src/lib/news/`): dependency-free RSS/Atom parser, keyword-weighted
  categorization (Agentic AI wins over generic AI), canonical-URL + title
  deduplication, trending scores, and an auto-built "Today in 60 seconds" digest.
- **Dashboard** (`/` and `/news`): top story, daily brief, category pills with
  counts, full-text search, source filter, trending/latest sort, timeframe
  filters, bookmarks + read tracking (localStorage), a story reader with key
  points and related stories, trending rail, hot topics, and live feed health.
- **Schedule**: results cache for 15 minutes; Vercel Cron re-scrapes daily at
  07:00 IST (`30 1 * * *` in `vercel.json` → `GET /api/news/cron`, protected by
  `CRON_SECRET`). A GitHub Actions workflow (`.github/workflows/daily-news.yml`)
  and `npm run scrape:news` can trigger the same run from anywhere.
- **API**: `GET /api/news` (optional `?category=&q=&sourceId=&refresh=1`),
  `POST /api/news/refresh`, `GET /api/news/cron`.
- **Supabase**: when `DATABASE_URL` is set, scrapes archive into
  `news_articles` / `news_runs` (see `supabase/schema.sql`). With no database,
  everything works from memory; if all feeds are unreachable the API serves a
  clearly-labelled sample snapshot (`live: false`) so the UI is never empty.

Below is the original **FlowGuard** controlled workflow-automation product,
still available at `/workflows`, `/approvals`, `/activity`, and `/registry`.

---

A complete, code-level controlled workflow executor for **Vercel + Supabase + OpenRouter**. There is no Docker requirement and no workflow-agent plugin. The AI drafts a plan; backend software independently enforces the registry, policy, approvals, execution, receipts, and audit trail.

## What is included

- Natural-language request intake and structured, schema-validated plans.
- OpenRouter chat completions integration with a deterministic offline fallback.
- A server-owned approved tool registry with strict JSON schemas and disabled critical tools.
- Explicit workflow/task state machines and dependency scheduling.
- Role permissions, tenant isolation, prerequisite checks, and risk classification.
- Human approval gates bound to the exact task, plan version, and parameter hash.
- Controlled mock sandbox adapters plus a strict allowlisted HTTP adapter for future approved APIs.
- Idempotency keys, result validation, independent execution receipts, and append-only audit events.
- Safe retry rules: known failures of idempotent tools only; uncertain outcomes require reconciliation.
- Responsive Next.js dashboard for plans, approvals, receipts, audit history, and the registry.
- Demo authentication and production Supabase Auth/JWT verification.
- Supabase/Postgres persistence and a local JSON store for zero-config development.
- Unit/integration/security tests and a production Next.js build.

## Quick start (no Docker)

Requirements: Node.js 22+ and npm.

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000`. The app starts in explicit demo mode with:

- a demo administrator and tenant;
- safe in-memory sandbox tools (`project_123` / Alpha);
- a local JSON store at `.data/flowguard.json`;
- deterministic planning when `OPENROUTER_API_KEY` is empty.

Try this request:

```text
Create a project folder called Q4 Reports in project Alpha and notify team@example.com
```

The first two tasks execute after policy/prerequisite checks. The notification pauses at `WAITING_FOR_APPROVAL`. Review the exact recipients and message, then approve or reject it. Receipts and the audit timeline are available in the workflow detail view.

To use OpenRouter, add your key to `.env.local` and choose a currently available free model:

```bash
OPENROUTER_API_KEY=your_key
OPENROUTER_MODEL=meta-llama/llama-3.3-70b-instruct:free
```

Model IDs and free-tier availability change; check the OpenRouter models page. If OpenRouter is unavailable or returns an invalid plan, the server safely falls back to the deterministic planner and records the fallback in the audit trail. Never commit the key.

## Production architecture

```text
Browser (Next.js)
  -> Next.js Route Handlers (Vercel serverless)
       -> OpenRouter (planning only)
       -> Policy / state machine / execution controller
       -> Approved mock or HTTP tool adapters
       -> Supabase Postgres (workflows, tasks, approvals, receipts, audit)
```

The LLM never receives execution credentials and never sets a task to `SUCCEEDED`. Tool responses are treated as untrusted data. Receipts and audit payloads use redacted hashes/summaries rather than secrets.

### Supabase setup

1. Create a free Supabase project.
2. Run `supabase/schema.sql` in the Supabase SQL editor (the app also ensures the schema on first connection).
3. Create a database user/connection with only the permissions it needs. Use the pooled connection string where appropriate.
4. Set these Vercel environment variables:

```bash
DATABASE_URL=postgresql://...supabase.co:6543/postgres?pgbouncer=true
DATABASE_SSL=true
DEMO_MODE=false
AUTH_SECRET=a-long-random-secret
NEXT_PUBLIC_APP_URL=https://your-project.vercel.app

# Supabase Auth browser configuration
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_publishable_anon_key
SUPABASE_URL=https://your-project-ref.supabase.co
# Either configure SUPABASE_JWT_SECRET, or let the server verify Supabase JWKS
# using SUPABASE_URL.
SUPABASE_JWT_SECRET=

# OpenRouter
OPENROUTER_API_KEY=your_key
OPENROUTER_MODEL=your_selected_free_model
```

Enable email/password auth in Supabase for the included sign-in screen. The browser sends the Supabase access token as a Bearer token; every API route verifies it. For a custom OIDC provider, adapt `src/lib/auth.ts` and set the corresponding tenant/role claims.

**Important:** the local JSON store is for development only. Vercel serverless filesystem storage is ephemeral and is not a durable multi-instance database. Always set `DATABASE_URL` in production.

The schema includes tenant columns, foreign keys, indexes, a registry reference table, and a database trigger that prevents ordinary audit updates/deletes. Application queries also enforce tenant scope; do not rely only on hiding UI elements or on RLS alone.

### Vercel deployment

```bash
# Commit/push this branch, then import the repository in Vercel.
# vercel.json already specifies the Next.js framework and build command.
npm run build
```

In the Vercel project settings, add the environment variables above. No Dockerfile, Kubernetes cluster, Redis service, or background worker is required for the first release. Long-running distributed execution can later be added behind the same execution-controller interface.

## API

All routes except health require a user. Demo mode supplies a demo user automatically; production requires a verified Supabase Bearer token.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/workflows` | Submit a request and create a workflow; optional `Idempotency-Key` header deduplicates retries |
| `GET` | `/api/workflows` | List tenant workflows |
| `GET` | `/api/workflows/{id}` | Read workflow, tasks, approvals, and receipts |
| `POST` | `/api/workflows/{id}/validate` | Revalidate and invalidate stale approvals |
| `POST` | `/api/workflows/{id}/cancel` | Cancel remaining work |
| `POST` | `/api/tasks/{taskId}/approve` | Approve exact task/version/parameters |
| `POST` | `/api/tasks/{taskId}/reject` | Reject without calling the tool |
| `POST` | `/api/tasks/{taskId}/retry` | Retry a known failure only when idempotent |
| `GET` | `/api/workflows/{id}/receipts` | List independent execution receipts |
| `GET` | `/api/workflows/{id}/audit` | Read authorized audit events |
| `GET` | `/api/tools` | Read the approved registry |
| `GET` | `/api/health` | Service/planner/store status |
| `GET` | `/api/news` | Daily Tech News payload (articles, sources, digest); filters: `category`, `q`, `sourceId`, `refresh=1` |
| `POST` | `/api/news/refresh` | Bypass cache and re-scrape all feeds immediately |
| `GET` | `/api/news/cron` | Daily cron scrape (Vercel Cron, `CRON_SECRET` Bearer auth) |
| `POST` | `/api/auth/login` | Demo-only signed session login |
| `GET` | `/api/auth/me` | Current verified user |
| `POST` | `/api/auth/logout` | Clear the demo session |

Approval bodies include `workflowId`, `planVersion`, and an optional reviewer `reason`. Retry bodies include `workflowId`.

## Safety model

1. The planner can only propose registered tool names and arguments.
2. The server derives risk, approval requirements, permissions, and status transitions.
3. Unknown/disabled tools, unexpected arguments, cycles, and duplicate task keys are rejected.
4. Dependencies must succeed before dependent work runs.
5. High-risk actions pause before execution; critical destructive tools are disabled by default.
6. Approval expiry and exact parameter hashes are checked again immediately before execution.
7. A rejected or expired approval never reaches the adapter.
8. A tool call is not considered successful without a valid response and resource/request reference.
9. Receipts are built by the execution controller, not copied from the plan.
10. Audit events are append-only through the application and protected by a Postgres trigger.
11. Non-idempotent or uncertain actions are never blindly retried.
12. HTTP tools require an exact origin allowlist; model-provided URLs are never accepted.

## Tests and verification

```bash
npm run typecheck
npm test
npm run build
```

The test suite covers the full approval flow, rejection without tool execution, tenant isolation, cancellation, unknown/disabled tools, and invalid state transitions. The live HTTP smoke test also verifies request → plan → approval → receipt → audit.

## Project layout

```text
src/
  app/                    Next.js pages and API route handlers
  components/             Responsive dashboard and inline icons
  lib/
    planner/              OpenRouter + deterministic planning and schema validation
    policy/               Deterministic permission/risk policy
    tools/                Approved registry and safe adapters
    execution/            Controller, result validation, receipts
    workflows/            Stateful workflow service and recovery
    store.ts              Store selection (Postgres or local demo JSON)
    postgresStore.ts      Normalized Supabase persistence
    auth.ts               Demo sessions + Supabase JWT verification
supabase/schema.sql       Production database schema
vercel.json               Vercel Next.js build configuration
tests/                    Safety and workflow tests
```

## Scope and operational notes

- Sandbox tools are intentionally safe mocks; do not point them at real accounts without authorization.
- Free OpenRouter models can have rate limits and changing availability. The deterministic fallback keeps the demo usable.
- For production, enable authentication, use least-privilege database credentials, define retention/deletion procedures with a database administrator, and add monitoring/metrics as usage grows.
- The first release intentionally uses a single Next.js service and synchronous execution. Add a durable queue only when execution duration or distributed recovery requirements justify it.
