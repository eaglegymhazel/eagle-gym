// Isolated PostgreSQL test. Uses only the temporary PGlite installation; never
// reads app credentials or connects to Supabase or Stripe.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { PGlite } = require(path.join(os.tmpdir(), 'EagleGym-archive-qa/node_modules/@electric-sql/pglite'));
(async () => {
 const db = new PGlite();
 try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
   CREATE SCHEMA maintenance;
   CREATE TABLE maintenance.job_logs(job_name text,deleted_completed int,deleted_stale int);
   CREATE TABLE public."WaitlistEntries"(id text PRIMARY KEY,status text,timestamp timestamptz,"resolvedAt" timestamptz,notes text);
   INSERT INTO public."WaitlistEntries" VALUES
    ('waiting','waiting',now()-interval '2 years',NULL,NULL),
    ('offered','offered',now()-interval '2 years',NULL,NULL),
    ('unknown','unknown_status',now()-interval '2 years',NULL,NULL),
    ('old_resolved','completed',now()-interval '2 years',now()-interval '7 months',NULL),
    ('recent_resolved','cancelled',now()-interval '2 years',now()-interval '1 month',NULL),
    ('missing_date','fulfilled',now()-interval '2 years',NULL,NULL),
    ('reopen','declined',now()-interval '2 years',now()-interval '7 months',NULL);`);
  const migration = fs.readFileSync(path.join(__dirname, '../sql/waitlist_cleanup_resolved_only.sql'), 'utf8');
  await db.exec(migration);
  const cases = await db.query(`WITH examples(label,status,resolved,asof,expected) AS (VALUES
    ('waiting stays','waiting','2020-01-01 12:00+00'::timestamptz,'2026-11-26 12:00+00'::timestamptz,false),
    ('offered stays','offered','2020-01-01 12:00+00','2026-11-26 12:00+00',false),
    ('unknown stays','unexpected','2020-01-01 12:00+00','2026-11-26 12:00+00',false),
    ('missing date stays','completed',NULL,'2026-11-26 12:00+00',false),
    ('null status stays',NULL,'2020-01-01 12:00+00','2026-11-26 12:00+00',false),
    ('exact six months','completed','2026-05-26 12:00+01','2026-11-26 12:00+00',true),
    ('one second early','completed','2026-05-26 12:00+01','2026-11-26 11:59:59+00',false),
    ('month end clamps','cancelled','2026-08-31 12:00+01','2027-02-28 12:00+00',true),
    ('leap February','removed','2027-08-31 12:00+01','2028-02-29 12:00+00',true),
    ('alternate spelling',' CANCELED ','2020-01-01 12:00+00','2026-11-26 12:00+00',true)
   ) SELECT label,expected,maintenance.waitlist_ready_for_cleanup(status,resolved,asof) AS actual FROM examples;`);
  for (const row of cases.rows) assert.equal(row.actual, row.expected, row.label);
  const resolution = async id => (await db.query('SELECT "resolvedAt" FROM public."WaitlistEntries" WHERE id=$1', [id])).rows[0].resolvedAt;
  assert(await resolution('missing_date'));
  await db.exec(`UPDATE public."WaitlistEntries" SET status='waiting' WHERE id='reopen';`);
  assert.equal(await resolution('reopen'), null);
  await db.exec(`INSERT INTO public."WaitlistEntries"(id,status,timestamp,"resolvedAt") VALUES('no_backdating','completed',now()-interval '2 years','2000-01-01');`);
  assert(new Date(await resolution('no_backdating')).getFullYear() > 2020);
  await db.exec('SELECT maintenance.purge_waitlist_entries();');
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM public."WaitlistEntries" WHERE id='old_resolved'`)).rows[0].n, 0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public."WaitlistEntries"')).rows[0].n, 7);
  const dateBefore = await resolution('recent_resolved');
  await db.exec(`UPDATE public."WaitlistEntries" SET notes='new note',"resolvedAt"='2000-01-01' WHERE id='recent_resolved'`);
  assert.equal(new Date(await resolution('recent_resolved')).getTime(), new Date(dateBefore).getTime());
  await db.exec(`UPDATE public."WaitlistEntries" SET status='fulfilled' WHERE id='reopen'; SELECT maintenance.purge_waitlist_entries();`);
  assert(await resolution('reopen')); assert.equal((await db.query('SELECT count(*)::int AS n FROM public."WaitlistEntries"')).rows[0].n, 7);
  await db.exec(migration);
  await db.exec('SELECT maintenance.purge_waitlist_entries();');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public."WaitlistEntries"')).rows[0].n, 7);
  await db.exec(`GRANT INSERT,SELECT ON public."WaitlistEntries" TO service_role;
   SET ROLE service_role;
   INSERT INTO public."WaitlistEntries"(id,status) VALUES('service_insert','completed');
   RESET ROLE;`);
  assert(await resolution('service_insert'));
  console.log('10 retention cases passed; active/offered/unknown entries preserved, old resolved removed, reopening resets retention, recent resolution/backdating protected, and migration/repeated runs safe.');
 } finally { await db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
