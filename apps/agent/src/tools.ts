import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { queryIncident, queryMitigationService, queryServiceHealth } from './data/ops-data.js';

export const getServiceHealthTool = new FunctionTool({
  name: 'get_service_health',
  description:
    'Returns real-time health metrics (status, p95 latency, error rate, uptime, RPS, replicas, last deploy) for production services.',
  parameters: z.object({
    serviceName: z
      .string()
      .optional()
      .describe('Optional service name filter (e.g. "payments-worker"). Omit to inspect all services.'),
  }),
  execute: ({ serviceName }) => {
    const services = queryServiceHealth(serviceName);
    const degradedCount = services.filter((s) => s.status !== 'healthy').length;
    return {
      environment: 'production',
      region: 'europe-west1',
      checkedAt: '2026-12-18T17:00:00Z',
      degradedCount,
      services,
    };
  },
});

export const getIncidentDetailsTool = new FunctionTool({
  name: 'get_incident_details',
  description:
    'Returns the active incident report including severity, root cause hypothesis, timeline, affected endpoints, and diagnostic checks.',
  parameters: z.object({
    query: z
      .string()
      .optional()
      .describe('Optional incident ID or service name (e.g. "payment" or "INC-4821").'),
  }),
  execute: ({ query }) => {
    return queryIncident(query);
  },
});

export const getMitigationPlanTool = new FunctionTool({
  name: 'get_mitigation_plan',
  description:
    'Returns the current state and scaling bounds for a degraded service so the operator can submit a mitigation action.',
  parameters: z.object({
    serviceName: z
      .string()
      .optional()
      .describe('Target service to mitigate (defaults to "payments-worker").'),
  }),
  execute: ({ serviceName }) => {
    const target = queryMitigationService(serviceName ?? 'payments-worker');
    if (!target) return { error: 'No incident found for this service.' };
    return {
      service: target,
      suggestedReplicas: Math.max(6, target.replicas + 4),
      minReplicas: 1,
      maxReplicas: 20,
      defaultReason: 'Scale payments-worker pool to absorb webhook backlog during INC-4821',
    };
  },
});
