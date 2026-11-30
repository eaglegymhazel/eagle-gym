/* eslint-disable @typescript-eslint/no-require-imports -- Render real customer notices with isolated data; no remote services. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
function load(file, mocks = {}) {
 const mod = { exports: {} };
 const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
 vm.runInNewContext('(function(require,module,exports){' + code + '\n})', { Date, Intl })(name => {
  if (name.endsWith('.css')) return { __esModule: true, default: {} };
  if (name === 'next/link') return { __esModule: true, default: 'a' };
  return name in mocks ? mocks[name] : require(name);
 }, mod, mod.exports);
 return mod.exports;
}
const Notice = load('components/OutstandingPaymentNotice.tsx');
const renderNotice = statuses => renderToStaticMarkup(React.createElement(Notice.default, { statuses }));
test('payment notice appears only for confirmed past-due or unpaid subscription status', () => {
 for (const status of ['past_due', 'unpaid']) {
  const html = renderNotice([status]);
  assert.match(html, /Your payment needs attention/);
  assert.match(html, /href="\/contact"/);
  assert.match(html, /Contact us/);
 }
 for (const status of ['active', 'trialing', 'canceled', 'incomplete', 'paused', null, undefined]) assert.equal(renderNotice([status]), '');
 assert.equal(renderNotice([]), '');
});
const Card = load('components/AccountClassBookingCard.tsx', {
 './OutstandingPaymentNotice': Notice,
 '@/lib/classDisplay': { formatClassTimeRange: () => '5–6 pm' },
 '@/lib/nextBookedClass': { nextBookedClass: () => null },
}).default;
function card(programme, status, cancellationScheduled = false) {
 return renderToStaticMarkup(React.createElement(Card, {
  programme, childName: 'Test child', onViewBilling() {},
  bookings: [{ classId: 'own-class', weekday: 'Tuesday', startTime: '17:00', endTime: '18:00', durationMinutes: 60, stripeSubscriptionId: 'own-sub' }],
  subscriptions: [{ subscriptionId: 'own-sub', subscriptionStatus: status, cancellationScheduled, currency: 'gbp', payments: [], nextPayment: null, subscriptionEndsAt: 1800000000 }],
 }));
}
test('both programme cards retain a visible payment notice alongside scheduled cancellation', () => {
 for (const programme of ['competition', 'recreational']) {
  const html = card(programme, 'past_due', true);
  assert.match(html, /Cancellation scheduled/);
  assert.match(html, /Your payment needs attention/);
  assert(html.indexOf('Your payment needs attention') > html.indexOf('</details>'), 'notice stays outside the collapsed class details');
 }
});
test('one affected booking card does not add a payment warning to a healthy booking card', () => {
 assert.match(card('competition', 'unpaid'), /Your payment needs attention/);
 assert.doesNotMatch(card('recreational', 'active'), /Your payment needs attention/);
});
