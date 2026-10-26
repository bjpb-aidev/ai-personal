// Demo data (synthetic, adapted from the UI mockup's sample data) written to a separate database, dated around today.
// Usage: npm run seed:demo   then   npm run dev:demo
import { existsSync, rmSync } from 'node:fs';
import { Db } from './db.ts';
import { plannerUser, today } from './context.ts';
import * as dir from './services/direction.ts';
import * as plan from './services/planning.ts';
import * as cal from './services/calendar.ts';
import * as rel from './services/relationships.ts';
import { syncConflicts } from './calendars/conflicts.ts';
import { addDays, monthOf, weekStartOf } from '../shared/dates.ts';

const file = process.argv[2] || 'data/demo.db';
if (file === (process.env.DB_FILE || 'data/my-compass.db')) throw new Error('Refusing to seed the main planner database.');
for (const f of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f);
const db = new Db(file);
const user = plannerUser(db);
const t = today(db), ws = weekStartOf(t, user.weekStartDay), m = monthOf(t), y = addDays(t, -1);

for (const v of [
  { name: 'Integrity', meaning: 'Do what I said I would do', behaviour: 'Commitments in the planner are kept or renegotiated early' },
  { name: 'Stewardship', meaning: 'Leave people and work better than I found them', behaviour: 'Delegate outcomes, not tasks' },
  { name: 'Curiosity', meaning: 'Learn before I judge', behaviour: 'Ask two questions before proposing an answer' },
  { name: 'Presence', meaning: 'Be fully where I am', behaviour: 'Phone away at dinner and in 1:1s' }
]) dir.saveValue(db, v);
dir.saveMission(db, { text: 'Deliver useful digital products and stay healthy.' });
dir.saveMission(db, {
  text: 'Deliver useful digital products through clear thinking, responsible decisions and collaborative execution, while protecting my health, the people closest to me and my own learning.',
  contribution: 'Products and teams that work without me in the room', character: 'Calm, honest, curious', relationships: 'Listen first; keep promises',
  boundaries: 'No work after 20:00 on weekdays; Sundays offline'
});
dir.saveVoice(db, { purpose: 'Help capable people do their best work on things that matter', capabilities: 'Turning ambiguity into clear decisions; structured delivery', contribution: 'Build teams that keep learning after I leave' });

const r1 = dir.saveRole(db, { name: 'Product & delivery lead', responsibilities: 'Deliver My Compass and programme outcomes', desiredContribution: 'Clear decisions and predictable delivery', newPeople: ['Priya Nair'] });
const r2 = dir.saveRole(db, { name: 'Team leader', responsibilities: 'Grow the delivery team', desiredContribution: 'People who own their work', newPeople: ['Alex Tan', 'Daniel Lim'] });
const r3 = dir.saveRole(db, { name: 'Learner', responsibilities: 'Keep skills current', desiredContribution: 'Bring one new practice to the team each quarter' });
const r4 = dir.saveRole(db, { name: 'Partner & family', responsibilities: 'Be present at home', desiredContribution: 'Undistracted time together', newPeople: ['Mei Lin'] });
const r5 = dir.saveRole(db, { name: 'Health & wellbeing', responsibilities: 'Keep energy for the long run', desiredContribution: 'Fit enough to ride and think clearly' });
const r6 = dir.saveRole(db, { name: 'Charity ride organiser', responsibilities: 'Organised last year’s charity ride' });

