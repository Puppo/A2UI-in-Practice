import { expect, it } from 'vitest';
import { applyMitigationAction, queryIncident, queryMitigationService, queryServiceHealth } from './ops-data.js';

it.each(['unknown', 'checkout-service'])('rejects mitigation without a matching incident for %s', (service) => {
  const before = queryServiceHealth();
  const incident = queryIncident();
  expect(queryMitigationService(service)).toBeUndefined();
  expect(applyMitigationAction({ service, replicas: 8, reason: 'Extra capacity' })).toBeUndefined();
  expect(queryServiceHealth()).toEqual(before);
  expect(queryIncident()).toEqual(incident);
});
