# A2UI in Practice — Cloud Ops Inspector (`ep-1`)

Companion repository for the 4-part technical series **"A2UI in Practice: Declarative Generative UI with React, ADK, and Cloud Run"**.

This branch (`ep-1`) implements **Milestone 1 — From Chat to Declarative UI**:
- `apps/agent`: Node.js + Google ADK (`@google/adk`) + `@a2ui/agent` wired with the A2UI v1.0 Basic Catalog, deterministic Cloud Ops Inspector mock data (`apps/agent/src/data/ops-data.ts`), and an HTTP SSE streaming endpoint (`POST /api/chat`).
- `apps/web`: React + Vite client rendering streamed A2UI v1.0 surfaces progressively with `@a2ui/react` and `@a2ui/web_core`.

## Quick Start

Requires **Node.js 26+** (see `.nvmrc`) and **pnpm 12+**.

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173` and try the two quick prompts:
- **"Check production service health"** -> streams a 2x2 grid of service health cards.
- **"Inspect payment incident"** -> streams a SEV-1 alert banner and a 3-tab triage layout (`Timeline`, `Affected Endpoints`, `Diagnostic Checks`).

By default (when no API key is set), `apps/agent` runs in `demo` mode via a deterministic streaming `BaseLlm` (`apps/agent/src/demo-llm.ts`) inside the exact same ADK + `@a2ui/agent` pipeline. To run against live Gemini or Vertex AI, run `cp .env.example .env` and uncomment one provider (loaded automatically via Node 26 `loadEnvFile`), or pass env vars inline:

```bash
# Gemini Developer API
GEMINI_API_KEY=your-key pnpm dev

# Or Vertex AI
GOOGLE_GENAI_USE_VERTEXAI=true GOOGLE_CLOUD_PROJECT=your-project GOOGLE_CLOUD_LOCATION=global pnpm dev
```

Live mode defaults to `gemini-helium` (Google's fastest Gemini 4-generation model). Override it with `GEMINI_MODEL` (for example, `GEMINI_MODEL=gemini-4-hydrogen` if you need Vertex AI's `eu` multi-region).

## Verification

```bash
pnpm typecheck
pnpm build
```
