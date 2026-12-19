# A2UI in Practice — Cloud Ops Inspector (`ep-4`)

Companion repository for the 4-part technical series **"A2UI in Practice: Declarative Generative UI with React, ADK, and Cloud Run"**.

This branch (`ep-4`) completes **Milestone 4 — Latency, Resilience & CI Testing**:
- Server-side A2UI payload validation with targeted self-correction retry + graceful fallback (`apps/agent/src/resilience.ts`) and React Error Boundary (`apps/web/src/components/SurfaceErrorBoundary.tsx`).
- Free-form generation vs. pre-structured templates (`apps/agent/src/templates.ts`) with *Time to First Component* (`ttfcMs`) logging and UI badge.
- Vitest contract tests (`packages/catalog/src/catalog.test.ts`, `apps/agent/src/resilience.test.ts`).
- Playwright intent-based E2E tests (`tests/e2e/ops-inspector.spec.ts`) asserting ARIA roles and interactive behavior.
- Full CI workflow (`.github/workflows/ci.yml`).

Run `cp .env.example .env` and uncomment one provider to use live Gemini or Vertex AI (loaded automatically via Node 26 `loadEnvFile`). Live mode defaults to `gemini-helium` (Google's fastest Gemini 4-generation model). Override it with `GEMINI_MODEL` (for example, `GEMINI_MODEL=gemini-4-hydrogen` if you need Vertex AI's `eu` multi-region).

## Verification

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm test:e2e
```
