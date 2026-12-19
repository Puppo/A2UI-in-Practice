import { Catalog } from '@a2ui/web_core/v1_0';
import { BASIC_FUNCTIONS } from '@a2ui/web_core/catalogs/basic/v1';
import type { ReactCatalogComponent } from '@a2ui/react';
import { OPS_CATALOG_ID, OPS_LAYOUT_COMPONENTS } from '@a2ui-ops/catalog';
import { ActionForm } from './ActionForm';
import { MetricTable } from './MetricTable';
import { StatusCard } from './StatusCard';

export const opsCatalog = new Catalog<ReactCatalogComponent>(
  OPS_CATALOG_ID,
  '1.0',
  [...OPS_LAYOUT_COMPONENTS, StatusCard, MetricTable, ActionForm],
  BASIC_FUNCTIONS,
);