const g1 = dir.saveGoal(db, { roleId: r1, outcome: 'Launch My Compass to pilot use', measure: 'All six specifications approved and pilot used daily for 4 weeks', targetDate: addDays(t, 65), milestone: 'UI specification approved', reviewDate: addDays(t, 6) });
const g2 = dir.saveGoal(db, { roleId: r2, outcome: 'Team estimates within 20% of actuals', measure: 'Three consecutive sprints within 20%', targetDate: addDays(t, 107), milestone: 'Alex leads one estimation session', reviewDate: addDays(t, 13) });
dir.saveGoal(db, { roleId: r3, outcome: 'Build and evaluate one agent-workflow prototype', measure: 'Prototype demoed with benefits and limits recorded', targetDate: addDays(t, 47), reviewDate: addDays(t, 10) });
const g4 = dir.saveGoal(db, { roleId: r5, outcome: 'Ride 120 km a week', measure: 'Four weeks in a row at 120 km', targetDate: addDays(t, 78), milestone: 'Two rides a week, every week', reviewDate: addDays(t, 4) });
const g5 = dir.saveGoal(db, { roleId: r4, outcome: 'One undistracted evening together every week', measure: 'Kept 10 weeks in a row', targetDate: addDays(t, 78), reviewDate: addDays(t, 18) });
const g6 = dir.saveGoal(db, { roleId: r3, outcome: 'Publish a photography portfolio', measure: '20 images online', targetDate: addDays(t, 168) });
dir.saveGoal(db, { roleId: r3, outcome: 'Publish a photography portfolio', measure: '20 images online', targetDate: addDays(t, 168), status: 'Paused' }, g6);
const g7 = dir.saveGoal(db, { roleId: r6, outcome: 'Raise funds through the charity ride', measure: 'Target raised', targetDate: addDays(t, -320) });
dir.saveGoal(db, { roleId: r6, outcome: 'Raise funds through the charity ride', measure: 'Target raised', targetDate: addDays(t, -320), status: 'Closed' }, g7);
dir.deactivateRole(db, r6);

plan.saveWeekFocus(db, ws, { focus: 'Get the My Compass specifications approved while protecting two rides and one evening with Mei', constraints: 'Steering committee on Thursday; half-day leave Friday afternoon' });
const b1 = plan.saveBigRock(db, { weekStart: ws, roleId: r1, goalId: g1, title: 'Approve Steps 1–3 specifications', result: 'Owner sign-off recorded on scope, workflow and data specifications' });
const b2 = plan.saveBigRock(db, { weekStart: ws, roleId: r1, goalId: g1, title: 'Review the UI mockup with the build team', result: 'Agreed feedback list with owners' });
const b3 = plan.saveBigRock(db, { weekStart: ws, roleId: r2, goalId: g2, title: 'Coach Alex on estimation in our 1:1', result: 'Alex owns next sprint’s estimates' });
const b4 = plan.saveBigRock(db, { weekStart: ws, roleId: r5, goalId: g4, title: 'Two rides of 40 km or more', result: 'Two rides logged by Sunday' });
plan.saveBigRock(db, { weekStart: ws, roleId: r4, goalId: g5, title: 'Dinner with Mei, phones away', result: 'An undistracted evening together', unscheduledReason: 'Waiting to confirm Saturday with Mei' });
plan.updateBigRock(db, b1, { status: 'Completed' });
plan.updateBigRock(db, b2, { status: 'In progress' });
plan.updateBigRock(db, b4, { status: 'In progress' });

for (const [item, type, date, role] of [
  ['Steering committee', 'Fixed commitment', addDays(ws, 3), ''], ['UI specification approved', 'Milestone', addDays(t, 9), r1],
  ['Estimation practice handed to Alex', 'Monthly outcome', '', r2], ['Ride 120 km in at least two weeks', 'Monthly outcome', '', r5],
  ['Four undistracted evenings with Mei', 'Monthly outcome', '', r4]
]) plan.saveMonthlyItem(db, { month: m, type, description: item, date, roleId: role });
plan.createAction(db, { description: 'Book the bike service before next month’s rides', planFor: 'month', month: m });
plan.createAction(db, { description: 'Draft the pilot user guide outline', planFor: 'month', month: m });
plan.capture(db, { description: 'Ask Priya about the pilot budget' });

