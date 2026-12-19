import {
  A2uiGenerator,
  CatalogConfig,
  InMemoryCatalogProvider,
  readRendererCapabilities,
  type A2uiRequestProcessor,
} from '@a2ui/agent';
import { OPS_CATALOG_ID, opsCatalogDocument } from '@a2ui-ops/catalog';

export { OPS_CATALOG_ID };

const loadedOpsCatalog = new InMemoryCatalogProvider(opsCatalogDocument).load();

export const a2uiGenerator = new A2uiGenerator([new CatalogConfig(loadedOpsCatalog)]);

/**
 * Negotiates an A2UI v1.0 processor against our custom Cloud Ops catalog.
 * Falls back to the custom catalog when metadata is omitted (for example, curl checks).
 */
export function createA2uiProcessor(metadata?: unknown): A2uiRequestProcessor {
  const negotiated = readRendererCapabilities(metadata, '1.0');
  const capabilities = negotiated ?? {
    '1.0': {
      supportedCatalogIds: [OPS_CATALOG_ID],
    },
  };
  return a2uiGenerator.createProcessor(capabilities);
}
