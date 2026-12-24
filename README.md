# Cloud Ops Inspector · Access control

**A2UI in Practice · Episode 3 of 4**

[All demos](https://github.com/Puppo/A2UI-in-Practice/tree/main) · [Streaming UI](https://github.com/Puppo/A2UI-in-Practice/tree/ep-1) · [Custom components](https://github.com/Puppo/A2UI-in-Practice/tree/ep-2) · **Access control** · [Recovery and testing](https://github.com/Puppo/A2UI-in-Practice/tree/ep-4)

Who can scale a service? Compare two roles locally, then see how Google Cloud Run and Identity-Aware Proxy (IAP) protect a shared demo.

## Run locally

Use **Node.js 26** and **pnpm 12** in a Unix shell. Stop any previous demo servers. If you already have the repository, start at `git switch` from its root. Demo mode uses scripted responses and mock services, so you can follow along without an API key or a cloud account.

```bash
git clone https://github.com/Puppo/A2UI-in-Practice.git
cd A2UI-in-Practice
git switch ep-3
pnpm install --frozen-lockfile
pnpm build
```

Start the agent in one terminal. The example token is for local use only.

```bash
PORT=8080 OPS_AGENT_MODE=demo REQUIRE_AUTH=true AGENT_LOCAL_TOKEN=local-demo node apps/agent/dist/server.js
```

Start the backend for frontend (BFF) in a second terminal from the same directory.

```bash
PORT=3000 AGENT_URL=http://localhost:8080 AGENT_AUTH_MODE=dev AGENT_LOCAL_TOKEN=local-demo node apps/web/dist-bff/server.js
```

## Try both roles

Open [localhost:3000](http://localhost:3000). Select **Mitigate payments-worker incident** once for each role and expand **A2UI frames**.

| Local role | What the agent can send | What the server allows |
| --- | --- | --- |
| Viewer | A status card and a read-only explanation | Read data. A direct action returns HTTP 403. |
| Operator | The same card and a scaling form | Apply a valid change to a service with a matching incident. |

Search for `"component": "ActionForm"`. The viewer's explanation mentions the word `ActionForm`, but only the operator gets the component. Try setting the replicas to `2` and then `8` with the reason `Scale payments-worker during peak traffic`. The status changes from **CRITICAL** to **HEALTHY**.

### Who makes the decision?

```mermaid
flowchart LR
    Browser -->|Local role selector| BFF
    Browser -->|Google sign-in| IAP
    IAP -->|Signed identity| BFF
    BFF -->|Role and service credentials| Agent
    Agent --> Catalog
    Agent -->|Validate action| Data[Mock services]
```

The [backend for frontend](apps/web/bff/server.ts) serves React and proxies API requests. Locally it accepts a role from the browser. On Cloud Run, [auth.ts](apps/web/bff/auth.ts) verifies the IAP assertion and assigns the demo role. The [agent](apps/agent/src/server.ts) checks actions independently of the [role-specific catalog](apps/agent/src/a2ui-catalog.ts).

## Check the API

With both processes running, try these in a third terminal. The agent requires the local token. The BFF supplies it, but a viewer still can't apply an action.

```bash
# 401 — missing token
curl -i http://localhost:8080/api/action -d '{}'

# 403 — read-only role
curl -i http://localhost:3000/api/action -H 'X-Ops-Role: viewer' -d '{}'

# 404 — known service without a matching incident
curl -i http://localhost:3000/api/action \
  -H 'Content-Type: application/json' -H 'X-Ops-Role: operator' \
  -d '{"action":{"name":"mitigate_service","context":{"service":"checkout-service","replicas":8,"reason":"Extra capacity"}}}'
```

## Verify the build

```bash
pnpm build
pnpm typecheck
```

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

---

**Next** · [Episode 4 — Recovery and testing →](https://github.com/Puppo/A2UI-in-Practice/tree/ep-4)
