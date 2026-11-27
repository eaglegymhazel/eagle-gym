// Local isolated PostgreSQL verification. No application credentials are read.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { PGlite } = require(path.join(os.tmpdir(), 'EagleGym-archive-qa/node_modules/@electric-sql/pglite'));
(async () => {
 const db = new PGlite();
 const admin = '10000000-0000-4000-8000-000000000001', parent = '10000000-0000-4000-8000-000000000002', child = '10000000-0000-4000-8000-000000000003';
 try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.web_accounts(auth_user_id uuid,role text);
    CREATE TABLE public."Bookings"(id uuid PRIMARY KEY,"accountId" uuid,"childId" uuid,"bookingType" text,status text,"stripeSubscriptionId" text,"stripeCustomerId" text,"updatedAt" timestamptz);`);
  await db.query('INSERT INTO public.web_accounts VALUES($1,$2)', [admin, 'admin']);
  const migration = fs.readFileSync(path.join(__dirname, '../sql/admin_subscription_link_audit.sql'), 'utf8');
  await db.exec(migration);
  let serial = 10;
  const add = async (status = 'active') => { const id = '10000000-0000-4000-8000-' + String(serial++).padStart(12,'0'); await db.query('INSERT INTO public."Bookings"(id,"accountId","childId","bookingType",status) VALUES($1,$2,$3,$4,$5)', [id,parent,child,'competition',status]); return id; };
  const link = (id, overrides = {}) => db.query('SELECT public.link_booking_stripe_subscription($1,$2,$3,$4,$5,$6,$7,$8) AS id', [id,overrides.parent??parent,child,'competition',overrides.sub??'sub_fixture','cus_fixture',overrides.admin??admin,overrides.reviewed??true]);
  const id = await add();
  assert.equal((await link(id)).rows[0].id, id);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public."BookingSubscriptionLinkAudit"')).rows[0].n, 1);
  const audit = (await db.query('SELECT * FROM public."BookingSubscriptionLinkAudit"')).rows[0]; assert.equal(audit.adminAuthUserId, admin); assert.equal(audit.bookingId, id);
  await assert.rejects(link(id), /booking changed/);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public."BookingSubscriptionLinkAudit"')).rows[0].n, 1);
  for (const status of ['confirmed','current']) await link(await add(status));
  const blocked = await add();
  await assert.rejects(link(blocked,{reviewed:false}), /Billing review/);
  await assert.rejects(link(blocked,{admin:parent}), /Admin access/);
  await assert.rejects(link(blocked,{parent:child}), /booking changed/);
  await assert.rejects(link(blocked,{sub:'not_a_subscription'}), /Invalid Stripe/);
  await assert.rejects(link(await add('cancelled')), /booking changed/);
  // A failed audit INSERT must roll back the booking UPDATE too.
  await db.exec(`ALTER TABLE public."BookingSubscriptionLinkAudit" ADD CONSTRAINT force_audit_failure CHECK ("stripeSubscriptionId" <> 'sub_fail');`);
  await assert.rejects(link(blocked,{sub:'sub_fail'}), /force_audit_failure/);
  assert.equal((await db.query('SELECT "stripeSubscriptionId" FROM public."Bookings" WHERE id=$1',[blocked])).rows[0].stripeSubscriptionId, null);
  await db.exec('ALTER TABLE public."BookingSubscriptionLinkAudit" DROP CONSTRAINT force_audit_failure');
  await db.exec('SET ROLE anon');
  await assert.rejects(link(blocked), /permission denied/);
  await db.exec('RESET ROLE');
  // Audit history does not prevent the booking's later move into its archive.
  await db.query('DELETE FROM public."Bookings" WHERE id=$1',[id]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public."BookingSubscriptionLinkAudit" WHERE "bookingId"=$1',[id])).rows[0].n, 1);
  await db.exec(migration);
  console.log('Atomic link/audit, admin permission, explicit billing review, stale/duplicate link rejection, all enrolled statuses, failed-audit rollback, audit retention and repeat migration checks passed.');
 } finally { await db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
