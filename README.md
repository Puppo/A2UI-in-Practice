# A2UI in Practice — Cloud Ops Inspector (`ep-3`)

Companion repository for the 4-part technical series **"A2UI in Practice: Declarative Generative UI with React, ADK, and Cloud Run"**.

This branch (`ep-3`) implements **Milestone 3 — Production Deployment on Cloud Run (BFF, IAM, and Trust Boundaries)**:
- `apps/web/bff/server.ts`: production BFF serving the static React build and proxying unbuffered SSE streams + actions to the private `agent-service` with Google Cloud IAM OIDC ID tokens (`roles/run.invoker`).
- Role-based dynamic catalog filtering using `@a2ui/agent`'s `ComponentPruningTransformer`: `viewer` never receives `ActionForm`, while `operator` does.
- Multi-stage Dockerfiles ([infra/Dockerfile.agent](infra/Dockerfile.agent), [infra/Dockerfile.web-bff](infra/Dockerfile.web-bff)) + [infra/deploy.sh](infra/deploy.sh) deploying `agent-service` with `--no-allow-unauthenticated`.
- Prompt & UI injection test suite ([apps/agent/src/security/verify-injection.ts](apps/agent/src/security/verify-injection.ts) + [SECURITY_INJECTION_TEST.md](SECURITY_INJECTION_TEST.md)).

Run `cp .env.example .env` and uncomment one provider to use live Gemini or Vertex AI (loaded automatically via Node 26 `loadEnvFile`). Live mode defaults to `gemini-helium` (Google's fastest Gemini 4-generation model). Override it with `GEMINI_MODEL` (for example, `GEMINI_MODEL=gemini-4-hydrogen` if you need Vertex AI's `eu` multi-region).

## Verification

```bash
pnpm build
pnpm typecheck
pnpm --filter @a2ui-ops/agent exec tsx src/security/verify-injection.ts
```
