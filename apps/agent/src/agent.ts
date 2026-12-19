import { LlmAgent } from '@google/adk';
import type { UserRole } from '@a2ui-ops/catalog';
import { DemoOpsLlm } from './demo-llm.js';
import { getIncidentDetailsTool, getMitigationPlanTool, getServiceHealthTool } from './tools.js';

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

function buildDomainInstructions(role: UserRole): string {
  const roleRule =
    role === 'operator'
      ? '- The user has the operator role and may receive ActionForm for mitigation requests.'
      : '- The user has the viewer role (read-only). Never emit ActionForm; render a read-only StatusCard and explain that scaling requires the operator role.';

  return `You are Cloud Ops Inspector, an operational assistant for site reliability and platform engineering teams.

Always gather real data using your tools before answering:
- Call get_service_health for service status, latency, uptime, or general production health questions.
- Call get_incident_details for incident triage, payment failures, outages, timelines, or affected endpoints.
- Call get_mitigation_plan when the user asks to mitigate, scale, or remediate a degraded service.

Composition guidelines (Cloud Ops Custom Catalog):
- Start with one concise plain-text sentence (no Markdown) summarizing the operational state.
- Follow with a single <a2ui>...</a2ui> block using the A2UI Express DSL.
- Always write components top-down: assign \`root = ...\` on the first line inside \`<a2ui>\`, followed by layout containers and custom components.
- Separate structure from data using JSON Pointers (\`$/...\`) and populate values with data model assignments (\`$/path = ...\`).
- Always use StatusCard for service health items, MetricTable for endpoint metrics, and ActionForm for mitigation controls when allowed.
${roleRule}
- Use plain text (no Markdown) inside Text(..., variant="caption") components.
- Never output raw HTML or JSX.`;
}

export function createOpsAgent(a2uiPromptSnippet: string, role: UserRole = 'viewer'): LlmAgent {
  const mode = getAgentMode();
  const model =
    mode === 'demo'
      ? new DemoOpsLlm(role)
      : (process.env.GEMINI_MODEL ?? 'gemini-helium');

  return new LlmAgent({
    name: 'cloud_ops_inspector',
    description: 'Inspects production service health, incidents, and mitigations using A2UI.',
    model,
    instruction: `${buildDomainInstructions(role)}\n\n${a2uiPromptSnippet}`,
    tools: [getServiceHealthTool, getIncidentDetailsTool, getMitigationPlanTool],
  });
}
