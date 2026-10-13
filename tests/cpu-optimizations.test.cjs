/* eslint-disable @typescript-eslint/no-require-imports -- Run actual modules with isolated auth fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { NextRequest } = require('next/server')
const { unstable_doesMiddlewareMatch: unstable_doesProxyMatch } = require('next/experimental/testing/server')

function load(file, mocks = {}, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, {
    process, Headers, crypto: require('node:crypto').webcrypto, ...globals,
  })(name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), mod, mod.exports)
  return mod.exports
}

test('proxy excludes existing asset bypasses but retains pages, APIs and site gate', async () => {
  let gateEnabled = false; let authChecks = 0
  const { proxy, config } = load('proxy.ts', {
    '@supabase/ssr': { createServerClient: () => ({ auth: { getUser: async () => { authChecks++ } } }) },
    '@/lib/authValidationDebug': { logAuthValidation() {}, getServerAuthRequestKey() {} },
    '@/lib/siteGate': { SITE_GATE_COOKIE: 'gate', isSiteGateEnabled: () => gateEnabled, isValidSiteGateToken: async () => false },
  })
  for (const url of ['/_next/static/app.js', '/_next/image?url=x', '/brand/logo.png', '/favicon.ico', '/robots.txt', '/sitemap.xml']) {
    assert.equal(unstable_doesProxyMatch({ config, url }), false, url)
  }
  for (const url of ['/', '/login', '/book', '/admin', '/api/auth/role', '/api/account/email']) {
    assert.equal(unstable_doesProxyMatch({ config, url }), true, url)
  }
  const request = url => new NextRequest(`https://example.com${url}`, { headers: { cookie: 'sb-test-auth-token=token' } })
  for (const url of ['/api/auth/role', '/api/account/email']) {
    const response = await proxy(request(url))
    assert.equal(response.status, 200)
  }
  assert.equal(authChecks, 0)
  const oldEnv = { ...process.env }
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.com'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test'
    await proxy(request('/other-protected-route'))
    assert.equal(authChecks, 1)
    gateEnabled = true
    for (const url of ['/api/auth/role', '/api/account/email', '/book']) {
      const response = await proxy(request(url))
      assert.equal(response.status, 307)
      assert.equal(new URL(response.headers.get('location')).pathname, '/site-access')
    }
  } finally { process.env = oldEnv }
})

test('registration precheck preserves generic success and required-email validation without Auth calls', async () => {
  const { POST } = load('app/api/auth/check-email/route.ts')
  const oldEnv = { ...process.env }
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.com'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test'
    for (const email of ['existing@example.com', 'new@example.com']) {
      const result = await POST(new NextRequest('https://example.com/api/auth/check-email', { method: 'POST', body: JSON.stringify({ email }) }))
      assert.equal(result.status, 200)
      assert.equal((await result.json()).ok, true)
    }
    const result = await POST(new NextRequest('https://example.com/api/auth/check-email', { method: 'POST', body: '{"email":" "}' }))
    assert.equal(result.status, 400)
  } finally { process.env = oldEnv }
})

test('AuthProvider loads initial role once and retains refresh and sign-out events', async () => {
  const effects = []; const state = []; let callback; let requests = 0; let unsubscribed = false
  const react = { ...require('react'),
    useState: initial => { const index = state.length; state.push(initial); return [initial, value => { state[index] = value }] },
    useEffect: effect => effects.push(effect), useMemo: fn => fn(),
  }
  const { AuthProvider } = load('app/components/auth/AuthProvider.tsx', {
    react,
    '@/lib/supabaseClient': { supabase: { auth: { onAuthStateChange: cb => {
      callback = cb; return { data: { subscription: { unsubscribe() { unsubscribed = true } } } }
    } } } },
  }, { fetch: async () => { requests++; return { ok: true, json: async () => ({ role: 'admin' }) } } })
  AuthProvider({ children: null })
  const cleanup = effects[0]()
  const session = { user: { id: 'one' } }
  await callback('INITIAL_SESSION', session)
  assert.equal(requests, 1)
  assert.equal(state[2], 'admin')
  assert.equal(state[3], false)
  await callback('TOKEN_REFRESHED', session)
  assert.equal(requests, 2)
  await callback('SIGNED_OUT', null)
  assert.equal(state[1], null)
  assert.equal(state[2], null)
  cleanup()
  assert.equal(unsubscribed, true)
  await callback('SIGNED_IN', session)
  assert.equal(requests, 2)
})

test('birthday date and time output remains unchanged across seasons and times', () => {
  const { getBirthdayPartySlotDisplay } = load('lib/server/birthdayPartyBookings.ts', {
    'server-only': {}, '@/lib/admin': { supabaseAdmin: {} },
  })
  for (const slotDate of ['2026-03-29', '2026-10-25', '2027-01-01']) {
    for (const [startTime, endTime] of [['00:00', '12:00'], ['13:30', '15:00']]) {
      const result = getBirthdayPartySlotDisplay({ slotDate, startTime, endTime })
      const formatTime = value => new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' })
        .format(new Date(`1970-01-01T${value}:00Z`)).replace(':00', '').replace(' ', '').toLowerCase()
      assert.equal(result.formattedDate, new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${slotDate}T12:00:00Z`)))
      assert.equal(result.formattedTime, `${formatTime(startTime)}-${formatTime(endTime)}`)
    }
  }
})
