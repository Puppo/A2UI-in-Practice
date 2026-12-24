# Cloud Ops Inspector · Custom components

**A2UI in Practice · Episode 2 of 4**

[All demos](https://github.com/Puppo/A2UI-in-Practice/tree/main) · [Streaming UI](https://github.com/Puppo/A2UI-in-Practice/tree/ep-1) · **Custom components** · [Access control](https://github.com/Puppo/A2UI-in-Practice/tree/ep-3) · [Recovery and testing](https://github.com/Puppo/A2UI-in-Practice/tree/ep-4)

If you type eight replicas in a form, should the service card immediately show eight? Build a custom A2UI catalog with React and follow the change from the input to the server and back.

## Run locally

Use **Node.js 26** and **pnpm 12** in a Unix shell. Stop any previous demo servers. If you already have the repository, start at `git switch` from its root. Demo mode uses scripted responses and mock services, so you can follow along without an API key or a cloud account.

```bash
git clone https://github.com/Puppo/A2UI-in-Practice.git
cd A2UI-in-Practice
git switch ep-2
pnpm install --frozen-lockfile
pnpm build
OPS_AGENT_MODE=demo pnpm dev
```

Open [localhost:5173](http://localhost:5173). Vite forwards API requests to the agent on port 8080.

## What happens when you click Apply?

Choose **Mitigate payments-worker incident**. The card shows the current replica count. The form suggests a new one. Open the Network tab and filter by `/api/action`.

| Try this | What you should see |
| --- | --- |
| Enter `8` replicas. | The form changes. The card still shows `2` on a fresh agent. |
| Enter `short` as the reason and submit. | The browser shows a validation error. No request leaves the page. |
| Enter `Scale payments-worker during peak traffic` and submit. | One POST returns three `updateDataModel` patches. The card shows **HEALTHY** and **8** replicas. |

The card reads `/targetService/replicas`. The form edits `/mitigation/replicas`. That separation lets you change your mind before the server applies anything. Refresh and ask for another health check, then restart the agent and try again. Which process kept the change?

## Explore the catalog

- [StatusCard](apps/web/src/catalog/StatusCard.tsx) displays the metrics behind **Check production service health**. Expand the frames and search for `StatusCard`.
- [MetricTable](apps/web/src/catalog/MetricTable.tsx) renders **Inspect payment incident**. Wait for three routes, then filter by `webhooks`. Only one row remains, with no new chat request.
- [ActionForm](apps/web/src/catalog/ActionForm.tsx) and the [action endpoint](apps/agent/src/server.ts) share the [submission schema](packages/catalog/src/index.ts). [App.tsx](apps/web/src/App.tsx) sends the surface data model and applies the response.

> [!WARNING]
> This local example accepts unauthenticated actions. An unknown service falls back to `payments-worker`. Keep it local. Episode 3 adds role checks and returns HTTP 404 when a service has no matching incident.

## Verify the build

```bash
pnpm build
pnpm typecheck
```

<details>
<summary>Use Gemini or Vertex AI locally</summary>

Copy [.env.example](.env.example) to `.env.local` in the repository root and configure one provider. Choose a model available to your account with `GEMINI_MODEL`. Restart without `OPS_AGENT_MODE=demo`. Live calls can incur charges and produce different layouts.

</details>

---

**Next** · [Episode 3 — Access control →](https://github.com/Puppo/A2UI-in-Practice/tree/ep-3)
