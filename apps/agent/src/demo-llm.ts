import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk';
import type { UserRole } from '@a2ui-ops/catalog';
import type { IncidentReport, ServiceHealth } from './data/ops-data.js';

interface HealthToolPayload {
  environment: string;
  region: string;
  checkedAt: string;
  degradedCount: number;
  services: ServiceHealth[];
}

interface MitigationToolPayload {
  service: ServiceHealth;
  suggestedReplicas: number;
  minReplicas: number;
  maxReplicas: number;
  defaultReason: string;
}

function escapeExpressString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function toExpressObject(record: Record<string, string | number>): string {
  const entries = Object.entries(record).map(([key, val]) =>
    typeof val === 'number' ? `${key}: ${val}` : `${key}: "${escapeExpressString(val)}"`,
  );
  return `{${entries.join(', ')}}`;
}

/**
 * Emits top-down A2UI Express using our custom StatusCard component with
 * structure/data separation via JSON Pointers ($/services/N/...).
 */
function buildHealthExpress(data: HealthToolPayload): string {
  const rowVars: string[] = [];
  const rowPairs: Array<{ rowVar: string; indices: number[] }> = [];

  for (let i = 0; i < data.services.length; i += 2) {
    const rowVar = `grid_row_${i / 2}`;
    rowVars.push(rowVar);
    const indices = [i];
    if (i + 1 < data.services.length) indices.push(i + 1);
    rowPairs.push({ rowVar, indices });
  }

  const lines: string[] = [
    `Checked ${data.environment} (${data.region}): ${data.degradedCount} of ${data.services.length} services need attention.`,
    '',
    '<a2ui>',
    `root = Column([header_title, header_meta, sep, ${rowVars.join(', ')}])`,
    `header_title = Text("### Production Service Health (${escapeExpressString(data.region)})")`,
    `header_meta = Text("Snapshot: ${escapeExpressString(data.checkedAt)} • ${data.degradedCount} degraded/critical", variant="caption")`,
    'sep = Divider("horizontal")',
  ];

  for (const { rowVar, indices } of rowPairs) {
    lines.push(`${rowVar} = Row([${indices.map((idx) => `svc_${idx}_card`).join(', ')}], align="stretch")`);
    for (const idx of indices) {
      lines.push(
        `svc_${idx}_card = StatusCard(serviceName=$/services/${idx}/name, region=$/services/${idx}/region, status=$/services/${idx}/status, p95LatencyMs=$/services/${idx}/p95LatencyMs, errorRatePct=$/services/${idx}/errorRatePct, uptimePct=$/services/${idx}/uptimePct, rps=$/services/${idx}/rps, replicas=$/services/${idx}/replicas, lastDeploy=$/services/${idx}/lastDeploy, weight=1)`,
      );
    }
  }

  data.services.forEach((svc, idx) => {
    lines.push(
      `$/services/${idx} = ${toExpressObject({
        name: svc.name,
        region: svc.region,
        status: svc.status,
        p95LatencyMs: svc.p95LatencyMs,
        errorRatePct: svc.errorRatePct,
        uptimePct: svc.uptimePct,
        rps: svc.rps,
        replicas: svc.replicas,
        lastDeploy: svc.lastDeploy,
      })}`,
    );
  });

  lines.push('</a2ui>');
  return lines.join('\n');
}

/**
 * Emits a filterable MetricTable backed by $/incident/endpoints plus
 * Tabs separating Affected Endpoints, Timeline, and Diagnostic Checks.
 */