// Yesterday, with a review whose lesson shows on Today (F28 -> F10).
plan.saveOutcome(db, y, { outcome: 'Get final sign-off on the Step 1–3 specifications', bigRockId: b1 });
const risk = plan.createAction(db, { description: 'Update the delivery risk register', planFor: 'day', date: y, priority: 'B', sequence: 1 });
plan.setStatus(db, risk, { status: 'Rescheduled', date: addDays(y, -1) });
plan.setStatus(db, risk, { status: 'Rescheduled', date: y });
plan.setStatus(db, risk, { status: 'Rescheduled', date: t });
// Left unfinished yesterday: offered on Today under "Carried forward" (carry-forward, 26 Oct 2026).
plan.createAction(db, { description: 'Draft the one-page summary for the steering committee', planFor: 'day', date: y, priority: 'A', sequence: 2, bigRockId: b1 });
const yPlan = db.get<{ id: string }>('SELECT id FROM daily_plan WHERE plan_date = ?', y)!;
db.insert('daily_review', { daily_plan_id: yPlan.id, outcome_comparison: 'Sign-off reached on all three specifications. The risk register slipped again.', lesson: 'Book admin tasks into a calendar slot instead of leaving them on the list.' });

plan.saveOutcome(db, t, { outcome: 'Leave the mockup review with an agreed feedback list', bigRockId: b2 });
const t1 = plan.createAction(db, { description: 'Prepare review agenda and success criteria', planFor: 'day', priority: 'A', sequence: 1, bigRockId: b2, quadrant: 'II' });
const t2 = plan.createAction(db, { description: 'Run the UI mockup review with the build team', planFor: 'day', priority: 'A', sequence: 2, bigRockId: b2, quadrant: 'I' });
const t3 = plan.createAction(db, { description: 'Record decisions and owners from the review', planFor: 'day', priority: 'A', sequence: 3, bigRockId: b2 });
plan.createAction(db, { description: 'Reply to the vendor about calendar API limits', planFor: 'day', priority: 'B', sequence: 2, quadrant: 'III' });
const t6 = plan.createAction(db, { description: 'Collect timesheets for September', planFor: 'day', priority: 'B', sequence: 3, quadrant: 'III' });
plan.createAction(db, { description: 'Clear the newsletter backlog', planFor: 'day', priority: 'C', sequence: 1, quadrant: 'IV' });
plan.setStatus(db, t1, { status: 'Completed' });
plan.setStatus(db, t2, { status: 'In progress' });
plan.setStatus(db, t6, { status: 'Delegated', newOwnerName: 'Daniel Lim' });
plan.saveNote(db, { text: 'Build team asked for a Figma export of the mockup', reason: 'Developers prefer measured specs', owner: 'Alex Tan', followUp: addDays(t, 2), link: `bigrock:${b2}`, date: t });
plan.saveNote(db, { text: 'Decided: AI suggestions stay advisory in every screen', reason: 'Confirmed scope decision D-006', link: `action:${t2}`, date: t });

const e = (title: string, category: string, date: string, start: string, end: string, extra: Record<string, string> = {}) => cal.createEntry(db, { title, category, date, start, end, ...extra });
e('Big Rock: Final approval of specs', 'Big Rock', ws, '09:00', '10:00', { bigRockId: b1 });
e('Morning planning', 'Focused work', t, '07:30', '08:00');
e('Big Rock: UI mockup review', 'Big Rock', t, '09:00', '10:30', { bigRockId: b2 });
e('Lunch with Priya — listen first', 'Relationship activity', t, '12:30', '13:30');
e('Prepare review agenda', 'Focused work', t, '08:00', '08:45', { actionId: t1 });
e('Record decisions', 'Focused work', t, '12:00', '12:45', { actionId: t3 }); // overlaps lunch, to show the amber edge
e('Daily review', 'Personal commitment', t, '17:30', '18:00');
e('Read: Seneca, Letters 1–3', 'Renewal activity', t, '19:30', '20:30');
e('Big Rock: 1:1 coaching with Alex', 'Big Rock', addDays(t, 1), '11:00', '12:00', { bigRockId: b3 });
e('Ride: East Coast loop', 'Big Rock', addDays(ws, 3), '06:30', '08:30', { bigRockId: b4 });
e('Ride: Mandai loop', 'Big Rock', addDays(ws, 5), '07:00', '09:30', { bigRockId: b4 });
e('Quiet walk and values review', 'Renewal activity', addDays(ws, 6), '08:00', '09:00');

