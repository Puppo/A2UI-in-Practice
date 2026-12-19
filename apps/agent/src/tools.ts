import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { queryIncident, queryServiceHealth } from './data/ops-data.js';

export const getServiceHealthTool = new FunctionTool({
  name: 'get_service_health',
  description:
    'Returns real-time health metrics (status, p95 latency, error rate, uptime, RPS, last deploy) for production services.',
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