function buildIncidentExpress(incident: IncidentReport): string {
  const timelineVars = incident.timeline.map((_, idx) => `tl_${idx}_item`);
  const checkVars = incident.recommendedChecks.map((_, idx) => `chk_${idx}_item`);

  const endpointList = incident.affectedEndpoints
    .map((ep) =>
      toExpressObject({
        route: ep.route,
        errorRatePct: ep.errorRatePct,
        p95LatencyMs: ep.p95LatencyMs,
        statusCode: ep.statusCode,
      }),
    )
    .join(', ');

  const lines: string[] = [
    `Active ${incident.severity} incident ${incident.id} on ${incident.service}. Filter affected endpoints or switch tabs below to inspect timeline and checks.`,
    '',
    '<a2ui>',
    'root = Column([incident_title, incident_meta, incident_impact, incident_cause, sep, triage_tabs])',
    `incident_title = Text("### ${escapeExpressString(incident.id)}: ${escapeExpressString(incident.title)}")`,
    `incident_meta = Text("${escapeExpressString(incident.severity)} • Status: ${escapeExpressString(incident.status)} • Commander: ${escapeExpressString(incident.commander)}", variant="caption")`,
    `incident_impact = Text("**Impact:** ${escapeExpressString(incident.impactSummary)}")`,
    `incident_cause = Text("**Suspected root cause:** ${escapeExpressString(incident.suspectedRootCause)}")`,
    'sep = Divider("horizontal")',
    'triage_tabs = Tabs([{title: "Affected Endpoints", child: endpoints_table}, {title: "Timeline", child: timeline_panel}, {title: "Diagnostic Checks", child: checks_panel}])',
    'endpoints_table = MetricTable(title=$/incident/tableTitle, rows=$/incident/endpoints, filterPlaceholder="Filter by route or HTTP status...")',
    `timeline_panel = Column([${timelineVars.join(', ')}])`,
  ];

  incident.timeline.forEach((entry, idx) => {
    lines.push(
      `tl_${idx}_item = Column([Text("${escapeExpressString(entry.timestamp)} — ${escapeExpressString(entry.actor)}", variant="caption"), Text("${escapeExpressString(entry.summary)}")])`,
    );
  });

  lines.push(`checks_panel = Column([${checkVars.join(', ')}])`);
  incident.recommendedChecks.forEach((check, idx) => {
    lines.push(`chk_${idx}_item = Text("- ${escapeExpressString(check)}")`);
  });

  lines.push(
    `$/incident/tableTitle = "Affected Endpoints (${escapeExpressString(incident.id)})"`,
    `$/incident/endpoints = [${endpointList}]`,
    '</a2ui>',
  );

  return lines.join('\n');
}

/**
 * Emits a live StatusCard paired with ActionForm bound two-way to $/mitigation/*.
 * Submitting ActionForm sends the synced Data Model and receives ONLY updateDataModel patches.
 */
function buildMitigationExpress(plan: MitigationToolPayload, role: UserRole): string {
  const svc = plan.service;

  if (role !== 'operator') {
    const lines: string[] = [
      `Read-only view for ${svc.name}: scaling controls require the operator role.`,
      '',
      '<a2ui>',
      'root = Column([target_card, sep, role_notice])',
      'target_card = StatusCard(serviceName=$/targetService/name, region=$/targetService/region, status=$/targetService/status, p95LatencyMs=$/targetService/p95LatencyMs, errorRatePct=$/targetService/errorRatePct, uptimePct=$/targetService/uptimePct, rps=$/targetService/rps, replicas=$/targetService/replicas, lastDeploy=$/targetService/lastDeploy)',
      'sep = Divider("horizontal")',
      'role_notice = Text("**Read-only access (`viewer`):** `ActionForm` was pruned from your catalog by the server. Switch to the `operator` role to apply scaling mitigations.")',
      `$/targetService = ${toExpressObject({
        name: svc.name,
        region: svc.region,
        status: svc.status,
        p95LatencyMs: svc.p95LatencyMs,
        errorRatePct: svc.errorRatePct,
        uptimePct: svc.uptimePct,
        rps: svc.rps,
        replicas: svc.replicas,
        lastDeploy: svc.lastDeploy,
      })}`,
      '</a2ui>',
    ];
    return lines.join('\n');
  }

  const lines: string[] = [
    `Ready to mitigate ${svc.name}. Adjust replicas and provide a reason below; validation runs locally before syncing state to the agent.`,
    '',
    '<a2ui>',
    'root = Column([target_card, sep, mitigation_form])',
    'target_card = StatusCard(serviceName=$/targetService/name, region=$/targetService/region, status=$/targetService/status, p95LatencyMs=$/targetService/p95LatencyMs, errorRatePct=$/targetService/errorRatePct, uptimePct=$/targetService/uptimePct, rps=$/targetService/rps, replicas=$/targetService/replicas, lastDeploy=$/targetService/lastDeploy)',
    'sep = Divider("horizontal")',
    `mitigation_form = ActionForm(title=$/mitigation/title, serviceName=$/mitigation/service, actionLabel="Apply Scaling Mitigation", replicas=$/mitigation/replicas, reason=$/mitigation/reason, statusText=$/mitigation/statusText, resultMessage=$/mitigation/result, minReplicas=${plan.minReplicas}, maxReplicas=${plan.maxReplicas}, onSubmit=Event("mitigate_service", {service: $/mitigation/service, replicas: $/mitigation/replicas, reason: $/mitigation/reason}))`,
    `$/targetService = ${toExpressObject({
      name: svc.name,
      region: svc.region,
      status: svc.status,
      p95LatencyMs: svc.p95LatencyMs,
      errorRatePct: svc.errorRatePct,
      uptimePct: svc.uptimePct,
      rps: svc.rps,
      replicas: svc.replicas,
      lastDeploy: svc.lastDeploy,
    })}`,
    `$/mitigation = ${toExpressObject({
      title: `Scale ${svc.name}`,
      service: svc.name,
      replicas: plan.suggestedReplicas,
      reason: plan.defaultReason,
      statusText: 'Awaiting operator confirmation',
      result: '',
    })}`,
    '</a2ui>',
  ];

  return lines.join('\n');
}