// ---- Tier 3: relationships, renewal, Circle of Influence ----
const priya = db.get<{ id: string }>(`SELECT id FROM person WHERE display_name = 'Priya Nair'`)!.id;
const alex = db.get<{ id: string }>(`SELECT id FROM person WHERE display_name = 'Alex Tan'`)!.id;
const daniel = db.get<{ id: string }>(`SELECT id FROM person WHERE display_name = 'Daniel Lim'`)!.id;
const mei = db.get<{ id: string }>(`SELECT id FROM person WHERE display_name = 'Mei Lin'`)!.id;
db.run(`UPDATE person SET relationship_note = 'Programme sponsor' WHERE id = ?`, priya);
db.run(`UPDATE person SET relationship_note = 'Business analyst on my team' WHERE id = ?`, alex);
db.run(`UPDATE person SET relationship_note = 'Delivery coordinator' WHERE id = ?`, daniel);
db.run(`UPDATE person SET relationship_note = 'Partner' WHERE id = ?`, mei);
rel.saveDeposit(db, { personId: priya, description: 'Ask about her team’s capacity concerns and just listen', date: t });
const kept = rel.saveDeposit(db, { personId: alex, description: 'Thank Alex in front of the team for the backlog clean-up', date: ws });
rel.setDepositKept(db, kept, true);
rel.saveDeposit(db, { personId: mei, description: 'Dinner together, phones away', date: addDays(ws, 5) });
rel.saveDeposit(db, { newPersonName: 'Dad', description: 'Call Dad about his hospital appointment results', date: addDays(ws, 6) });
for (const [dimension, activity, date, time, done] of [
  ['Physical', 'Ride: East Coast loop (45 km)', addDays(ws, 3), '06:30', false], ['Physical', 'Ride: Mandai loop (50 km)', addDays(ws, 5), '07:00', false],
  ['Mental', 'Read Seneca, Letters 1–3', t, '19:30', false], ['Social/Emotional', 'Dinner with Mei', addDays(ws, 5), '19:00', false],
  ['Spiritual', 'Quiet walk and values review', addDays(ws, 6), '08:00', false], ['Mental', 'Agent-workflow course, module 2', ws, '20:00', true]
] as const) { const id = rel.saveRenewal(db, { dimension, activity, date, time, weekStart: ws }); if (done) rel.setRenewalDone(db, id, true); }
rel.saveConcern(db, { concern: 'Vendor calendar API may limit how often we can read events', inInfluence: 'yes', action: 'Ask the vendor for the limits in writing; design for refresh-on-open' });
rel.saveConcern(db, { concern: 'Next year’s budget may be cut', inInfluence: 'no' });
rel.saveConcern(db, { concern: 'Alex seems unsure about leading estimation', inInfluence: 'yes', action: 'Ask Alex what support would help, in the 1:1' });
rel.savePreparation(db, { subject: 'Q4 roadmap trade-offs with Priya', personId: priya, needs: 'What her sponsors expect by December, and what she can give up', winWin: 'A smaller pilot that still proves value' });
rel.saveSynergy(db, { perspectives: 'Developers want story points; Daniel wants hours for billing', options: 'Estimate in points, report a calibrated hours range per sprint', outcome: 'Points for planning, hours range for reporting, reviewed after two sprints' });
rel.saveDelegation(db, { ownerId: daniel, result: 'September timesheets complete and submitted', purpose: 'Billing closes on the 20th', guidelines: 'Chase by Friday; flag gaps to me', actionId: t6 });
rel.saveDelegation(db, { ownerId: alex, result: 'Pilot user guide outline agreed with two pilot users', purpose: 'Pilot users can start without training', guidelines: 'Use real tasks; keep it under 10 pages' });
rel.saveVoicePlan(db, { personId: alex, strengths: 'Patient with stakeholders; spots gaps in requirements', action: 'Let Alex lead the next estimation session; I only ask questions', purpose: 'A team that estimates well without me' });

