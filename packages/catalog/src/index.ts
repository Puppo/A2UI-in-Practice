import { Catalog, CommonSchemas, type ComponentApi } from '@a2ui/web_core/v1_0';
import {
  A2uiColumn,
  A2uiDivider,
  A2uiRow,
  A2uiTabs,
  A2uiText,
  BASIC_FUNCTIONS,
} from '@a2ui/web_core/catalogs/basic/v1';
import { z } from 'zod';

export const OPS_CATALOG_ID = 'https://delpuppo.net/a2ui/cloud-ops/v1/catalog.json';

export type UserRole = 'viewer' | 'operator';

export const ROLE_ALLOWED_COMPONENTS: Record<UserRole, string[]> = {
  viewer: ['Column', 'Row', 'Tabs', 'Text', 'Divider', 'StatusCard', 'MetricTable'],
  operator: ['Column', 'Row', 'Tabs', 'Text', 'Divider', 'StatusCard', 'MetricTable', 'ActionForm'],
};

export function parseUserRole(raw: unknown): UserRole {
  return raw === 'operator' ? 'operator' : 'viewer';
}

export const StatusCardApi = {
  name: 'StatusCard',
  schema: z.object({
    serviceName: CommonSchemas.DynamicString,
    region: CommonSchemas.DynamicString,
    status: CommonSchemas.DynamicString,
    p95LatencyMs: CommonSchemas.DynamicNumber,
    errorRatePct: CommonSchemas.DynamicNumber,
    uptimePct: CommonSchemas.DynamicNumber,
    rps: CommonSchemas.DynamicNumber,
    replicas: CommonSchemas.DynamicNumber,
    lastDeploy: CommonSchemas.DynamicString,
    weight: z.number().optional(),
  }),
} satisfies ComponentApi;

export const MetricTableApi = {
  name: 'MetricTable',
  schema: z.object({
    title: CommonSchemas.DynamicString,
    rows: CommonSchemas.DynamicValue,
    filterPlaceholder: CommonSchemas.DynamicString.optional(),
    weight: z.number().optional(),
  }),
} satisfies ComponentApi;

export const ActionFormApi = {
  name: 'ActionForm',
  schema: z.object({
    title: CommonSchemas.DynamicString,
    serviceName: CommonSchemas.DynamicString,
    actionLabel: CommonSchemas.DynamicString,
    replicas: CommonSchemas.DynamicNumber,
    reason: CommonSchemas.DynamicString,
    statusText: CommonSchemas.DynamicString.optional(),
    resultMessage: CommonSchemas.DynamicString.optional(),
    minReplicas: z.number().optional(),
    maxReplicas: z.number().optional(),
    onSubmit: CommonSchemas.Action,
    weight: z.number().optional(),
  }),
} satisfies ComponentApi;

export const OPS_LAYOUT_COMPONENTS = [
  A2uiColumn,
  A2uiRow,
  A2uiTabs,
  A2uiText,
  A2uiDivider,
];

export const OPS_CUSTOM_COMPONENT_APIS = [StatusCardApi, MetricTableApi, ActionFormApi];

export const opsSchemaCatalog = new Catalog(
  OPS_CATALOG_ID,
  '1.0',
  [...OPS_LAYOUT_COMPONENTS, ...OPS_CUSTOM_COMPONENT_APIS],
  BASIC_FUNCTIONS,
);

/**
 * Pure JSON Schema catalog document consumed by @a2ui/agent on the server.
 * Exporting the serialized JSON keeps the agent independent of React and Zod v3.
 */
export const opsCatalogDocument: Record<string, unknown> = opsSchemaCatalog.toJson() as Record<
  string,
  unknown
>;

export interface MetricTableRow {
  route: string;
  errorRatePct: number;
  p95LatencyMs: number;
  statusCode: string;
}

export interface MitigationSubmission {
  service: string;
  replicas: number;
  reason: string;
}

export const MitigationSubmissionSchema = z.object({
  service: z.string().min(1, 'Service name is required.'),
  replicas: z
    .number()
    .int('Replica count must be a whole number.')
    .min(1, 'Replica count must be at least 1.')
    .max(20, 'Replica count cannot exceed 20.'),
  reason: z.string().trim().min(8, 'Provide a mitigation reason of at least 8 characters.'),
});
