# Cloud Ops Inspector · Streaming UI

**A2UI in Practice · Episode 1 of 4**

[All demos](https://github.com/Puppo/A2UI-in-Practice/tree/main) · **Streaming UI** · [Custom components](https://github.com/Puppo/A2UI-in-Practice/tree/ep-2) · [Access control](https://github.com/Puppo/A2UI-in-Practice/tree/ep-3) · [Recovery and testing](https://github.com/Puppo/A2UI-in-Practice/tree/ep-4)

How does one prompt produce a grid of cards and another a set of tabs? Follow a Google ADK tool call through the A2UI Basic Catalog to a React surface.

## Run locally

Use **Node.js 26** and **pnpm 12** in a Unix shell. Stop any previous demo servers. If you already have the repository, start at `git switch` from its root. Demo mode uses scripted responses and mock services, so you can follow along without an API key or a cloud account.

```bash
git clone https://github.com/Puppo/A2UI-in-Practice.git
cd A2UI-in-Practice
git switch ep-1
pnpm install --frozen-lockfile
OPS_AGENT_MODE=demo pnpm dev
```

Open [localhost:5173](http://localhost:5173). Vite forwards API requests to the agent on port 8080.

## Two prompts, two layouts

1. Select **Check production service health**. Expand **A2UI frames**. The first message creates a surface with a `root` column. The next one adds the summary card. Follow the remaining frames until you can account for all four services.
2. Select **Inspect payment incident**. Open the browser's Network tab, then switch from **Timeline** to **Affected Endpoints** and back. The tabs already have their data, so you won't see another `POST /api/chat`.

In demo mode you should see **9 frames** for the health check and **16** for the incident. Both use a surface named `main`. Each answer has its own message processor, so the two layouts can stay on screen together.

## Follow one card through the code

| Step | Where to look |
| --- | --- |
| Read service metrics | [ADK tools](apps/agent/src/tools.ts) query the [mock dataset](apps/agent/src/data/ops-data.ts). |
| Describe the layout | [DemoOpsLlm](apps/agent/src/demo-llm.ts) emits A2UI Express. Find `summary_card`. |
| Validate and stream | [Catalog negotiation](apps/agent/src/a2ui-catalog.ts) selects the Basic Catalog. The [HTTP server](apps/agent/src/server.ts) streams the resulting messages as server-sent events. |
| Render the answer | [App.tsx](apps/web/src/App.tsx) processes each batch. [SurfaceTurn.tsx](apps/web/src/components/SurfaceTurn.tsx) mounts the surface. |

> [!TIP]
> Want to see why ordering matters? In `buildHealthExpress`, move the `root` assignment after the service cards, just before `</a2ui>`. Run the health prompt again. In our demo the same dashboard arrived in one frame. Undo the edit before switching branches.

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

**Next** · [Episode 2 — Custom components →](https://github.com/Puppo/A2UI-in-Practice/tree/ep-2)
