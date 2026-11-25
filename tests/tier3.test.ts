import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';
import { FeedError } from '../server/calendars/ics.ts';

process.env.PLANNER_TODAY = '2026-10-13'; // Tuesday; Asia/Singapore
process.env.CREDENTIAL_KEY = Buffer.alloc(32, 7).toString('base64');

const FEED = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//EN
BEGIN:VTIMEZONE
TZID:Asia/Singapore
BEGIN:STANDARD
DTSTART:19700101T000000
TZOFFSETFROM:+0800
TZOFFSETTO:+0800
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:vendor-sync
DTSTART:20261013T013000Z
DTEND:20261013T020000Z
SUMMARY:Vendor sync
END:VEVENT
BEGIN:VEVENT
UID:vendor-prep
DTSTART:20261013T014500Z
DTEND:20261013T021500Z
SUMMARY:Vendor prep
END:VEVENT
BEGIN:VEVENT
UID:standup
DTSTART;TZID=Asia/Singapore:20261012T150000
DTEND;TZID=Asia/Singapore:20261012T151500
RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;COUNT=10
EXDATE;TZID=Asia/Singapore:20261014T150000
SUMMARY:Team stand-up
END:VEVENT
BEGIN:VEVENT
UID:leave
DTSTART;VALUE=DATE:20261016
DTEND;VALUE=DATE:20261017
SUMMARY:Half-day leave
END:VEVENT
END:VCALENDAR`;

const URL = 'https://outlook.example/owa/calendar/secret-token-123/calendar.ics';
let app: Express, db: Db, feed: { text?: string; fail?: FeedError } = {};

beforeEach(() => {
  db = new Db(':memory:');
  feed = { text: FEED };
  app = createApp(db, new SimulatedMentor(), { fetcher: async () => { if (feed.fail) throw feed.fail; return feed.text!; } });
});
const post = (url: string, body: object = {}) => request(app).post(url).send(body);
const connect = () => post('/api/connections', { provider: 'Microsoft Outlook', account: 'me@example.org', url: URL });

describe('US-019 connections', () => {
  it('validates provider, email and link; Google and Outlook only', async () => {
    const r = await post('/api/connections/test', { provider: 'iCloud', account: 'nope', url: 'ftp://x' });
    expect(r.body.errors).toMatchObject({ provider: expect.any(String), account: 'Enter the calendar account’s email address.', url: expect.any(String) });
  });
  it('tests without saving, then saves Connected with the link encrypted and never returned', async () => {
    const t = (await post('/api/connections/test', { provider: 'Microsoft Outlook', account: 'me@example.org', url: URL })).body;
    expect(t).toMatchObject({ ok: true, events: 12 }); // 1 + 1 + 9 stand-ups (one excluded) + 1 all-day
    expect((await request(app).get('/api/connections')).body).toHaveLength(0);
    await connect();
    const [c] = (await request(app).get('/api/connections')).body;
    expect(c).toMatchObject({ provider: 'Microsoft Outlook', status: 'Connected', hasCredential: true, eventCount: 12 });
    expect(JSON.stringify(c)).not.toContain('secret-token');
    const stored = db.get<{ credential: string }>('SELECT credential FROM external_calendar_connection')!.credential;
    expect(stored).not.toContain('secret-token');
    expect(stored.startsWith('v1.')).toBe(true);
  });
  it('a failing test reports the reason and blocks Save', async () => {
    feed.fail = new FeedError('auth', 'The calendar link was refused.');
    expect((await post('/api/connections/test', { provider: 'Microsoft Outlook', account: 'me@example.org', url: URL })).body).toMatchObject({ ok: false, message: 'The calendar link was refused.' });
    expect((await connect()).status).toBe(400);
  });
});

describe('US-020 external events', () => {
  it('stores copies in the user time zone, expands recurrences, honours EXDATE and marks all-day events', async () => {
    await connect();
    const ev = (await request(app).get('/api/calendar/external?from=2026-10-12&to=2026-10-18')).body;
    const sync = ev.find((e: { title: string }) => e.title === 'Vendor sync');
    expect(sync).toMatchObject({ date: '2026-10-13', start: '09:30', end: '10:00', source: 'Microsoft Outlook', allDay: false });
    expect(ev.filter((e: { title: string }) => e.title === 'Team stand-up').map((e: { date: string }) => e.date))
      .toEqual(['2026-10-12', '2026-10-13', '2026-10-15', '2026-10-16']);
    expect(ev.find((e: { title: string }) => e.title === 'Half-day leave')).toMatchObject({ allDay: true, date: '2026-10-16' });
    const audit = (await request(app).get('/api/audit?type=External%20event%20copy')).body.rows;
    expect(audit[0]).toMatchObject({ what: '12 events retrieved from Microsoft Outlook', by: 'Planner', feature: 'F16' });
  });
  it('marks each month-grid item with its source, so Outlook, Google and My Compass get their own shade (25 Nov 2026)', async () => {
    await connect();
    await post('/api/connections', { provider: 'Google Calendar', account: 'me@gmail.com', url: 'https://calendar.google.com/calendar/ical/x/private-abc/basic.ics' });
    await post('/api/calendar', { title: 'Write brief', date: '2026-10-13', start: '14:00', end: '15:00', category: 'Focused work' });
    const items = (await request(app).get('/api/months/2026-10/calendar')).body.days['2026-10-13'].items as { title: string; src: string; kind: string }[];
    expect(items.find(i => i.title === 'Write brief')?.src).toBe('compass');
    expect(new Set(items.filter(i => i.kind === 'External (Microsoft Outlook)').map(i => i.src))).toEqual(new Set(['outlook']));
    expect(new Set(items.filter(i => i.kind === 'External (Google Calendar)').map(i => i.src))).toEqual(new Set(['google']));
    expect(items.some(i => i.kind === 'External (Google Calendar)')).toBe(true);
  });
  it('re-retrieval updates copies instead of duplicating them, and hides events gone from the feed', async () => {
    await connect();
    feed.text = FEED.replace(/BEGIN:VEVENT\nUID:vendor-prep[\s\S]*?END:VEVENT\n/, '');
    await post('/api/calendar/retrieve', { force: true });
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM external_calendar_event')!.n)).toBe(12);
    const ev = (await request(app).get('/api/calendar/external?from=2026-10-13&to=2026-10-13')).body;
    expect(ev.map((e: { title: string }) => e.title)).not.toContain('Vendor prep');
  });
  it('a refused feed sets Needs re-authorisation and keeps showing the last copies', async () => {
    await connect();
    feed.fail = new FeedError('auth', 'The calendar link was refused.');
    await post('/api/calendar/retrieve', { force: true });
    expect((await request(app).get('/api/connections')).body[0].status).toBe('Needs re-authorisation');
    expect((await request(app).get('/api/calendar/external?from=2026-10-13&to=2026-10-13')).body.length).toBeGreaterThan(0);
  });
  it('disconnecting keeps the copies but stops showing them', async () => {
    await connect();
    const [c] = (await request(app).get('/api/connections')).body;
    await post(`/api/connections/${c.id}/disconnect`);
    expect((await request(app).get('/api/connections')).body[0]).toMatchObject({ status: 'Disconnected', hasCredential: false });
    expect((await request(app).get('/api/calendar/external?from=2026-10-13&to=2026-10-13')).body).toHaveLength(0);
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM external_calendar_event')!.n)).toBe(12);
  });
});

describe('US-021 overlaps', () => {
  it('records native-vs-external overlaps, never external-vs-external; touching edges resolve the conflict', async () => {
    await connect();
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schedule_conflict')!.n)).toBe(0); // vendor sync vs vendor prep ignored
    const r = (await post('/api/calendar', { title: 'UI mockup review', category: 'Big Rock', date: '2026-10-13', start: '09:00', end: '10:30' })).body;
    expect(r.overlaps).toEqual(expect.arrayContaining(['Vendor sync (Outlook, read-only)', 'Vendor prep (Outlook, read-only)']));
    expect((await request(app).get('/api/calendar/conflicts')).body.open).toBe(2);
    const audit = (await request(app).get('/api/audit?type=Conflict%20detected')).body.rows;
    expect(audit[0]).toMatchObject({ by: 'Planner', feature: 'F17' });
    expect(audit.map((a: { what: string }) => a.what).join(' ')).toContain('“UI mockup review” overlaps “Vendor');
    const moved = (await request(app).put(`/api/calendar/${r.id}`).send({ how: 'moved', date: '2026-10-13', start: '10:30', end: '12:00' })).body;
    expect(moved.overlaps).toEqual([]);
    expect((await request(app).get('/api/calendar/conflicts')).body.open).toBe(0);
    expect(db.all('SELECT conflict_status FROM schedule_conflict').every(c => (c as { conflict_status: string }).conflict_status === 'Resolved')).toBe(true);
  });
  it('all-day events do not create overlaps', async () => {
    await connect();
    await post('/api/calendar', { title: 'Ride', category: 'Big Rock', date: '2026-10-16', start: '07:00', end: '09:00' });
    expect((await request(app).get('/api/calendar/conflicts')).body.open).toBe(0);
  });
});

describe('US-015 Circle of Influence', () => {
  it('requires a next step when the answer is yes, and closes the concern when no', async () => {
    expect((await post('/api/concerns', { concern: 'Vendor limits', inInfluence: 'yes' })).body.errors.action).toBe('Enter the next step you can take.');
    expect((await post('/api/concerns', { concern: 'Budget cut' })).body.errors.inInfluence).toBeDefined();
    await post('/api/concerns', { concern: 'Budget cut', inInfluence: 'no', action: 'ignored' });
    await post('/api/concerns', { concern: 'Vendor limits', inInfluence: 'yes', action: 'Ask in writing' });
    const list = (await request(app).get('/api/concerns')).body;
    expect(list.map((c: { status: string; action: string | null }) => [c.status, c.action])).toEqual(expect.arrayContaining([['Outside my influence', null], ['Action identified', 'Ask in writing']]));
  });
});

describe('US-024 deposits and US-032 renewal', () => {
  it('plans a deposit in the week of its date, shows it on that day, and toggles kept', async () => {
    expect(Object.keys((await post('/api/deposits', {})).body.errors)).toEqual(['personId', 'description', 'date']);
    const id = (await post('/api/deposits', { newPersonName: 'Priya Nair', description: 'Ask and listen', date: '2026-10-13' })).body.id;
    let day = (await request(app).get('/api/days/2026-10-13')).body;
    expect(day.deposits[0]).toMatchObject({ personName: 'Priya Nair', kept: false, weekStart: '2026-10-12' });
    expect((await request(app).get('/api/days/2026-10-14')).body.deposits).toHaveLength(0);
    await post(`/api/deposits/${id}/kept`, { kept: true });
    day = (await request(app).get('/api/days/2026-10-13')).body;
    expect(day.deposits[0].kept).toBe(true);
    const people = (await request(app).get('/api/people/summary')).body;
    expect(people[0]).toMatchObject({ name: 'Priya Nair', lastDeposit: { description: 'Ask and listen' } });
  });
  it('plans renewal by dimension, on Today only for its day, and marks it done', async () => {
    expect((await post('/api/renewal', { weekStart: '2026-10-12' })).body.errors).toMatchObject({ dimension: expect.any(String), activity: expect.any(String) });
    const a = (await post('/api/renewal', { dimension: 'Mental', activity: 'Read Seneca', date: '2026-10-13', time: '19:30' })).body.id;
    await post('/api/renewal', { dimension: 'Spiritual', activity: 'Quiet walk', weekStart: '2026-10-12' });
    const week = (await request(app).get('/api/weeks/2026-10-12')).body;
    expect(week.renewal.map((r: { dimension: string }) => r.dimension)).toEqual(['Mental', 'Spiritual']);
    expect((await request(app).get('/api/days/2026-10-13')).body.renewal).toHaveLength(1);
    await post(`/api/renewal/${a}/done`, { done: true });
    expect((await request(app).get('/api/days/2026-10-13')).body.renewal[0].done).toBe(true);
  });
});

describe('US-025 to US-028', () => {
  it('records a preparation with one party and a Synergy outcome', async () => {
    expect(Object.keys((await post('/api/preparations', {})).body.errors)).toEqual(['subject', 'personId', 'needs']);
    await post('/api/preparations', { subject: 'Q4 roadmap', newPersonName: 'Priya Nair', needs: 'What sponsors expect', winWin: 'Smaller pilot' });
    expect((await request(app).get('/api/preparations')).body[0]).toMatchObject({ subject: 'Q4 roadmap', parties: [{ personName: 'Priya Nair', winWin: 'Smaller pilot' }] });
    expect(Object.keys((await post('/api/synergy', {})).body.errors)).toEqual(['perspectives', 'outcome']);
  });
  it('a delegation with a related task sets the task to Delegated with that owner', async () => {
    await request(app).put('/api/days/2026-10-13/outcome').send({ outcome: 'x' });
    const task = (await post('/api/actions', { description: 'Collect timesheets', planFor: 'day', priority: 'B' })).body.id;
    await post('/api/delegations', { newOwnerName: 'Daniel Lim', result: 'Timesheets submitted', actionId: task });
    const a = (await request(app).get(`/api/actions/${task}`)).body;
    expect(a).toMatchObject({ status: 'Delegated', delegatedOwnerName: 'Daniel Lim' });
    const d = (await request(app).get('/api/delegations')).body[0];
    expect(d).toMatchObject({ ownerName: 'Daniel Lim', actionDescription: 'Collect timesheets' });
    const person = (await request(app).get(`/api/people/${d.ownerId}`)).body;
    expect(person.delegations).toHaveLength(1);
  });
  it('a development plan needs a person and an action', async () => {
    expect(Object.keys((await post('/api/voice-plans', {})).body.errors)).toEqual(['personId', 'action']);
    await post('/api/voice-plans', { newPersonName: 'Alex Tan', action: 'Let Alex lead estimation' });
    expect((await request(app).get('/api/voice-plans')).body[0]).toMatchObject({ personName: 'Alex Tan', action: 'Let Alex lead estimation' });
  });
});