function delay(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export class DemoOpsLlm extends BaseLlm {
  static readonly supportedModels = [/^demo-ops-llm$/];
  private readonly chunkDelayMs: number;
  private readonly role: UserRole;

  constructor(
    role: UserRole = 'viewer',
    chunkDelayMs = Number(process.env.DEMO_STREAM_DELAY_MS ?? 45),
  ) {
    super({ model: 'demo-ops-llm' });
    this.role = role;
    this.chunkDelayMs = Number.isFinite(chunkDelayMs) ? chunkDelayMs : 45;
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

    if (!latestToolName) {
      const normalized = latestUserText.toLowerCase();

      // Deterministic fault-injection hooks for verifying retry recovery and graceful fallback.
      if (normalized.includes('persistent malformed')) {
        const invalid =
          'Attempted to compose UI.\n\n<a2ui>\nroot = NonExistentChaosWidget(html="<script>boom()</script>")\n</a2ui>';
        yield { partial: false, turnComplete: true, content: { role: 'model', parts: [{ text: invalid }] } };
        return;
      }
      if (normalized.includes('recoverable malformed')) {
        if (!latestUserText.startsWith('SELF_CORRECTION_RETRY:')) {
          const invalid =
            'Checking production state.\n\n<a2ui>\nroot = BrokenStatusBanner(severity="high")\n</a2ui>';
          yield { partial: false, turnComplete: true, content: { role: 'model', parts: [{ text: invalid }] } };
          return;
        }
      }

      const originalRequestMatch = latestUserText.match(/Original request: "([^"]+)"/);
      const intentText = (originalRequestMatch?.[1] ?? latestUserText).toLowerCase();

      const wantsMitigation =
        intentText.includes('mitigate') ||
        intentText.includes('scale') ||
        intentText.includes('replica') ||
        intentText.includes('remediate');
      const wantsIncident =
        intentText.includes('incident') ||
        intentText.includes('payment') ||
        intentText.includes('outage') ||
        intentText.includes('error') ||
        intentText.includes('triage');

      const functionCall = wantsMitigation
        ? {
            id: 'demo_call_mitigation',
            name: 'get_mitigation_plan',
            args: { serviceName: 'payments-worker' },
          }
        : wantsIncident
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

    const fullText =
      latestToolName === 'get_mitigation_plan'
        ? buildMitigationExpress(latestToolResponse as MitigationToolPayload, this.role)
        : latestToolName === 'get_incident_details'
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
    throw new Error('Live bidirectional connections are not used in Episode 2.');
  }
}
