# A2UI in Practice

**Declarative Generative UI with React, Google ADK and Cloud Run**

Ask **Cloud Ops Inspector** how production is doing and you get four service cards. Ask what happened to payments and the same input gives you a timeline and a table of failing endpoints. Ask for a mitigation and you can scale the worker from a form.

Who picks the layout? The agent describes it with A2UI. React renders the components your app has registered. In demo mode, a scripted model makes the same choices every time so you can follow each message from the server to the screen.

[Start with the Basic Catalog](https://github.com/Puppo/A2UI-in-Practice/tree/ep-1) · [Run the complete demo](https://github.com/Puppo/A2UI-in-Practice/tree/ep-4) · [Explore the Cloud Run setup](https://github.com/Puppo/A2UI-in-Practice/tree/ep-3#google-sign-in)

## Pick a branch

`main` is the starting page. Each episode has its own runnable branch and includes the code from the previous one.

| Episode | What you'll build | Try this |
| --- | --- | --- |
| [01 · Streaming UI](https://github.com/Puppo/A2UI-in-Practice/tree/ep-1) | A React dashboard with the A2UI Basic Catalog | Find the frame that creates the first card. |
| [02 · Custom components](https://github.com/Puppo/A2UI-in-Practice/tree/ep-2) | A shared catalog and a form bound to the data model | Change the proposed replica count and watch the current value. |
| [03 · Access control](https://github.com/Puppo/A2UI-in-Practice/tree/ep-3) | A backend for frontend, role checks and an optional Cloud Run deployment | Ask for the same form as a viewer and an operator. |
| [04 · Recovery and testing](https://github.com/Puppo/A2UI-in-Practice/tree/ep-4) | A retry, a fallback view and a dashboard template | Break a response, then compare the time to the first server frame. |

## Run the complete demo

Use **Node.js 26** and **pnpm 12** in a Unix shell. All services and incidents are fictional. You can run the demo locally without an API key or a cloud account.

```bash
git clone https://github.com/Puppo/A2UI-in-Practice.git
cd A2UI-in-Practice
git switch ep-4
pnpm install --frozen-lockfile
pnpm build
OPS_AGENT_MODE=demo pnpm dev
```

Open [localhost:5173](http://localhost:5173) and select **Check production service health**. Expand **A2UI frames** next to the question, then try **Inspect payment incident**. Which components changed?

## Follow a prompt

```mermaid
sequenceDiagram
    participant UI as React
    participant Server as Node.js
    participant Agent as Google ADK
    UI->>Server: Prompt and supported catalogs
    Server->>Agent: Prompt and catalog instructions
    Agent->>Agent: Read mock metrics with a tool
    Agent-->>Server: A2UI Express
    loop As the response arrives
        Server->>Server: Validate against the catalog
        Server-->>UI: Stream A2UI messages over SSE
        UI->>UI: Render registered components
    end
```

> [!TIP]
> Switching episodes? Stop the running servers first. Switch branches, then follow that branch's README. Episode 3 serves the built app on port 3000. The other walkthroughs use Vite on port 5173.
