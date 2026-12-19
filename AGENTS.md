# AGENTS.md — A2UI in Practice (React + ADK + Cloud Run)

## Repository Goal
Educational, production-oriented monorepo for the 4-part English technical series **"A2UI in Practice: Declarative Generative UI with React, ADK, and Cloud Run"**.
Each episode lives on a dedicated branch (`ep-1`, `ep-2`, `ep-3`, `ep-4`) that builds incrementally on the previous one without rewriting from scratch.

## Language Policy
- **English only:** all code, comments, commit messages, UI copy, mock data, documentation, articles, and social posts must be written in clear, natural English.

## Required Stack
- **Language:** TypeScript (strict mode) across the entire monorepo.
- **Package manager:** `pnpm` workspaces (`apps/*`, `packages/*`).
- **Backend Agent:** Node.js + Google ADK + `@a2ui/agent` + Vertex AI / Gemini.
- **Frontend:** React + Vite + `@a2ui/react`.
- **Schema Validation:** Zod / JSON Schema shared in `packages/catalog`.
- **Testing:** Vitest (unit/contract) and Playwright (intent-based E2E).
- **Deployment:** Multi-stage Dockerfiles + Google Cloud Run.

## Agent Working Rules
1. **Respect active milestone boundaries:** never implement features belonging to later episodes (e.g., no Custom Catalog in `ep-1`, no Dockerfiles/Cloud Run in `ep-2`).
2. **No LLM-generated HTML or JSX:** all agent-driven UI must flow strictly through A2UI messages validated against the active catalog.
3. **Keep code minimal and readable:** snippets from this repo will be published directly in the articles. Avoid over-engineering, premature abstractions, and unnecessary boilerplate.
4. **Verify before finishing:** always run typecheck, build, and the tests required by the active milestone.
5. **Clean diffs:** keep changes tightly scoped to the current milestone so article drafts can be derived cleanly from `git diff`.