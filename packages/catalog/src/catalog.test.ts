import { describe, expect, it } from 'vitest';
import {
  MitigationSubmissionSchema,
  OPS_CATALOG_ID,
  opsCatalogDocument,
  parseUserRole,
  ROLE_ALLOWED_COMPONENTS,
} from './index.js';

describe('@a2ui-ops/catalog contract', () => {
  it('exposes the Cloud Ops v1.0 catalog ID and all three custom components', () => {
    expect(OPS_CATALOG_ID).toBe('https://delpuppo.net/a2ui/cloud-ops/v1/catalog.json');
    const components = opsCatalogDocument.components as Record<string, unknown>;
    expect(Object.keys(components)).toEqual(
      expect.arrayContaining([
        'Column',
        'Row',
        'Tabs',
        'Text',
        'Divider',
        'StatusCard',
        'MetricTable',
        'ActionForm',
      ]),
    );
    // Basic Catalog Card/Icon are intentionally omitted so custom components are enforced.
    expect(components).not.toHaveProperty('Card');
    expect(components).not.toHaveProperty('Icon');
  });

  it('prunes ActionForm from the viewer role allowlist', () => {
    expect(ROLE_ALLOWED_COMPONENTS.viewer).not.toContain('ActionForm');
    expect(ROLE_ALLOWED_COMPONENTS.operator).toContain('ActionForm');
    expect(parseUserRole('operator')).toBe('operator');
    expect(parseUserRole('viewer')).toBe('viewer');
    expect(parseUserRole('admin')).toBe('viewer');
    expect(parseUserRole(undefined)).toBe('viewer');
  });

  it('validates mitigation submissions consistently', () => {
    expect(
      MitigationSubmissionSchema.safeParse({
        service: 'payments-worker',
        replicas: 8,
        reason: 'Scale worker pool to drain webhook backlog',
      }).success,
    ).toBe(true);

    expect(
      MitigationSubmissionSchema.safeParse({
        service: 'payments-worker',
        replicas: 0,
        reason: 'short',
      }).success,
    ).toBe(false);

    expect(
      MitigationSubmissionSchema.safeParse({
        service: 'payments-worker',
        replicas: 25,
        reason: 'Exceeds max allowed replicas',
      }).success,
    ).toBe(false);
  });
});
