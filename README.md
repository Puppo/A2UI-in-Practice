# A2UI in Practice — Cloud Ops Inspector (`ep-4`)

Companion repository for the 4-part technical series **"A2UI in Practice: Declarative Generative UI with React, ADK, and Cloud Run"**.

This branch (`ep-4`) completes **Milestone 4 — Latency, Resilience & CI Testing**:
- Server-side A2UI payload validation with targeted self-correction retry + graceful fallback (`apps/agent/src/resilience.ts`) and React Error Boundary (`apps/web/src/components/SurfaceErrorBoundary.tsx`).
- Free-form generation vs. pre-structured templates (`apps/agent/src/templates.ts`) with time to the first server-side A2UI frame (`ttfcMs`) logging and UI badge.
- Vitest contract tests (`packages/catalog/src/catalog.test.ts`, `apps/agent/src/resilience.test.ts`).
- Playwright intent-based E2E tests (`tests/e2e/ops-inspector.spec.ts`) asserting ARIA roles and interactive behavior.
- Full CI workflow (`.github/workflows/ci.yml`).

Run `cp .env.example .env` and uncomment one provider to use live Gemini or Vertex AI (loaded automatically via Node 26 `loadEnvFile`). Live mode defaults to `gemini-helium` (Google's fastest Gemini 4-generation model). Override it with `GEMINI_MODEL` (for example, `GEMINI_MODEL=gemini-4-hydrogen` if you need Vertex AI's `eu` multi-region).

`ttfcMs` is null when no A2UI frame is emitted. It excludes browser rendering and network delivery. Demo mode adds artificial streaming delays.

## Google sign-in

Anyone with a Google account can use the same mock dashboard and scaling form. The local role selector is a teaching aid. The Cloud Run deployment uses the scripted model (`OPS_AGENT_MODE=demo`) to avoid exposing paid model calls. Cloud Run and networking charges still apply. Changes affect shared in-memory examples on the serving instance. Never connect this access policy to real infrastructure.

1. Configure Docker, gcloud, Artifact Registry authentication and the Cloud Run, IAP, Compute and Artifact Registry APIs. Prepare the regional repository (default `a2ui-ops`), IAP service identity, `ops-agent-sa` and `ops-bff-sa` service accounts.
2. Export `GOOGLE_CLOUD_PROJECT`, `CLOUD_RUN_REGION`, `VPC_NETWORK` and `VPC_SUBNET`. Use a regional subnet with Private Google Access and outbound connectivity for signing keys, for example via Cloud NAT. The BFF routes all egress through the VPC.
3. Review existing and inherited grants. Only the IAP service agent should invoke the BFF and only the BFF service account should invoke the agent. Remove obsolete grants separately. Run `bash infra/deploy.sh` to push images and deploy. The script grants [allAuthenticatedUsers](https://docs.cloud.google.com/iap/docs/managing-access) access on the web-bff IAP resource only. Organization policies may restrict this binding.
4. Complete the [external OAuth setup](https://docs.cloud.google.com/run/docs/securing/identity-aware-proxy-cloud-run) for web-bff in the console. Use an External audience, a custom OAuth client for IAP and publish the consent screen beyond test users. A Google-managed internal client alone won't admit personal accounts. If the first deployment requests OAuth configuration, complete it and rerun the script.
5. Check the sign-in redirect in a private window and try two independent Google accounts. Both should see their own email at `/api/me` and have the same mock actions. Confirm anonymous access to the agent fails.

The BFF verifies the signed IAP assertion for `/projects/PROJECT_NUMBER/locations/REGION/services/web-bff`, rejects service account email addresses and requires same-origin JSON POST requests. Local tests don't validate cloud policies.

## Verification

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm test:e2e
```
