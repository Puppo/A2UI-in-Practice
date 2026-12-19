import {
  A2uiGenerator,
  CatalogConfig,
  ComponentPruningTransformer,
  InMemoryCatalogProvider,
  readRendererCapabilities,
  type A2uiRequestProcessor,
} from '@a2ui/agent';
import {
  OPS_CATALOG_ID,
  opsCatalogDocument,
  ROLE_ALLOWED_COMPONENTS,
  type UserRole,
} from '@a2ui-ops/catalog';

export { OPS_CATALOG_ID };

const loadedOpsCatalog = new InMemoryCatalogProvider(opsCatalogDocument).load();

const generatorsByRole: Record<UserRole, A2uiGenerator> = {
  viewer: new A2uiGenerator([
    new CatalogConfig(loadedOpsCatalog, [
      new ComponentPruningTransformer(ROLE_ALLOWED_COMPONENTS.viewer),
    ]),
  ]),
  operator: new A2uiGenerator([
    new CatalogConfig(loadedOpsCatalog, [
      new ComponentPruningTransformer(ROLE_ALLOWED_COMPONENTS.operator),
    ]),
  ]),
};

/**
 * Negotiates a role-scoped A2UI v1.0 processor.
 * For `viewer`, ActionForm is stripped from the catalog via ComponentPruningTransformer,
 * so it never enters the system prompt and is rejected if the model tries to emit it.
 */
export function createA2uiProcessor(
  metadata?: unknown,
  role: UserRole = 'viewer',
): A2uiRequestProcessor {
  const negotiated = readRendererCapabilities(metadata, '1.0');
  const capabilities = negotiated ?? {
    '1.0': {
      supportedCatalogIds: [OPS_CATALOG_ID],
    },
  };
  return generatorsByRole[role].createProcessor(capabilities);
}
