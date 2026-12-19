import { createComponentImplementation } from '@a2ui/react';
import { StatusCardApi } from '@a2ui-ops/catalog';

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  healthy: { label: 'HEALTHY', className: 'status-pill status-healthy' },
  degraded: { label: 'DEGRADED', className: 'status-pill status-degraded' },
  critical: { label: 'CRITICAL', className: 'status-pill status-critical' },
};

export const StatusCard = createComponentImplementation(StatusCardApi, ({ props }) => {
  const normalized = (props.status ?? 'healthy').toLowerCase();
  const badge = STATUS_LABELS[normalized] ?? STATUS_LABELS.healthy!;

  return (
    <section
      className="ops-status-card"
      data-component="StatusCard"
      aria-label={`Service ${props.serviceName ?? ''}`}
    >
      <header className="ops-card-header">
        <div>
          <h3 className="ops-service-name">{props.serviceName ?? 'unknown'}</h3>
          <span className="ops-region">{props.region ?? ''}</span>
        </div>
        <span className={badge.className}>{badge.label}</span>
      </header>

      <dl className="ops-metrics-grid">
        <div>
          <dt>p95 latency</dt>
          <dd>{props.p95LatencyMs ?? 0} ms</dd>
        </div>
        <div>
          <dt>Error rate</dt>
          <dd>{props.errorRatePct ?? 0}%</dd>
        </div>
        <div>
          <dt>Uptime</dt>
          <dd>{props.uptimePct ?? 0}%</dd>
        </div>
        <div>
          <dt>Replicas</dt>
          <dd>{props.replicas ?? 0}</dd>
        </div>
      </dl>

      <footer className="ops-card-footer">
        <span>{props.rps ?? 0} req/s</span>
        <span>Deploy: {props.lastDeploy ?? 'n/a'}</span>
      </footer>
    </section>
  );
});
