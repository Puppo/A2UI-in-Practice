export type ServiceStatus = 'healthy' | 'degraded' | 'critical';

export interface ServiceHealth {
  name: string;
  region: string;
  status: ServiceStatus;
  p95LatencyMs: number;
  errorRatePct: number;
  uptimePct: number;
  rps: number;
  lastDeploy: string;
}

export interface IncidentTimelineEntry {
  timestamp: string;
  actor: string;
  summary: string;
}

export interface AffectedEndpoint {
  route: string;
  errorRatePct: number;
  p95LatencyMs: number;
  statusCode: string;
}

export interface IncidentReport {
  id: string;
  title: string;
  service: string;
  severity: 'SEV-1' | 'SEV-2';
  status: 'investigating' | 'mitigating';
  startedAt: string;
  commander: string;
  impactSummary: string;
  suspectedRootCause: string;
  timeline: IncidentTimelineEntry[];
  affectedEndpoints: AffectedEndpoint[];
  recommendedChecks: string[];
}

export const PRODUCTION_SERVICES: ServiceHealth[] = [
  {
    name: 'api-gateway',
    region: 'europe-west1',
    status: 'healthy',
    p95LatencyMs: 42,
    errorRatePct: 0.04,
    uptimePct: 99.99,
    rps: 1840,
    lastDeploy: '2026-12-18T11:20:00Z',
  },
  {
    name: 'checkout-service',
    region: 'europe-west1',
    status: 'degraded',
    p95LatencyMs: 610,
    errorRatePct: 2.35,
    uptimePct: 99.71,
    rps: 420,
    lastDeploy: '2026-12-18T16:05:00Z',
  },
  {
    name: 'payments-worker',
    region: 'europe-west1',
    status: 'critical',
    p95LatencyMs: 2480,
    errorRatePct: 14.8,
    uptimePct: 98.92,
    rps: 195,
    lastDeploy: '2026-12-18T16:40:00Z',
  },
  {
    name: 'inventory-db',
    region: 'europe-west1',
    status: 'healthy',
    p95LatencyMs: 18,
    errorRatePct: 0.01,
    uptimePct: 100.0,
    rps: 3120,
    lastDeploy: '2026-12-15T08:00:00Z',
  },
];

export const ACTIVE_INCIDENTS: IncidentReport[] = [
  {
    id: 'INC-4821',
    title: 'Payment authorization timeouts in europe-west1',
    service: 'payments-worker',
    severity: 'SEV-1',
    status: 'investigating',
    startedAt: '2026-12-18T16:44:00Z',
    commander: 'Elena Rossi (Payments SRE)',
    impactSummary:
      '14.8% of card capture requests are timing out after 2.4s, causing checkout-service retries to queue up.',
    suspectedRootCause:
      'Release v2.18.4 raised webhook verification concurrency without increasing the Postgres connection pool (max 25 connections saturated at 100%).',
    timeline: [
      {
        timestamp: '16:40 UTC',
        actor: 'deploy-bot',
        summary: 'Rolled out payments-worker v2.18.4 to 100% traffic in europe-west1.',
      },
      {
        timestamp: '16:44 UTC',
        actor: 'alertmanager',
        summary: 'Fired HighErrorRate on payments-worker (>5% 5xx for 3 minutes).',
      },
      {
        timestamp: '16:48 UTC',
        actor: 'elena.rossi',
        summary: 'Declared SEV-1 (INC-4821); correlated spike with pg_pool_waiting_clients=84.',
      },
      {
        timestamp: '16:53 UTC',
        actor: 'alertmanager',
        summary: 'Cascading latency alert triggered on checkout-service (p95 jumped from 120ms to 610ms).',
      },
    ],
    affectedEndpoints: [
      {
        route: 'POST /v1/payments/authorize',
        errorRatePct: 14.8,
        p95LatencyMs: 2480,
        statusCode: '504 Gateway Timeout',
      },
      {
        route: 'POST /v1/payments/webhooks/psp',
        errorRatePct: 9.2,
        p95LatencyMs: 1920,
        statusCode: '503 Pool Exhausted',
      },
      {
        route: 'POST /v1/checkout/complete',
        errorRatePct: 2.35,
        p95LatencyMs: 610,
        statusCode: '502 Upstream Timeout',
      },
    ],
    recommendedChecks: [
      'Compare pg_stat_activity lock waits against payments-worker v2.18.3 baseline.',
      'Verify whether canary rollback to v2.18.3 drains pg_pool_waiting_clients below 5.',
      'Check dead-letter queue depth for failed PSP webhook retries before scaling replicas.',
    ],
  },
];

export function queryServiceHealth(serviceName?: string): ServiceHealth[] {
  if (!serviceName) {
    return PRODUCTION_SERVICES;
  }
  const needle = serviceName.toLowerCase();
  const matched = PRODUCTION_SERVICES.filter((svc) => svc.name.toLowerCase().includes(needle));
  return matched.length > 0 ? matched : PRODUCTION_SERVICES;
}

export function queryIncident(query?: string): IncidentReport {
  if (!query) {
    return ACTIVE_INCIDENTS[0]!;
  }
  const needle = query.toLowerCase();
  return (
    ACTIVE_INCIDENTS.find(
      (inc) =>
        inc.id.toLowerCase().includes(needle) ||
        inc.service.toLowerCase().includes(needle) ||
        inc.title.toLowerCase().includes(needle),
    ) ?? ACTIVE_INCIDENTS[0]!
  );
}
