// SCR-015 Circle of Influence (F12, D-013): act on what you can influence, let go of what you cannot.
import { Ic } from '../ui/icons.tsx';
import { DataTable, Dash, EmptyState, ErrorState, NoResults, PageHeader, Skeleton, Status, Toolbar, sortRows, useListState } from '../ui/components.tsx';
import type { Col } from '../ui/components.tsx';
import { useConcerns } from '../lib/queries.ts';
import type { Concern } from '../../shared/domain.ts';
import { shortDate } from '../../shared/dates.ts';

export function InfluencePage() {
  const q = useConcerns();
  const list = useListState({ sort: 'recorded', dir: 'desc', tab: 'All' });
  const tab = list.tab || 'All';
  const cols: Col<Concern>[] = [
    { key: 'concern', label: 'Concern', sort: c => c.concern, render: c => c.concern },
    { key: 'status', label: 'Influence', render: c => <Status s={c.status} /> },
    { key: 'action', label: 'Proactive next step', render: c => c.action ?? <Dash /> },
    { key: 'recorded', label: 'Recorded', sort: c => c.recorded, render: c => <span className="tnum">{shortDate(c.recorded.slice(0, 10))}</span> }
  ];
  const all = q.data ?? [];
  const rows = sortRows(all.filter(c => (tab === 'All' || c.status === tab) && c.concern.toLowerCase().includes(list.q.toLowerCase())), cols, list.sort, list.dir);
  return <>
    <PageHeader eyebrow="Compass · Habit 1" title="Circle of Influence" sub="Put your effort into what is up to you; meet the rest with calm acceptance."
      actions={<a className="btn btn-primary" href="#new-concern"><Ic name="plus" size="sm" /> Record a concern</a>} />
    <section className="card">
      <Toolbar what="concerns" unit="concern" count={rows.length} list={list} tabs={['All', 'Action identified', 'Outside my influence']} tabsLabel="Influence" />
      {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="concerns" retry={() => q.refetch()} />
        : !all.length ? <EmptyState icon="aperture" emptyTitle="No concerns recorded" emptyLine="Write down what’s on your mind and whether any step is within your influence." add={['Record a concern', '#new-concern']} />
        : !rows.length ? <NoResults query={list.q} clear={list.reset} />
        : <DataTable rowKey={c => c.id} rows={rows} cols={cols} sort={list.sort} dir={list.dir} onSort={(sort, dir) => list.set({ sort, dir })} />}
    </section>
  </>;
}
