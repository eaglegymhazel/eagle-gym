/* eslint-disable @typescript-eslint/no-require-imports -- Read-only service inspection. */
// Runs the actual recovery code with read-only database/Stripe facades. Writes
// are recorded as proposed actions, never passed to either remote service.
require('@next/env').loadEnvConfig(process.cwd());
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'), ts = require('typescript');
const Stripe = require('stripe'), { createClient } = require('@supabase/supabase-js');
const TEST_ACCOUNT = 'a1fb68e0-1b7f-4531-ac07-3bee2da1e42d';
const enrolled = ['active', 'confirmed', 'current'];
async function inspect() {
 assert(process.argv.includes('--live-read-only'), 'Specify --live-read-only to inspect live state without changes.');
 const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
 const initial = [];
 for (let start = 0;; start += 500) {
  const { data, error } = await db.from('Bookings').select('id,accountId,childId,classId,status,bookingType,stripeSubscriptionId,stripeCustomerId').in('status', enrolled).order('id').range(start, start + 499);
  if (error) throw Error(error.message);
  initial.push(...data); if (data.length < 500) break;
 }
 const proposedDatabaseWrites = [], proposedStripeWrites = [], subscriptionReads = [];
 const query = (builder, proposal) => new Proxy(builder, { get(target, key) {
  if (key === 'then') return (resolve, reject) => target.then(result => {
   if (!result.error && proposal) proposedDatabaseWrites.push({ ...proposal, bookingIds: (result.data ?? []).map(row => row.id) });
   return result;
  }).then(resolve, reject);
  if (['insert', 'update', 'upsert', 'delete', 'rpc'].includes(key)) throw Error('Unexpected database mutation blocked: ' + key);
  if (key === 'select' && proposal) return () => query(target, proposal);
  const value = target[key];
  return typeof value === 'function' ? (...args) => query(value.apply(target, args), proposal) : value;
 } });
 const readonlyDb = { from(table) {
  return {
   select: (...args) => query(db.from(table).select(...args)),
   update: values => {
    assert.equal(table, 'Bookings'); assert.equal(values.status, 'cancelled');
    return query(db.from(table).select('id'), { table, values });
   },
  };
 } };
 const modules = new Map();
 function load(file) {
  if (modules.has(file)) return modules.get(file);
  const loaded = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const files = {
   '@/lib/membershipPolicy': 'lib/membershipPolicy.ts',
   '@/lib/enrolledBookingStatus': 'lib/enrolledBookingStatus.ts',
   './cancelSubscriptionBookings': 'lib/server/cancelSubscriptionBookings.ts',
   './classCancellation': 'lib/server/classCancellation.ts',
  };
  vm.runInNewContext('(function(require,module,exports){' + code + '\n})', { Date, Error, console, Buffer, process })(name => {
   if (name === 'server-only' || ['@/lib/classDisplay', './classes', './competitionStripePricing', './subscriptionManagement'].includes(name)) return {};
   if (name === '@/lib/admin') return { supabaseAdmin: readonlyDb };
   if (name === 'next/cache') return { revalidateTag() {} };
   return files[name] ? load(files[name]) : require(name);
  }, loaded, loaded.exports);
  modules.set(file, loaded.exports); return loaded.exports;
 }
 const engine = load('lib/server/cancellationReconciliation.ts');
 const results = [], verifiedTestSubscriptions = [];
 for (const [programme, prefix] of [['competition', 'COMP'], ['recreational', 'REC']]) {
  const key = process.env[`LIVE_${prefix}_STRIPE_SECRET_KEY`]?.trim();
  assert(key?.startsWith('sk_live_'), 'Live read-only key missing for ' + programme);
  const stripe = new Stripe(key, { apiVersion: '2026-01-28.clover', maxNetworkRetries: 1, timeout: 15000 });
  const cache = new Map();
  const facade = {
   subscriptions: { retrieve: async id => {
    if (!cache.has(id)) cache.set(id, stripe.subscriptions.retrieve(id).then(sub => {
     assert(sub.livemode); subscriptionReads.push({ programme, id, status: sub.status, cancelAt: sub.cancel_at, endedAt: sub.ended_at }); return sub;
    }));
    return cache.get(id);
   } },
   subscriptionSchedules: {
    retrieve: id => stripe.subscriptionSchedules.retrieve(id),
    update: async (id, values) => { proposedStripeWrites.push({ programme, id, action: 'updateScheduleMetadata', values }); return { id }; },
    release: async id => { proposedStripeWrites.push({ programme, id, action: 'releaseSchedule' }); return { id }; },
   },
  };
  console.log('Inspecting live ' + programme + ' subscriptions (GET requests only)...');
  const result = await engine.reconcileCancellationBookings({ stripe: facade, programme, livemode: true, deadline: Date.now() + 300000 });
  // TEST fixtures live in the same DB. Classify only the explicitly authorized
  // test account's resource errors using TEST GETs; never infer cancellation.
  const testKey = process.env[`TEST_${prefix}_STRIPE_SECRET_KEY`]?.trim();
  if (testKey?.startsWith('sk_test_')) {
   const testStripe = new Stripe(testKey, { apiVersion: '2026-01-28.clover' });
   for (const failure of result.failures) {
    const linked = initial.filter(b => b.stripeSubscriptionId === failure.subscriptionId && b.bookingType === programme);
    if (!linked.length || linked.some(b => b.accountId !== TEST_ACCOUNT)) continue;
    try {
     const sub = await testStripe.subscriptions.retrieve(failure.subscriptionId); assert(!sub.livemode);
     verifiedTestSubscriptions.push({ programme, subscriptionId: sub.id, bookingIds: linked.map(b => b.id), status: sub.status });
    } catch { /* Unknown link remains a reported failure. */ }
   }
  }
  results.push({ programme, ...result });
  console.log(programme + ': ' + result.checked + ' checked; ' + result.failures.length + ' reported exceptions; complete=' + result.complete);
 }
 const ids = new Set(proposedDatabaseWrites.flatMap(w => w.bookingIds));
 const report = {
  inspectedAt: new Date().toISOString(), readOnly: true, activated: false,
  enrolledBookings: initial.length, results, liveSubscriptionStatuses: subscriptionReads.reduce((out, sub) => { out[sub.status] = (out[sub.status] ?? 0) + 1; return out; }, {}),
  proposedDatabaseWrites, proposedStripeWrites,
  affectedBookings: initial.filter(b => ids.has(b.id)), verifiedTestSubscriptions,
  missingSubscriptionLinks: initial.filter(b => !b.stripeSubscriptionId),
  missingCustomerLinks: initial.filter(b => b.stripeSubscriptionId && !b.stripeCustomerId),
 };
 fs.mkdirSync('.local-test-logs', { recursive: true });
 const output = path.resolve('.local-test-logs/cancellation-recovery-impact.json');
 fs.writeFileSync(output, JSON.stringify(report, null, 2).replace(/sk_(?:live|test)_[A-Za-z0-9_]+/g, '[redacted]'));
 console.log(JSON.stringify({ report: output, enrolledBookings: initial.length, affectedBookings: ids.size, proposedStripeWrites: proposedStripeWrites.length, verifiedTestSubscriptions: verifiedTestSubscriptions.length, liveSubscriptionStatuses: report.liveSubscriptionStatuses, complete: results.every(r => r.complete) }, null, 2));
}
inspect().catch(error => { console.error(String(error.message).replace(/sk_(?:live|test)_[A-Za-z0-9_]+/g, '[redacted]')); process.exitCode = 1; });
