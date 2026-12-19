import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk';
import type { IncidentReport, ServiceHealth, ServiceStatus } from './data/ops-data.js';

interface HealthToolPayload {
  environment: string;
  region: string;
  checkedAt: string;
  degradedCount: number;
  services: ServiceHealth[];
}

function escapeExpressString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function statusIcon(status: ServiceStatus): 'check' | 'warning' | 'error' {
  if (status === 'critical') return 'error';
  if (status === 'degraded') return 'warning';
  return 'check';
}

/**
 * Emits A2UI Express top-down (`root` first, containers before children)
 * so ExpressResponseStream emits `createSurface` on the first line and
 * streams incremental `updateComponents` frames as each card arrives.
 */
function buildHealthExpress(data: HealthToolPayload): string {
  const rowVars: string[] = [];
  const rowPairs: Array<{ rowVar: string; cards: Array<{ id: string; svc: ServiceHealth }> }> = [];

  for (let i = 0; i < data.services.length; i += 2) {
    const rowVar = `grid_row_${i / 2}`;
    rowVars.push(rowVar);
    const cards = data.services.slice(i, i + 2).map((svc, offset) => ({
      id: `svc_${i + offset}`,
      svc,
    }));
    rowPairs.push({ rowVar, cards });
  }

  const lines: string[] = [
    `Checked **${data.environment}** (${data.region}) — ${data.degradedCount} of ${data.services.length} services need attention.`,
    '',
    '<a2ui>',
    `root = Column([summary_card, sep, ${rowVars.join(', ')}])`,
    `summary_card = Card(Row([Icon("${data.degradedCount > 0 ? 'warning' : 'check'}"), Column([Text("### Production Service Health — ${escapeExpressString(data.region)}"), Text("Snapshot: ${escapeExpressString(data.checkedAt)} • ${data.degradedCount} degraded/critical", variant="caption")])], align="center"))`,
    'sep = Divider("horizontal")',
  ];

  for (const { rowVar, cards } of rowPairs) {
    lines.push(`${rowVar} = Row([${cards.map((c) => `${c.id}_card`).join(', ')}], align="stretch")`);
    for (const { id, svc } of cards) {
      const label = svc.status.toUpperCase();
      lines.push(
        `${id}_card = Card(Column([Row([Icon("${statusIcon(svc.status)}"), Text("**${escapeExpressString(svc.name)}** — ${label}")], align="center"), Text("p95: **${svc.p95LatencyMs} ms** • Errors: **${svc.errorRatePct}%** • Uptime: **${svc.uptimePct}%**"), Text("Throughput: ${svc.rps} req/s • Last deploy: ${escapeExpressString(svc.lastDeploy)}", variant="caption")]), weight=1)`,
      );
    }
  }

  lines.push('</a2ui>');
  return lines.join('\n');
}

function buildIncidentExpress(incident: IncidentReport): string {
  const timelineVars = incident.timeline.map((_, idx) => `tl_${idx}_card`);
  const endpointVars = incident.affectedEndpoints.map((_, idx) => `ep_${idx}_card`);
  const checkVars = incident.recommendedChecks.map((_, idx) => `chk_${idx}_card`);

  const lines: string[] = [
    `Active **${incident.severity}** incident **${incident.id}** on \`${incident.service}\`. Use the tabs below to inspect the timeline, affected routes, and next diagnostic checks.`,
    '',
    '<a2ui>',
    'root = Column([banner_card, triage_tabs])',
    `banner_card = Card(Column([Row([Icon("error"), Column([Text("### ${escapeExpressString(incident.id)}: ${escapeExpressString(incident.title)}"), Text("${escapeExpressString(incident.severity)} • Status: ${escapeExpressString(incident.status)} • Commander: ${escapeExpressString(incident.commander)}", variant="caption")])], align="center"), Divider("horizontal"), Text("**Impact:** ${escapeExpressString(incident.impactSummary)}"), Text("**Suspected root cause:** ${escapeExpressString(incident.suspectedRootCause)}")]))`,
    'triage_tabs = Tabs([{title: "Timeline", child: timeline_panel}, {title: "Affected Endpoints", child: endpoints_panel}, {title: "Diagnostic Checks", child: checks_panel}])',
    `timeline_panel = Column([${timelineVars.join(', ')}])`,
  ];

  incident.timeline.forEach((entry, idx) => {
    lines.push(
      `tl_${idx}_card = Card(Column([Text("**${escapeExpressString(entry.timestamp)}** — ${escapeExpressString(entry.actor)}", variant="caption"), Text("${escapeExpressString(entry.summary)}")]))`,
    );
  });

  lines.push(`endpoints_panel = Column([${endpointVars.join(', ')}])`);
  incident.affectedEndpoints.forEach((ep, idx) => {
    lines.push(
      `ep_${idx}_card = Card(Column([Text("**${escapeExpressString(ep.route)}**"), Text("Errors: **${ep.errorRatePct}%** • p95: **${ep.p95LatencyMs} ms** • ${escapeExpressString(ep.statusCode)}", variant="caption")]))`,
    );
  });

  lines.push(`checks_panel = Column([${checkVars.join(', ')}])`);
  incident.recommendedChecks.forEach((check, idx) => {
    lines.push(
      `chk_${idx}_card = Card(Row([Icon("info"), Text("${escapeExpressString(check)}")], align="center"))`,
    );
  });

  lines.push('</a2ui>');
  return lines.join('\n');
}

