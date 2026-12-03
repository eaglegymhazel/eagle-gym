/* eslint-disable @typescript-eslint/no-require-imports -- Service-isolated cancellation recovery tests. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
function load(file, mocks = {}, env = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext('(function(require,module,exports){' + code + '\n})', { process: { env }, console: { info() {}, error() {} }, Date, Buffer, Request, URL, Headers, crypto: require('node:crypto').webcrypto })(name => {
    if (name === 'server-only') return {};
    if (name === '@/lib/membershipPolicy') return load('lib/membershipPolicy.ts');
    if (name in mocks) return mocks[name];
    if (name === '@/lib/enrolledBookingStatus') return load('lib/enrolledBookingStatus.ts');
    return require(name);
  }, mod, mod.exports);
  return mod.exports;
}
const booking = (id, status = 'active', sub = 'sub_end', customer = 'cus_qa') => ({ id, status, stripeSubscriptionId: sub, stripeCustomerId: customer, accountId: 'parent', bookingType: 'competition' });
const subscription = (id = 'sub_end', status = 'canceled') => ({ id, status, customer: 'cus_qa', livemode: false, ended_at: 1798761600, schedule: null, metadata: { accountId: 'parent' } });
function fixture(rows, options = {}) {
  const calls = { tags: 0, retrieve: [], schedules: [], reconciled: [], writes: 0 };
  const db = { from() {
    const filters = []; let update, limit = Infinity;
    const q = {
      select() { return q; }, order() { return q; },
      eq(k, v) { filters.push(r => r[k] === v); return q; },
      in(k, values) { filters.push(r => values.includes(r[k])); return q; },
      not(k) { filters.push(r => r[k] != null); return q; },
      gt(k, v) { filters.push(r => r[k] > v); return q; },
      limit(n) { limit = n; return q; }, update(value) { update = value; return q; },
      then(resolve) {
        if (options.dbError) return Promise.resolve({ data: null, error: { message: 'database unavailable' } }).then(resolve);
        const selected = rows.filter(r => filters.every(f => f(r))).sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit);
        if (update) { calls.writes++; selected.forEach(r => Object.assign(r, update)); }
        return Promise.resolve({ data: selected.map(r => ({ ...r })), error: null }).then(resolve);
      },
    }; return q;
  } };
  const cleanup = load('lib/server/cancelSubscriptionBookings.ts', { '@/lib/admin': { supabaseAdmin: db }, 'next/cache': { revalidateTag: () => calls.tags++ } });
  const stripe = { subscriptions: { retrieve: async id => {
    calls.retrieve.push(id);
    if (options.stripeError) throw Error(options.stripeError);
    return options.sub ? options.sub(id) : subscription(id);
  } }, subscriptionSchedules: { retrieve: async id => { calls.schedules.push(id); return options.schedule; } } };
  const api = load('lib/server/cancellationReconciliation.ts', {
    '@/lib/admin': { supabaseAdmin: db }, './cancelSubscriptionBookings': cleanup,
    './classCancellation': { reconcileClassCancellation: async (_stripe, schedule) => { calls.reconciled.push(schedule.id); if (options.classError) throw Error('Class state mismatch'); } },
  });
  return { rows, calls, cleanup, run: overrides => api.reconcileCancellationBookings({ stripe, programme: 'competition', livemode: false, ...overrides }) };
}
test('missed full cancellation removes all register statuses, preserving other bookings and history', async () => {
  const f = fixture([booking('1'), booking('2', 'confirmed'), booking('3', 'current'), booking('4', 'active', 'sub_keep'), booking('5', 'cancelled'), booking('6', 'pending'), booking('7', 'active', 'sub_end', 'cus_other')], { sub: id => subscription(id, id === 'sub_keep' ? 'active' : 'canceled') });
  // Foreign customer row fails ownership when encountered separately, and is
  // never updated by cleanup for the verified subscription/customer pair.
  const result = await f.run();
  assert.equal(result.cancelledBookings, 3);
  assert.equal(result.failures.length, 1);
  assert(f.rows.slice(0, 3).every(r => r.status === 'cancelled' && !r.autoRenew));
  assert.equal(f.rows[0].cancelledAt, '2027-01-01T00:00:00.000Z');
  assert.equal(f.rows[3].status, 'active'); assert.equal(f.rows[4].cancelledAt, undefined);
  assert.equal(f.rows[5].status, 'pending'); assert.equal(f.rows[6].status, 'active');
  await f.run(); assert.equal(f.calls.writes, 1);
});
test('scheduled notice and unpaid subscriptions are not ended by the recovery job', async () => {
  for (const status of ['active', 'past_due', 'unpaid', 'paused', 'incomplete_expired']) {
    const f = fixture([booking('1')], { sub: id => ({ ...subscription(id, status), cancel_at: 1 }) });
    const result = await f.run(); assert.equal(result.failures.length, 0); assert.equal(f.rows[0].status, 'active'); assert.equal(f.calls.writes, 0);
  }
});
test('missing Stripe resources and network failures retain enrollment and report failure', async () => {
  for (const message of ['No such subscription', 'Network timeout']) {
    const f = fixture([booking('1')], { stripeError: message });
    const result = await f.run(); assert.equal(result.failures.length, 1); assert.equal(f.calls.writes, 0);
  }
});
test('wrong mode, customer and account cannot remove a student', async () => {
  for (const changes of [{ livemode: true }, { customer: 'foreign' }, { metadata: { accountId: 'foreign' } }]) {
    const f = fixture([booking('1')], { sub: id => ({ ...subscription(id), ...changes }) });
    assert.equal((await f.run()).failures.length, 1); assert.equal(f.calls.writes, 0);
  }
});
test('cleanup refuses a subscription that has not actually ended', async () => {
  const f = fixture([booking('1')]); await assert.rejects(f.cleanup.cancelSubscriptionBookings(subscription('sub_end', 'active')), /has not ended/); assert.equal(f.calls.writes, 0);
});
test('recovery paginates beyond 200 enrollments while cancelling rows and retrieves each subscription once', async () => {
  const rows = Array.from({ length: 403 }, (_, i) => booking(String(i).padStart(4, '0'), 'active', 'sub_' + Math.floor(i / 2)));
  const f = fixture(rows), result = await f.run();
  assert.equal(result.cancelledBookings, 403); assert.equal(result.checked, 202); assert.equal(result.complete, true);
  assert.equal(new Set(f.calls.retrieve).size, 202); assert(f.rows.every(r => r.status === 'cancelled'));
});
test('TEST recovery account scope never retrieves another account or programme', async () => {
  const rows = [booking('1'), { ...booking('2', 'active', 'sub_other'), accountId: 'foreign' }, { ...booking('3', 'active', 'sub_rec'), bookingType: 'recreational' }];
  const f = fixture(rows); await f.run({ accountId: 'parent' }); assert.deepEqual(f.calls.retrieve, ['sub_end']); assert.equal(rows[1].status, 'active'); assert.equal(rows[2].status, 'active');
});
test('missed partial-cancellation event reconciles subscription metadata schedule after release', async () => {
  const schedule = { id: 'sched_qa', livemode: false, customer: 'cus_qa', subscription: null, released_subscription: 'sub_end', metadata: { kind: 'class-cancellation' } };
  const f = fixture([booking('1')], { schedule, sub: id => ({ ...subscription(id, 'active'), metadata: { accountId: 'parent', classCancellationScheduleId: schedule.id } }) });
  const result = await f.run(); assert.equal(result.classChangesChecked, 1); assert.deepEqual(f.calls.reconciled, ['sched_qa']); assert.equal(f.calls.writes, 0);
});
test('wrong schedule ownership and partial-change failures are reported without full cancellation', async () => {
  for (const foreign of [true, false]) {
    const f = fixture([booking('1')], { schedule: { id: 'sched_qa', livemode: false, customer: foreign ? 'foreign' : 'cus_qa', subscription: 'sub_end', metadata: { kind: 'class-cancellation' } }, sub: id => ({ ...subscription(id, 'active'), schedule: 'sched_qa' }), classError: true });
    const result = await f.run(); assert.equal(result.failures.length, 1); assert.equal(f.calls.writes, 0);
  }
});
test('database errors and incomplete scans cannot return successful reconciliation', async () => {
  await assert.rejects(fixture([booking('1')], { dbError: true }).run(), /scan enrolled/);
  const f = fixture([booking('1')]); assert.equal((await f.run({ deadline: Date.now() - 1 })).complete, false); assert.equal(f.calls.writes, 0);
});
function cron(env, results = []) {
  let calls = 0;
  const api = load('app/api/cron/cancellations/route.ts', {
    '@/lib/server/subscriptionManagement': { billingStripe: () => ({}) },
    '@/lib/server/cancellationReconciliation': { reconcileCancellationBookings: async options => { calls++; assert.equal(options.livemode, env.NODE_ENV === 'production'); if (env.NODE_ENV !== 'production') assert.equal(options.accountId, 'parent'); return results.shift() ?? { complete: true, failures: [] }; } },
  }, env);
  return { calls: () => calls, run: token => api.GET(new Request('http://localhost/api/cron/cancellations', { headers: token ? { authorization: token } : {} })) };
}
test('cron requires its secret and development account scope before any Stripe access', async () => {
  for (const [env, token, status] of [[{}, '', 503], [{ CRON_SECRET: 'secret' }, 'Bearer wrong', 401], [{ CRON_SECRET: 'secret' }, '', 401], [{ CRON_SECRET: 'secret' }, 'Bearer secret', 503]]) {
    const f = cron(env); assert.equal((await f.run(token)).status, status); assert.equal(f.calls(), 0);
  }
});
test('authenticated cron checks both programmes and exposes failures for scheduler alerts', async () => {
  const env = { CRON_SECRET: 'secret', CANCELLATION_RECONCILIATION_TEST_ACCOUNT_ID: 'parent' };
  const success = cron(env); assert.equal((await success.run('Bearer secret')).status, 200); assert.equal(success.calls(), 2);
  for (const result of [{ complete: true, failures: [{ reason: 'Stripe unavailable' }] }, { complete: false, failures: [] }]) {
    const f = cron(env, [result]); assert.equal((await f.run('Bearer secret')).status, 503); assert.equal(f.calls(), 2);
  }
  const live = cron({ CRON_SECRET: 'secret', NODE_ENV: 'production' });
  assert.equal((await live.run('Bearer secret')).status, 200); assert.equal(live.calls(), 2);
});
test('recreational recovery uses the same ended-subscription rule and retains an active second subscription', async () => {
  const rows = [ { ...booking('1', 'current'), bookingType: 'recreational' }, { ...booking('2', 'active', 'sub_keep'), bookingType: 'recreational' } ];
  const f = fixture(rows, { sub: id => subscription(id, id === 'sub_keep' ? 'active' : 'canceled') });
  const result = await f.run({ programme: 'recreational' });
  assert.equal(result.cancelledBookings, 1); assert.equal(rows[0].status, 'cancelled'); assert.equal(rows[1].status, 'active');
});
test('cron reaches its secret check through the private-site gate without weakening ordinary routes', async () => {
  const { NextRequest } = require('next/server'); let sessions = 0;
  const api = load('proxy.ts', {
    '@/lib/maintenancePage': { maintenanceHtml: '<h1>Maintenance</h1>' },
    '@supabase/ssr': { createServerClient: () => { sessions++; throw Error('Cron must use its own authorization'); } },
    '@/lib/authValidationDebug': {},
    '@/lib/siteGate': { SITE_GATE_COOKIE: 'site_gate', isSiteGateEnabled: () => true, isValidSiteGateToken: async () => false },
  });
  const cronResponse = await api.proxy(new NextRequest('http://localhost/api/cron/cancellations'));
  assert.equal(cronResponse.status, 200); assert.equal(cronResponse.headers.get('location'), null); assert.equal(sessions, 0);
  const pageResponse = await api.proxy(new NextRequest('http://localhost/account'));
  assert.equal(pageResponse.status, 503); assert.equal(pageResponse.headers.get('location'), null);
});
