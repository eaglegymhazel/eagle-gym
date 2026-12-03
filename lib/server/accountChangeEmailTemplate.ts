import { CANCELLATION_POLICY_HEADING, CANCELLATION_POLICY_TEXT } from '@/lib/membershipPolicy';
export type AccountChangeKind = 'classes-added' | 'class-cancelled' | 'subscription-cancelled' | 'class-restored' | 'subscription-reactivated' | 'card-updated';
export type AccountChangeEmail = {
  kind: AccountChangeKind;
  childName: string;
  programme: 'competition' | 'recreational';
  classes: string[];
  currency: string;
  monthlyAmount?: number;
  joiningAmount?: number;
  effectiveAt?: number;
  renewalAt?: number;
  payments?: { date: number; amount: number }[];
  card?: { brand: string; last4: string };
};
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function renderAccountChangeEmail(input: AccountChangeEmail, accountUrl: string) {
  const date = (n: number) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }).format(new Date(n * 1000));
  const money = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: input.currency }).format(n / 100);
  const titles: Record<AccountChangeKind, string> = {
    'classes-added': 'Your additional classes are confirmed',
    'class-cancelled': 'Your class cancellation is scheduled',
    'subscription-cancelled': 'Your cancellation is scheduled',
    'class-restored': 'Your class booking will continue',
    'subscription-reactivated': 'Your subscription has been reactivated',
    'card-updated': 'Your payment card has been updated',
  };
  const cancelling = input.kind === 'class-cancelled' || input.kind === 'subscription-cancelled';
  const cardUpdate = input.kind === 'card-updated';
  const contactUrl = cardUpdate ? new URL('/contact', accountUrl).toString() : '';
  const lines: [string, string][] = [];
  if (input.kind === 'card-updated') {
    if (!input.card || !/^\d{4}$/.test(input.card.last4)) throw new Error('Card confirmation details unavailable');
    const brand = ({ visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express' } as Record<string, string>)[input.card.brand] ?? input.card.brand;
    lines.push(['Payment card', `${brand} ending in ${input.card.last4}`]);
  }
  if (input.joiningAmount !== undefined) lines.push(['Paid for your additional classes', money(input.joiningAmount)]);
  if (input.monthlyAmount !== undefined) lines.push([input.kind === 'class-cancelled' ? 'Monthly payment from ' + date(input.effectiveAt!) : 'Monthly payment', money(input.monthlyAmount) + ' / month']);
  if (input.renewalAt && !cancelling) lines.push(['Next billing date', date(input.renewalAt)]);
  if (cancelling && input.effectiveAt) lines.push([input.kind === 'class-cancelled' ? 'This class booking ends' : 'Subscription ends', date(input.effectiveAt)]);
  if (cancelling) {
    if (!input.payments?.length) lines.push(['Remaining payments before this change', 'No further payments are scheduled before the end date.']);
    else input.payments.forEach((p, i) => lines.push([i === input.payments!.length - 1 ? 'Final payment before this change' : 'Payment before this change', `${money(p.amount)} on ${date(p.date)}`]));
  }
  const description = input.kind === 'card-updated'
    ? 'Your payment card for this subscription has been updated successfully. Future payments for this subscription will use the card shown below.'
    : input.kind === 'class-cancelled'
    ? 'The class listed below will remain booked until the end date. Your other classes will continue, with the lower monthly payment shown below.'
    : input.kind === 'subscription-cancelled'
      ? 'The classes listed below remain booked until your subscription ends. No renewal payments are scheduled on or after that date.'
      : input.kind === 'classes-added'
        ? 'Your additional classes are now booked. Your existing classes and billing date stay the same.'
        : 'Your scheduled cancellation has been removed. These classes remain booked and your usual monthly payments will continue.';
  const policy = cancelling ? CANCELLATION_POLICY_HEADING + '\n\n' + CANCELLATION_POLICY_TEXT : '';
  const subject = titles[input.kind];
  const unchanged = cardUpdate ? 'Your bookings, monthly price and billing date have not changed.' : '';
  const securityText = cardUpdate ? `If you did not make this change, please contact the club: ${contactUrl}` : '';
  const securityHtml = cardUpdate ? `<div style="margin-top:24px;padding:16px 20px;background:#f0e9fa;border-left:4px solid #6c35c3;border-radius:8px;line-height:1.6"><p style="margin:0 0 6px;font-weight:bold">If you did not make this change</p><p style="margin:0">Please <a href="${escape(contactUrl)}" style="color:#5426a0;font-weight:bold;text-decoration:underline">contact the club</a> so we can help.</p></div>` : '';
  const text = [subject, input.childName, `${input.programme === 'competition' ? 'Competition' : 'Recreational'} gymnastics`, description, unchanged, ...input.classes, ...lines.map(([label, value]) => `${label}: ${value}`), policy, securityText, `Manage your bookings: ${accountUrl}`].filter(Boolean).join('\n\n');
  const html = `<div style="background:#f8f6fb;padding:24px;font-family:Arial,sans-serif;color:#20243a"><div style="max-width:600px;margin:auto;background:white;border:1px solid #e4daef;border-radius:16px;overflow:hidden"><div style="padding:28px;background:#f0e9fa;border-top:4px solid #6c35c3"><p style="color:#6c35c3;margin:0 0 12px">Eagle Gymnastics Academy</p><h1 style="font-size:24px;margin:0">${escape(subject)}</h1></div><div style="padding:28px"><h2 style="font-size:20px;margin-top:0">${escape(input.childName)}</h2><p>${escape(description)}</p>${unchanged ? `<p>${escape(unchanged)}</p>` : ''}<p style="font-weight:bold">${input.programme === 'competition' ? 'Competition' : 'Recreational'} gymnastics</p>${input.classes.length ? `<ul>${input.classes.map(c => `<li style="padding:6px 0">${escape(c)}</li>`).join('')}</ul>` : ''}<table style="width:100%;border-collapse:collapse">${lines.map(([label, value]) => `<tr><td style="padding:14px 8px 14px 0;border-top:1px solid #ece5f4">${escape(label)}</td><td style="padding:14px 0;border-top:1px solid #ece5f4;text-align:right;font-weight:bold">${escape(value)}</td></tr>`).join('')}</table>${policy ? `<p style="background:#f0e9fa;padding:16px;line-height:1.6;white-space:pre-line">${escape(policy)}</p>` : ''}${securityHtml}<p style="margin-top:28px"><a href="${escape(accountUrl)}" style="display:inline-block;padding:13px 20px;background:#6c35c3;color:white;border-radius:8px;text-decoration:none;font-weight:bold">Manage your bookings</a></p></div></div></div>`;
  return { subject, text, html };
}
