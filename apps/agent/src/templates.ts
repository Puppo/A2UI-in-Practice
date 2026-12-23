import type { AgentToRendererMessage } from '@a2ui/agent';
import {
  OPS_CATALOG_ID,
  OPS_LAYOUT_COMPONENTS,
  OPS_CUSTOM_COMPONENT_APIS,
  ROLE_ALLOWED_COMPONENTS,
  type UserRole,
} from '@a2ui-ops/catalog';
import type { ServiceHealth } from './data/ops-data.js';

/**
 * Pre-structured A2UI v1.0 surface skeleton for the 4-service production health grid.
 * In template mode, the server sends this validated structure immediately
 * and populates live metrics via updateDataModel only.
 */
export function buildHealthTemplateSkeleton(role: UserRole, surfaceId = 'main'): AgentToRendererMessage[] {
  const serviceCards = [0, 1, 2, 3].map((idx) => ({
    id: `svc_${idx}_card`,
    component: 'StatusCard',
    serviceName: { '@path': `/services/${idx}/name` },
    region: { '@path': `/services/${idx}/region` },
    status: { '@path': `/services/${idx}/status` },
    p95LatencyMs: { '@path': `/services/${idx}/p95LatencyMs` },
    errorRatePct: { '@path': `/services/${idx}/errorRatePct` },
    uptimePct: { '@path': `/services/${idx}/uptimePct` },
    rps: { '@path': `/services/${idx}/rps` },
    replicas: { '@path': `/services/${idx}/replicas` },
    lastDeploy: { '@path': `/services/${idx}/lastDeploy` },
    weight: 1,
  }));

  const components = [
    {
      id: 'root',
      component: 'Column',
      children: ['header_title', 'header_meta', 'sep', 'grid_row_0', 'grid_row_1'],
    },
    {
      id: 'header_title',
      component: 'Text',
      text: { '@path': '/summary/title' },
    },
    {
      id: 'header_meta',
      component: 'Text',
      text: { '@path': '/summary/meta' },
      variant: 'caption',
    },
    { id: 'sep', component: 'Divider', axis: 'horizontal' },
    {
      id: 'grid_row_0',
      component: 'Row',
      children: ['svc_0_card', 'svc_1_card'],
      align: 'stretch',
    },
    {
      id: 'grid_row_1',
      component: 'Row',
      children: ['svc_2_card', 'svc_3_card'],
      align: 'stretch',
    },
    ...serviceCards,
  ];
  const catalog = [...OPS_LAYOUT_COMPONENTS, ...OPS_CUSTOM_COMPONENT_APIS];
  for (const { id, component, ...props } of components) {
    const api = catalog.find((entry) => entry.name === component);
    if (!api || !ROLE_ALLOWED_COMPONENTS[role].includes(component)) {
      throw new Error(`Unsupported template component: ${component}`);
    }
    api.schema.parse(props);
  }

  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId,
        catalogId: OPS_CATALOG_ID,
        sendDataModel: true,
        components,
      },
    },
  ];
}

export function buildHealthDataModelPatch(
  services: ServiceHealth[],
  surfaceId = 'main',
): AgentToRendererMessage[] {
  const degradedCount = services.filter((s) => s.status !== 'healthy').length;
  return [
    {
      version: '1.0',
      updateDataModel: {
        surfaceId,
        path: '/summary',
        value: {
          title: '### Production Service Health (europe-west1)',
          meta: `Template snapshot • ${degradedCount} degraded/critical`,
        },
      },
    },
    ...services.slice(0, 4).map(
      (svc, idx): AgentToRendererMessage => ({
        version: '1.0',
        updateDataModel: {
          surfaceId,
          path: `/services/${idx}`,
          value: svc,
        },
      }),
    ),
  ];
}
