/* eslint-disable @typescript-eslint/no-require-imports -- Test harness loads TypeScript with mocked database access. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { NextRequest } = require('next/server');

function load(file, mocks) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const compiledModule = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, {})(
    name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), compiledModule, compiledModule.exports
  );
  return compiledModule.exports;
}

function generator(tables, failTable) {
  return load('lib/server/adminContactLists.ts', {
    'server-only': {},
    '@/lib/admin': { supabaseAdmin: { from(table) {
      let rows = tables[table] ?? [];
      const query = {
        select() { return query; },
        eq(key, value) { rows = rows.filter(row => row[key] === value); return query; },
        order() { return query; },
        range(from, to) { rows = rows.slice(from, to + 1); return query; },
        in(key, values) { rows = rows.filter(row => values.includes(String(row[key]))); return query; },
        then(resolve, reject) { return Promise.resolve({ data: rows, error: table === failTable ? { message: 'Database failed' } : null }).then(resolve, reject); },
      };
      return query;
    } } },
  }).generateActiveAccountEmailList;
}

test('includes only active families and trims, deduplicates and sorts their emails', async () => {
  const generate = generator({
    Bookings: [{ childId: '1', status: 'active' }, { childId: '2', status: 'active' }, { childId: '3', status: 'cancelled' }, { childId: '4', status: 'active' }, { childId: '5', status: 'active' }, { childId: '1', status: 'active' }],
    Children: [{ id: '1', accountId: 'a' }, { id: '2', accountId: 'b' }, { id: '3', accountId: 'c' }, { id: '4', accountId: 'd' }, { id: '5', accountId: 'e' }],
    Accounts: [{ id: 'a', email: ' Z@example.com ' }, { id: 'b', email: 'z@example.com' }, { id: 'c', email: 'excluded@example.com' }, { id: 'd', email: 'a@example.com' }, { id: 'e', email: ' ' }],
  });
  const result = await generate();
  assert.equal(result.emailList, 'a@example.com, z@example.com');
  assert.equal(result.count, 2);
});

test('paginates bookings and chunks child and account lookups beyond 1000 rows', async () => {
  const ids = Array.from({ length: 1005 }, (_, index) => String(index));
  const result = await generator({
    Bookings: ids.map(id => ({ id, childId: id, status: 'active' })),
    Children: ids.map(id => ({ id, accountId: id })),
    Accounts: ids.map(id => ({ id, email: `${id}@example.com` })),
  })();
  assert.equal(result.count, 1005);
});

test('filters active programmes and includes mixed families in both lists', async () => {
  const generate = generator({
    Bookings: [
      { childId: '1', status: 'active', bookingType: 'competition' },
      { childId: '1', status: 'active', bookingType: 'recreational' },
      { childId: '2', status: 'active', bookingType: 'competition' },
      { childId: '3', status: 'active', bookingType: 'recreational' },
      { childId: '4', status: 'active', bookingType: 'competition' },
      { childId: '5', status: 'active', bookingType: 'recreational' },
      { childId: '6', status: 'cancelled', bookingType: 'competition' },
      { childId: '7', status: 'cancelled', bookingType: 'recreational' },
    ],
    Children: [
      { id: '1', accountId: 'both' },
      { id: '2', accountId: 'siblings' }, { id: '3', accountId: 'siblings' },
      { id: '4', accountId: 'comp' }, { id: '5', accountId: 'rec' },
      { id: '6', accountId: 'rec' }, { id: '7', accountId: 'comp' },
    ],
    Accounts: ['both', 'siblings', 'comp', 'rec'].map(id => ({ id, email: `${id}@example.com` })),
  });
  assert.equal((await generate('competition')).emailList, 'both@example.com, comp@example.com, siblings@example.com');
  assert.equal((await generate('recreational')).emailList, 'both@example.com, rec@example.com, siblings@example.com');
  assert.equal((await generate()).count, 4);
});

test('returns an empty list and rejects database failures instead of returning partial results', async () => {
  assert.equal((await generator({})()).count, 0);
  await assert.rejects(generator({}, 'Bookings')(), /Database failed/);
});

for (const [user, role, expected, audience] of [[null, 'admin', 401], [{ id: 'user' }, 'customer', 403], [{ id: 'user' }, 'admin', 200], [{ id: 'user' }, 'admin', 200, 'competition'], [{ id: 'user' }, 'admin', 200, 'recreational'], [{ id: 'user' }, 'admin', 400, 'invalid']]) {
  test(`endpoint enforces access and returns uncached responses (${expected})`, async () => {
    let generated = false;
    const { GET } = load('app/api/admin/contact-lists/route.ts', {
      '@/lib/server/authRouteClient': { createAuthRouteClient: () => ({
        supabase: { auth: { getUser: async () => ({ data: { user }, error: null }) } },
        applyCookies: response => { response.headers.set('Cache-Control', 'no-store'); return response; },
      }) },
      '@/lib/server/webAccountRole': { getWebAccountRoleForUser: async () => role, isAdminRole: value => value === 'admin' },
      '@/lib/server/adminContactLists': { generateActiveAccountEmailList: async (value) => { generated = true; assert.equal(value, audience ?? 'all'); return { emailList: 'a@example.com', count: 1 }; } },
    });
    const response = await GET(new NextRequest(`https://gym.test/api/admin/contact-lists${audience ? `?audience=${audience}` : ''}`));
    assert.equal(response.status, expected);
    assert.equal(generated, expected === 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  });
}
