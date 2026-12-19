import { useMemo, useState } from 'react';
import { createComponentImplementation } from '@a2ui/react';
import { MetricTableApi, type MetricTableRow } from '@a2ui-ops/catalog';

function normalizeRows(value: unknown): MetricTableRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is MetricTableRow =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as MetricTableRow).route === 'string',
  );
}

export const MetricTable = createComponentImplementation(MetricTableApi, ({ props }) => {
  const [filter, setFilter] = useState('');
  const [sortKey, setSortKey] = useState<'errorRatePct' | 'p95LatencyMs'>('errorRatePct');

  const rows = useMemo(() => {
    const raw = normalizeRows(props.rows);
    const needle = filter.trim().toLowerCase();
    const filtered = needle
      ? raw.filter(
          (row) =>
            row.route.toLowerCase().includes(needle) ||
            row.statusCode.toLowerCase().includes(needle),
        )
      : raw;
    return [...filtered].sort((a, b) => b[sortKey] - a[sortKey]);
  }, [props.rows, filter, sortKey]);

  return (
    <section className="ops-metric-table" data-component="MetricTable">
      <div className="ops-table-toolbar">
        <h3>{props.title ?? 'Endpoint Metrics'}</h3>
        <input
          type="search"
          className="ops-table-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={props.filterPlaceholder ?? 'Filter routes...'}
          aria-label="Filter metrics table"
        />
      </div>

      <table className="ops-table">
        <thead>
          <tr>
            <th scope="col">Route</th>
            <th scope="col">
              <button
                type="button"
                className="ops-sort-btn"
                onClick={() => setSortKey('errorRatePct')}
              >
                Error rate {sortKey === 'errorRatePct' ? '↓' : ''}
              </button>
            </th>
            <th scope="col">
              <button
                type="button"
                className="ops-sort-btn"
                onClick={() => setSortKey('p95LatencyMs')}
              >
                p95 latency {sortKey === 'p95LatencyMs' ? '↓' : ''}
              </button>
            </th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={4} className="ops-table-empty">
                No endpoints match "{filter}".
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.route}>
                <td className="ops-mono">{row.route}</td>
                <td>{row.errorRatePct}%</td>
                <td>{row.p95LatencyMs} ms</td>
                <td>
                  <span className="ops-code-pill">{row.statusCode}</span>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </section>
  );
});
