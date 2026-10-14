// SCR-003 Monthly Overview: fixed commitments, milestones and role-linked outcomes, plus the master task list (F06, D-045).
import { Ic } from '../ui/icons.tsx';
import { Card, DataTable, Dash, EmptyState, ErrorState, PageHeader, Pill, Skeleton, Status } from '../ui/components.tsx';
import { useMe, useMonth } from '../lib/queries.ts';
import { href } from '../lib/router.tsx';
import { shortDate } from '../../shared/dates.ts';

export function MonthPage() {
  const me = useMe();
  const month = useMonth(me.data?.month);
  if (me.isLoading || month.isLoading) return <Skeleton />;
  if (!month.data) return <ErrorState what="this month" retry={() => month.refetch()} />;
  const m = month.data;
  const kind = (t: string) => (t === 'Milestone' ? 'info' : t === 'Monthly outcome' ? 'violet' : undefined);
  return <>
    <PageHeader back={['#week', 'Weekly Compass']} eyebrow="Monthly Overview" title={m.label}
      actions={<><a className="btn btn-outline" href="#review-month">Start monthly reflection</a><a className="btn btn-primary" href="#new-monthly-item"><Ic name="plus" size="sm" /> Add monthly item</a></>} />
    {m.previousAdjustments && <div className="past-banner"><Ic name="refresh" size="sm" /><span><strong>Adjustments from last month’s reflection:</strong> {m.previousAdjustments}</span></div>}
    <div className="grid-main"><div className="col">
      <Card title="Commitments, milestones and outcomes" icon="grid" raw>
        {!m.items.length ? <EmptyState icon="grid" emptyTitle={`Nothing planned for ${m.label.split(' ')[0]}`} emptyLine="Add fixed commitments, milestones and role-linked outcomes." add={['Add monthly item', '#new-monthly-item']} />
          : <DataTable rowKey={i => i.id} rows={m.items} cols={[
            { key: 'type', label: 'Type', render: i => <Pill kind={kind(i.type)}>{i.type}</Pill> },
            { key: 'desc', label: 'Description', render: i => i.description },
            { key: 'date', label: 'Date', render: i => i.date ? <span className="tnum">{shortDate(i.date)}</span> : <Dash /> },
            { key: 'role', label: 'Role', render: i => i.roleName ?? <Dash /> }
          ]} />}
      </Card>
    </div><div className="col">
      <Card title="Master task list" icon="list" actions={<a className="btn btn-ghost sm" href={href('new-task', { list: 'month' })}><Ic name="plus" size="sm" /> Add</a>} raw>
        {!m.master.length ? <EmptyState icon="list" emptyTitle="Master list is empty" emptyLine="Time-flexible tasks for the month go here. Use Capture on any page to add one quickly." add={['Add task', href('new-task', { list: 'month' })]} />
          : <ul className="list">{m.master.map(t => <li key={t.id}>
            <span className="grow"><span>{t.description}</span>
              {t.captured && <span className="meta">Captured · not organised yet</span>}
              {t.status === 'Rescheduled' && t.rescheduledDate && <span className="meta">Rescheduled {t.rescheduleCount} times · next {shortDate(t.rescheduledDate)}</span>}</span>
            {t.captured ? <a className="btn btn-outline sm" href={href('new-task', { id: t.id })}>Organise</a>
              : <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Status s={t.status} /><a className="btn btn-ghost sm" href={href('new-task', { id: t.id })} aria-label={`Organise ${t.description}`}><Ic name="edit" size="sm" /></a></span>}
          </li>)}</ul>}
      </Card>
    </div></div>
  </>;
}
