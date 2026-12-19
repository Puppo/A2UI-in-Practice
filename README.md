# A2UI in Practice — Cloud Ops Inspector (`ep-2`)

Companion repository for the 4-part technical series **"A2UI in Practice: Declarative Generative UI with React, ADK, and Cloud Run"**.

This branch (`ep-2`) implements **Milestone 2 — Custom Catalog & Bidirectional State**:
- `packages/catalog` (`@a2ui-ops/catalog`): shared A2UI v1.0 Custom Catalog schemas (`StatusCard`, `MetricTable`, `ActionForm`) and `MitigationSubmissionSchema`.
- `apps/agent`: negotiates the custom catalog JSON document, emits JSON Pointer data bindings (`updateDataModel`), enables `sendDataModel`, and exposes `POST /api/action` which patches ONLY the Data Model without regenerating components.
- `apps/web`: registers custom React implementations with `createComponentImplementation`, runs client-side validation in `ActionForm`, and syncs live `getRendererDataModel('1.0')` state back to the agent.

## Quick Start

Requires **Node.js 26+** (see `.nvmrc`) and **pnpm 12+**.

```bash
pnpm install
pnpm build
pnpm dev
```

Open `http://localhost:5173` and try all three quick prompts:
- **"Check production service health"** -> 2x2 grid of custom `StatusCard`s bound via JSON Pointers.
- **"Inspect payment incident"** -> filterable, sortable `MetricTable` inside `Tabs`.
- **"Mitigate payments-worker incident"** -> live `StatusCard` + validated `ActionForm` with `sendDataModel` -> `updateDataModel` in-place patching.

Run `cp .env.example .env` and uncomment one provider to use live Gemini or Vertex AI (loaded automatically via Node 26 `loadEnvFile`). Live mode defaults to `gemini-helium` (Google's fastest Gemini 4-generation model). Override it with `GEMINI_MODEL` (for example, `GEMINI_MODEL=gemini-4-hydrogen` if you need Vertex AI's `eu` multi-region).

## Verification

```bash
pnpm build
pnpm typecheck
```
