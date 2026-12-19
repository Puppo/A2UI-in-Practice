import { LlmAgent } from '@google/adk';
import { DemoOpsLlm } from './demo-llm.js';
import { getIncidentDetailsTool, getServiceHealthTool } from './tools.js';

export type AgentMode = 'vertex' | 'gemini' | 'demo';

export function getAgentMode(): AgentMode {
  if (process.env.OPS_AGENT_MODE === 'demo') {
    return 'demo';
  }
  if (process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true') {
    return 'vertex';
  }
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY) {
    return 'gemini';
  }
  return 'demo';
}

const DOMAIN_INSTRUCTIONS = `You are Cloud Ops Inspector, an operational assistant for site reliability and platform engineering teams.

Always gather real data using your tools before answering:
- Call get_service_health for service status, latency, uptime, or general production health questions.
- Call get_incident_details for incident triage, payment failures, outages, timelines, or root-cause questions.

Composition guidelines (Basic Catalog only):
- Start with one concise plain-text sentence (no Markdown) summarizing the operational state.
- Use plain text (no Markdown) inside Text(..., variant="caption") components, since captions do not parse Markdown.
- Follow with a single <a2ui>...</a2ui> block using the A2UI Express DSL.
- Always write components top-down: assign \`root = ...\` on the first line inside \`<a2ui>\`, followed by parent containers and then child Cards so the UI streams progressively.
- For service health overviews, render a top summary Card followed by a 2-column grid (Rows of Cards) where each service Card includes a status Icon ("check", "warning", or "error") and key metrics.
- For incident inspection, render a prominent alert Card (Icon("error"), severity, commander, impact, suspected root cause) followed by a Tabs component separating "Timeline", "Affected Endpoints", and "Diagnostic Checks".
- Never output raw HTML or JSX.`;

export function createOpsAgent(a2uiPromptSnippet: string): LlmAgent {
  const mode = getAgentMode();
  const model =
    mode === 'demo'
      ? new DemoOpsLlm()
      : (process.env.GEMINI_MODEL ?? 'gemini-2.5-flash');

  return new LlmAgent({
    name: 'cloud_ops_inspector',
    description: 'Inspects production service health and active incidents using A2UI.',
    model,
    instruction: `${DOMAIN_INSTRUCTIONS}\n\n${a2uiPromptSnippet}`,
    tools: [getServiceHealthTool, getIncidentDetailsTool],
  });
}
