// SCR-021 Audit Trail (US-002): read-only, newest first; search, type filter, sort and pagination above 25 rows; state in the address.
import { Card, DataTable, EmptyState, ErrorState, NoResults, PageHeader, Pill, Skeleton, Toolbar, useListState } from '../ui/components.tsx';
import { useAudit } from '../lib/queries.ts';
import type { AuditRecord } from '../../shared/domain.ts';

export function AuditPage() {
  const list = useListState({ sort: 'when', dir: 'desc' });
  const qs = new URLSearchParams({ q: list.q, type: list.params['f-type'] ?? '', sort: list.sort, dir: list.dir, page: String(list.page) }).toString();
  const audit = useAudit(qs);
  const d = audit.data;
  const from = d ? (d.page - 1) * d.pageSize + 1 : 0, to = d ? Math.min(d.total, d.page * d.pageSize) : 0;
  return <>
    <PageHeader eyebrow="Compliance" title="Audit Trail" sub="AI suggestions and your decisions, mentor interactions, calendar and status changes. Records are kept for 7 years from creation and can’t be edited." />
    <Card title="Records" icon="shield" raw>
      <Toolbar what="records" unit="record" count={d?.total ?? 0} list={list} facets={[{ key: 'type', label: 'Type', opts: (d?.types ?? []).map(t => [t, t] as [string, string]) }]} />
      {audit.isLoading ? <Skeleton /> : audit.isError ? <ErrorState what="the audit trail" retry={() => audit.refetch()} />
        : !d!.total && !list.anyFilter ? <EmptyState icon="shield" emptyTitle="Nothing recorded yet" emptyLine="Changes, AI suggestions and your decisions will be listed here." />
        : !d!.total ? <NoResults query={list.q} clear={list.reset} />
        : <>
          <DataTable<AuditRecord> rowKey={r => r.id} rows={d!.rows} sort={list.sort} dir={list.dir} onSort={(sort, dir) => list.set({ sort, dir })} cols={[
            { key: 'when', label: 'When', sort: r => r.at, render: r => <span className="tnum">{new Date(r.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span> },
            { key: 'type', label: 'Type', sort: r => r.type, render: r => <Pill kind={r.actor === 'AI mentor' ? 'violet' : undefined}>{r.type}</Pill> },
            { key: 'what', label: 'Record', render: r => <span className="trunc" title={r.what}>{r.what}</span> },
            { key: 'feature', label: 'Feature', render: r => <Pill kind="code">{r.feature}</Pill> },
            { key: 'by', label: 'By', sort: r => r.by, render: r => r.by }
          ]} />
          {d!.total > d!.pageSize && <div className="toolbar" style={{ borderTop: '1px solid var(--divider)', borderBottom: 0 }}>
            <span className="meta">Showing {from}–{to} of {d!.total}</span>
            <span className="actions" style={{ marginLeft: 'auto' }}>
              <button className="btn btn-ghost sm" disabled={d!.page <= 1} onClick={() => list.set({ page: d!.page - 1 }, false)}>Previous</button>
              <button className="btn btn-ghost sm" disabled={to >= d!.total} onClick={() => list.set({ page: d!.page + 1 }, false)}>Next</button>
            </span></div>}
        </>}
    </Card>
  </>;
}
