import type { AgentToRendererMessage } from '@a2ui/agent';
import { OPS_CATALOG_ID } from '@a2ui-ops/catalog';
import type { ServiceHealth } from './data/ops-data.js';

/**
 * Pre-structured A2UI v1.0 surface skeleton for the 4-service production health grid.
 * In template mode, the server sends this validated structure immediately (sub-5ms TTFC)
 * and populates live metrics via updateDataModel only.
 */
export function buildHealthTemplateSkeleton(surfaceId = 'main'): AgentToRendererMessage[] {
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

  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId,
        catalogId: OPS_CATALOG_ID,
        sendDataModel: true,
        components: [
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
        ],
      },
    } as AgentToRendererMessage,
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
