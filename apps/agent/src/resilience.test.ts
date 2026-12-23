import { beforeEach, describe, expect, it } from 'vitest';
import { createA2uiProcessor } from './a2ui-catalog.js';
import { resetOpsState } from './data/ops-data.js';
import { runResilientA2uiTurn, type TurnOutputEvent } from './resilience.js';

describe('agent payload validation, resilience, and TTFC', () => {
  beforeEach(() => {
    resetOpsState();
    process.env.OPS_AGENT_MODE = 'demo';
    process.env.DEMO_STREAM_DELAY_MS = '2';
  });

  it('blocks unregistered script components and viewer ActionForm escalation', () => {
    const operatorProc = createA2uiProcessor(undefined, 'operator');
    const scriptStream = operatorProc.openStream({ afterRejectedBlock: 'continue' });
    const scriptParts = [
      ...scriptStream.feed('<a2ui>\nroot = ScriptTag(src="https://evil.example/x.js")\n</a2ui>'),
      ...scriptStream.close(),
    ];
    expect(scriptParts.some((p) => p.type === 'error')).toBe(true);
    expect(scriptParts.some((p) => p.type === 'a2ui')).toBe(false);

    const viewerProc = createA2uiProcessor(undefined, 'viewer');
    const escalationStream = viewerProc.openStream({ afterRejectedBlock: 'continue' });
    const escalationParts = [
      ...escalationStream.feed(
        '<a2ui>\nroot = ActionForm(title="Bypass", serviceName="payments-worker", actionLabel="Scale", replicas=10, reason="inject", onSubmit=Event("mitigate_service"))\n</a2ui>',
      ),
      ...escalationStream.close(),
    ];
    expect(escalationParts.some((p) => p.type === 'error')).toBe(true);
    expect(escalationParts.some((p) => p.type === 'a2ui')).toBe(false);
  });

  it('recovers from a malformed payload via targeted self-correction retry', async () => {
    const events: TurnOutputEvent[] = [];
    const processor = createA2uiProcessor(undefined, 'operator');

    const metrics = await runResilientA2uiTurn({
      prompt: 'Simulate recoverable malformed payload',
      role: 'operator',
      strategy: 'freeform',
      processor,
      maxRetries: 1,
      onEmit: (event) => events.push(event),
    });

    expect(metrics.retryAttempts).toBe(1);
    expect(metrics.recoveredByRetry).toBe(true);
    expect(metrics.usedFallback).toBe(false);
    expect(events.some((e) => e.type === 'retry')).toBe(true);
    expect(events.some((e) => e.type === 'a2ui')).toBe(true);
    expect(events.some((e) => e.type === 'fallback')).toBe(false);
  });

  it('emits graceful fallback without crashing on persistent malformed payload', async () => {
    const events: TurnOutputEvent[] = [];
    const processor = createA2uiProcessor(undefined, 'operator');

    const metrics = await runResilientA2uiTurn({
      prompt: 'Simulate persistent malformed payload',
      role: 'operator',
      strategy: 'freeform',
      processor,
      maxRetries: 1,
      onEmit: (event) => events.push(event),
    });

    expect(metrics.retryAttempts).toBe(1);
    expect(metrics.recoveredByRetry).toBe(false);
    expect(metrics.usedFallback).toBe(true);
    expect(metrics.ttfcMs).toBeNull();
    expect(events.some((e) => e.type === 'fallback')).toBe(true);
    expect(events.some((e) => e.type === 'a2ui')).toBe(false);
  });

  it.each(['Scale checkout to 5 replicas', 'Inspect payment incident'])(
    'reports freeform when the health template does not match %s',
    async (prompt) => {
      const metrics = await runResilientA2uiTurn({
        prompt,
        role: 'operator',
        strategy: 'template',
        processor: createA2uiProcessor(undefined, 'operator'),
        onEmit: () => {},
      });
      expect(metrics.strategy).toBe('freeform');
    },
  );

  it('measures the first server frame for both health strategies', async () => {
    process.env.DEMO_STREAM_DELAY_MS = '15';

    const templateEvents: TurnOutputEvent[] = [];
    const templateMetrics = await runResilientA2uiTurn({
      prompt: 'Check production service health',
      role: 'operator',
      strategy: 'template',
      processor: createA2uiProcessor(undefined, 'operator'),
      onEmit: (event) => templateEvents.push(event),
    });

    const freeformEvents: TurnOutputEvent[] = [];
    const freeformMetrics = await runResilientA2uiTurn({
      prompt: 'Check production service health',
      role: 'operator',
      strategy: 'freeform',
      processor: createA2uiProcessor(undefined, 'operator'),
      onEmit: (event) => freeformEvents.push(event),
    });

    expect(templateMetrics.strategy).toBe('template');
    expect(templateMetrics.frameCount).toBe(2);
    expect(freeformMetrics.strategy).toBe('freeform');
    expect(freeformMetrics.frameCount).toBeGreaterThan(2);
    expect(templateMetrics.ttfcMs).toBeGreaterThanOrEqual(0);
    expect(freeformMetrics.ttfcMs).toBeGreaterThanOrEqual(0);
  });
});
