# Cloud Ops Inspector · Recovery and testing

**A2UI in Practice · Episode 4 of 4**

[All demos](https://github.com/Puppo/A2UI-in-Practice/tree/main) · [Streaming UI](https://github.com/Puppo/A2UI-in-Practice/tree/ep-1) · [Custom components](https://github.com/Puppo/A2UI-in-Practice/tree/ep-2) · [Access control](https://github.com/Puppo/A2UI-in-Practice/tree/ep-3) · **Recovery and testing**

What does the user see when the agent asks for a component that doesn’t exist? Trigger two failures, compare two ways to build the same dashboard and test the result in Playwright.

## Run locally

Use **Node.js 26** and **pnpm 12** in a Unix shell. Stop any previous demo servers. If you already have the repository, start at `git switch` from its root. Demo mode uses scripted responses and mock services, so you can follow along without an API key or a cloud account.

```bash
git clone https://github.com/Puppo/A2UI-in-Practice.git
cd A2UI-in-Practice
git switch ep-4
pnpm install --frozen-lockfile
pnpm build
OPS_AGENT_MODE=demo DEMO_STREAM_DELAY_MS=5 pnpm dev
```

Open [localhost:5173](http://localhost:5173). Vite forwards API requests to the agent on port 8080.

## Break a response

Select **Free-form A2UI**. Enter each prompt in the input and click **Inspect**.

| Prompt | What to look for |
| --- | --- |
| `Simulate recoverable malformed payload` | One retry, then populated service cards. |
| `Simulate persistent malformed payload` | A fallback with a retry button, zero A2UI frames and an unavailable timing value. The previous answer stays on screen. |

The [scripted model](apps/agent/src/demo-llm.ts) makes both failures reproducible. The [retry loop](apps/agent/src/resilience.ts) can try once more when validation fails before the first A2UI frame. After a valid frame it skips the retry to avoid creating a duplicate surface. A separate [React error boundary](apps/web/src/components/SurfaceErrorBoundary.tsx) handles rendering failures.

## Compare the same dashboard

1. Click **Check production service health** in **Free-form A2UI** mode. Expand **A2UI frames**.
2. Select **Pre-structured template** and repeat the prompt. The [template](apps/agent/src/templates.ts) sends the layout first and fills in the service data in a second batch. Look for `/services/0/name`.
3. Keep the template selected and click **Inspect payment incident**. The badge switches back to `freeform` because only the health prompt has a template.

> [!NOTE]
> **First server frame** measures the time until the server emits its first A2UI event. The terminal logs it as `ttfcMs`. Browser rendering and network delivery happen later. Restart with `DEMO_STREAM_DELAY_MS=0` to see how much of the difference comes from the simulated stream.

## Update a service card

Choose **Mitigate payments-worker incident** as **operator**. Enter `8` replicas and use `short` as the reason. The form rejects it locally. Try `Scale payments-worker during peak traffic` and watch the card update. Switch to **viewer** and ask again to see the read-only response.

## Run the tests

After the build, run the [contract tests](apps/agent/src/resilience.test.ts) and [browser tests](tests/e2e/ops-inspector.spec.ts). Playwright starts the compiled BFF and agent on ports 3100 and 8100. Keep both ports free.

```bash
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
```

The [CI workflow](.github/workflows/ci.yml) runs the same suites. The tests check what users can see and do, so moving a card to another row should leave them green.

## Verify the catalog

See [Prompt and UI injection verification](SECURITY_INJECTION_TEST.md) for the payloads and expected results.

Run `node apps/agent/dist/security/verify-injection.js` after building. The [verification script](apps/agent/src/security/verify-injection.ts) feeds three descriptions directly to the processor. Each must produce an error and zero A2UI messages. The catalog rejects `ScriptTag` and `RawHtml` for operators and excludes `ActionForm` for viewers. This checks catalog validation independently of a live model.

<details>
<summary>Use Gemini or Vertex AI locally</summary>

Copy [.env.example](.env.example) to `.env.local` in the repository root and configure one provider. Choose a model available to your account with `GEMINI_MODEL`. Restart without `OPS_AGENT_MODE=demo`. Live calls can incur charges and produce different layouts.

</details>

## Google sign-in

<details>
<summary>Optional deployment to Cloud Run · Setup, OAuth and cleanup</summary>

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

</details>