// ---- Demo external calendars: copies only, no real secret link (so they are never retrieved) ----
const google = db.insert('external_calendar_connection', { provider: 'Google Calendar', account_identifier: 'bernard.sample@example.com', calendar_name: 'Work', connection_status: 'Connected', last_refreshed_at: db.stamp() }, 'Planner');
const outlook = db.insert('external_calendar_connection', { provider: 'Microsoft Outlook', account_identifier: 'bernard.sample@example.org', calendar_name: 'Calendar', connection_status: 'Needs re-authorisation', last_refreshed_at: new Date(Date.now() - 20 * 3600_000).toISOString(), last_error: 'The calendar link was refused. It may have been reset; copy the secret address again.' }, 'Planner');
const ext = (conn: string, ref: string, title: string, date: string, s: string, e: string, endDate = date) =>
  db.insert('external_calendar_event', { connection_id: conn, provider_event_reference: ref, title, start_at: `${date}T${s}`, end_at: `${endDate}T${e}`, retrieved_at: db.stamp(), is_current: 1 }, 'Planner');
for (let i = 0; i < 5; i++) ext(google, `standup#${i}`, 'Team stand-up', addDays(ws, i), '15:00', '15:30');
ext(outlook, 'vendor-sync', 'Vendor sync', t, '09:30', '10:00');
ext(outlook, 'steerco', 'Steering committee', addDays(ws, 3), '10:00', '12:00');
ext(outlook, 'leave', 'Half-day leave', addDays(ws, 4), '14:00', '18:00');
ext(google, 'offsite', 'Team offsite', addDays(ws, 9), '00:00', '00:00', addDays(ws, 10));
syncConflicts(db, addDays(ws, -7), addDays(ws, 14));

// ---- Tier 5: history for reviews and the indicator trend ----
for (const [weeksAgo, done, total] of [[4, 3, 5], [3, 2, 5], [2, 3, 4], [1, 2, 4]] as const) {
  const w = addDays(ws, -7 * weeksAgo);
  for (let i = 0; i < total; i++) {
    const id = plan.saveBigRock(db, { weekStart: w, roleId: [r1, r2, r4, r5][i % 4], title: `Week ${weeksAgo} priority ${i + 1}`, result: 'Done as planned' });
    if (i < done) plan.updateBigRock(db, id, { status: 'Completed' });
  }
}
db.insert('weekly_review', { weekly_plan_id: plan.ensureWeek(db, addDays(ws, -7)), advanced_what_mattered: 'Mostly: the specs moved, rides slipped', obstacles: 'Too many ad-hoc vendor calls', changes_for_next_week: 'Book admin work into a calendar slot; keep Saturday evening phone-free.' });
// ---- Planner gaps: a few trackers with recent values ----
const sleep = db.insert('tracker', { name: 'Sleep', kind: 'Number', unit: 'hours', sort_order: 1, is_active: 1 });
const water = db.insert('tracker', { name: 'Water', kind: 'Number', unit: 'glasses', sort_order: 2, is_active: 1 });
const walked = db.insert('tracker', { name: 'Walked outside', kind: 'Yes/No', sort_order: 3, is_active: 1 });
for (let i = 1; i <= 6; i++) {
  const d = addDays(t, -i);
  db.insert('tracker_entry', { tracker_id: sleep, entry_date: d, value: String([7, 6.5, 7.5, 6, 8, 7][i - 1]) });
  db.insert('tracker_entry', { tracker_id: water, entry_date: d, value: String([6, 8, 5, 7, 6, 8][i - 1]) });
  db.insert('tracker_entry', { tracker_id: walked, entry_date: d, value: i % 2 ? 'Yes' : 'No' });
}
db.insert('goal_review', { goal_id: g1, reviewed_on: addDays(t, -8), progress_assessment: 'Scope and workflow specifications drafted; data specification under review.', decision: 'Continue' });
db.insert('goal_review', { goal_id: g6, reviewed_on: addDays(t, -16), progress_assessment: 'No time this quarter while the pilot is running.', decision: 'Pause' });
db.close();
console.log(`[my-compass] demo data written to ${file} (today = ${t}, week of ${ws}). Run: npm run dev:demo`);