function delay(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/**
 * Deterministic streaming BaseLlm used when no Gemini/Vertex credentials are set.
 * Runs inside the exact same ADK LlmAgent + FunctionTool + @a2ui/agent pipeline
 * so local demos work out of the box without altering any runtime code path.
 */
export class DemoOpsLlm extends BaseLlm {
  static readonly supportedModels = [/^demo-ops-llm$/];
  private readonly chunkDelayMs: number;

  constructor(chunkDelayMs = Number(process.env.DEMO_STREAM_DELAY_MS ?? 65)) {
    super({ model: 'demo-ops-llm' });
    this.chunkDelayMs = Number.isFinite(chunkDelayMs) ? chunkDelayMs : 65;
  }

  async *generateContentAsync(
    llmRequest: LlmRequest,
    stream = false,
  ): AsyncGenerator<LlmResponse, void> {
    const contents = llmRequest.contents ?? [];

    let latestToolName: string | undefined;
    let latestToolResponse: unknown;
    let latestUserText = '';

    for (const content of contents) {
      for (const part of content.parts ?? []) {
        if (part.functionResponse?.name) {
          latestToolName = part.functionResponse.name;
          latestToolResponse = part.functionResponse.response;
        } else if (content.role === 'user' && part.text) {
          latestUserText = part.text;
        }
      }
    }

    // Turn 1: choose which Cloud Ops tool to invoke based on user intent.
    if (!latestToolName) {
      const normalized = latestUserText.toLowerCase();
      const wantsIncident =
        normalized.includes('incident') ||
        normalized.includes('payment') ||
        normalized.includes('outage') ||
        normalized.includes('error') ||
        normalized.includes('triage');

      const functionCall = wantsIncident
        ? {
            id: 'demo_call_incident',
            name: 'get_incident_details',
            args: { query: latestUserText },
          }
        : {
            id: 'demo_call_health',
            name: 'get_service_health',
            args: {},
          };

      yield {
        partial: false,
        turnComplete: true,
        content: {
          role: 'model',
          parts: [{ functionCall }],
        },
      };
      return;
    }

    // Turn 2: stream A2UI Express DSL line-by-line so components render progressively.
    const fullText =
      latestToolName === 'get_incident_details'
        ? buildIncidentExpress(latestToolResponse as IncidentReport)
        : buildHealthExpress(latestToolResponse as HealthToolPayload);

    if (stream) {
      const lines = fullText.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]! + (i + 1 < lines.length ? '\n' : '');
        yield {
          partial: true,
          content: {
            role: 'model',
            parts: [{ text: line }],
          },
        };
        await delay(this.chunkDelayMs);
      }
    }

    yield {
      partial: false,
      turnComplete: true,
      content: {
        role: 'model',
        parts: [{ text: fullText }],
      },
    };
  }

  async connect(): Promise<BaseLlmConnection> {
    throw new Error('Live bidirectional connections are not used in Episode 1.');
  }
}
