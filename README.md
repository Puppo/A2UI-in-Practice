# A2UI in Practice — Cloud Ops Inspector (`ep-3`)

Companion repository for the 4-part technical series **"A2UI in Practice: Declarative Generative UI with React, ADK, and Cloud Run"**.

This branch (`ep-3`) implements **Milestone 3 — Production Deployment on Cloud Run (BFF, IAM, and Trust Boundaries)**:
- `apps/web/bff/server.ts`: production BFF serving the static React build and proxying unbuffered SSE streams + actions to the private `agent-service` with Google Cloud IAM OIDC ID tokens (`roles/run.invoker`).
- Role-based dynamic catalog filtering using `@a2ui/agent`'s `ComponentPruningTransformer`: `viewer` never receives `ActionForm`, while `operator` does.
- Multi-stage Dockerfiles ([infra/Dockerfile.agent](infra/Dockerfile.agent), [infra/Dockerfile.web-bff](infra/Dockerfile.web-bff)) + [infra/deploy.sh](infra/deploy.sh) deploying `agent-service` with `--no-allow-unauthenticated`.
- Prompt & UI injection test suite ([apps/agent/src/security/verify-injection.ts](apps/agent/src/security/verify-injection.ts) + [SECURITY_INJECTION_TEST.md](SECURITY_INJECTION_TEST.md)).

Run `cp .env.example .env` and uncomment one provider to use live Gemini or Vertex AI (loaded automatically via Node 26 `loadEnvFile`). Live mode defaults to `gemini-helium` (Google's fastest Gemini 4-generation model). Override it with `GEMINI_MODEL` (for example, `GEMINI_MODEL=gemini-4-hydrogen` if you need Vertex AI's `eu` multi-region).

## Google sign-in

Use a **dedicated, billing-enabled test project**. The script grants `allAuthenticatedUsers` access to the IAP resource for `web-bff`. Every admitted human user can change the mock data on the serving instance. Keep the OAuth app in Testing and add only your testers for a private rehearsal. Never connect this policy to real operations.

### Prepare a new project once

Use Bash, Node.js 26, Docker with Linux AMD64 build support and an authenticated Google Cloud CLI with the beta commands. Your account needs permission to enable APIs, create resources and manage IAM. Run from the repository root. Replace the project ID and keep these exports in the same shell.

```bash
export GOOGLE_CLOUD_PROJECT=your-dedicated-project-id
export CLOUD_RUN_REGION=europe-west1
export VPC_NETWORK=ops-demo
export VPC_SUBNET=ops-subnet
gcloud projects describe "$GOOGLE_CLOUD_PROJECT"
bash infra/setup-demo.sh
gcloud auth configure-docker "$CLOUD_RUN_REGION-docker.pkg.dev"
```

[setup-demo.sh](infra/setup-demo.sh) enables the APIs and creates the registry, service accounts, IAP identity and networking. It assumes unused names and a free `10.72.0.0/24` range. It stops on the first failure. If an API is still propagating, retry the failed command and continue from there. For existing infrastructure, review the script and supply the equivalent resources instead of rerunning it.

The BFF sends all traffic through Direct VPC egress. The subnet has Private Google Access. A private wildcard record routes `*.run.app` through `199.36.153.8/30` for the whole demo VPC. Cloud NAT provides outbound connectivity, including access to the IAP signing keys. [Cloud Run private networking](https://docs.cloud.google.com/run/docs/securing/private-networking) describes the alternatives.

### Deploy or update

```bash
bash infra/deploy.sh
```

The script builds both images for `linux/amd64`, pushes them and sets a service-level maximum of two instances each. It uses the scripted model. Cloud Run, NAT, DNS and registry charges can still apply. Review inherited access and existing bindings. The script adds grants and leaves previous ones in place. Only the BFF service account should invoke the agent and only the IAP service agent should invoke the BFF.

### Configure OAuth for a personal project

If you already have a working IAP client, skip this step. For a project outside a Google organization, we used a [custom OAuth client](https://docs.cloud.google.com/run/docs/securing/identity-aware-proxy-cloud-run#configure_a_custom_oauth_client).

1. Select the same project in [Google Auth Platform](https://console.cloud.google.com/auth/overview). Configure branding and support details, select **External** and add your accounts under **Audience → Test users**. For wider access, review the audience and publishing requirements separately.
2. Under **Clients**, create a **Web application** and download the JSON outside the repository. Edit the new client and save the following authorised redirect URI, replacing `CLIENT_ID` with the full ID including `.apps.googleusercontent.com`.

   ```text
   https://iap.googleapis.com/v1/oauth/clientIds/CLIENT_ID:handleRedirect
   ```

3. Apply the client once. This replaces OAuth settings at **project scope**, so use it only in the dedicated demo project. Pass the file path, keep the secret private and store or dispose of the download securely. The helper removes its temporary settings file.

   ```bash
   bash infra/configure-iap.sh "$HOME/Downloads/your-client.json"
   ```

### Verify and clean up

Open the printed URL in a regular browser. Check that `/api/me` shows your email and that the role selector is absent. Repeat with a second test account. Inspect the JSON at `/health`. Expect `status: ok` and `bffAuthMode: iam`. A degraded response can also return HTTP 200.

- **502 with missing OAuth credentials** — check the project-level IAP client. If Google rejects the browser during sign-in, use a supported browser outside automation.
- **Internal 404** — check the agent URL, ingress, subnet, DNS resolution from the VPC and invoker policy. Compare both services’ logs. An anonymous request from the public internet should fail.
- **Successful chat** — run all three prompts. Submit 2 replicas, then 8 with a valid reason. Look for CRITICAL followed by HEALTHY and a successful POST to `/api/action` on both services.

When the rehearsal ends, remove the billable resources or delete the dedicated project after checking its ID. Neither script deletes resources.

The BFF verifies the signed IAP assertion for `/projects/PROJECT_NUMBER/locations/REGION/services/web-bff`, rejects service account email addresses and requires same-origin JSON POST requests. Local tests don't validate cloud policies.

## Verification

```bash
pnpm build
pnpm typecheck
pnpm --filter @a2ui-ops/agent exec tsx src/security/verify-injection.ts
```
