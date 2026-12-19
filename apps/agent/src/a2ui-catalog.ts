import {
  A2uiGenerator,
  CatalogConfig,
  InMemoryCatalogProvider,
  readRendererCapabilities,
  type A2uiRequestProcessor,
} from '@a2ui/agent';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';

export const BASIC_CATALOG_ID = basicCatalog.id;

const loadedBasicCatalog = new InMemoryCatalogProvider(basicCatalog.toJson()).load();

export const a2uiGenerator = new A2uiGenerator([new CatalogConfig(loadedBasicCatalog)]);

/**
 * Negotiates an A2UI v1.0 processor from client transport metadata.
 * Falls back to the Basic Catalog capabilities when no metadata header is supplied
 * (for example, direct curl checks against the endpoint).
 */
export function createA2uiProcessor(metadata?: unknown): A2uiRequestProcessor {
  const negotiated = readRendererCapabilities(metadata, '1.0');
  const capabilities = negotiated ?? {
    '1.0': {
      supportedCatalogIds: [BASIC_CATALOG_ID],
    },
  };
  return a2uiGenerator.createProcessor(capabilities);
}
