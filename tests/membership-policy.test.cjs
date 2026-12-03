/* eslint-disable @typescript-eslint/no-require-imports -- Render policy content without network or live services. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function load(file){const mod={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
vm.runInNewContext('(function(require,exports){'+code+'})')((name)=>{
if(name==='@/lib/membershipPolicy')return load('lib/membershipPolicy.ts');
if(name==='@/components/AccountDialog')return {default:({children})=>React.createElement('div',{},children)};
if(name.endsWith('.css'))return {default:{}};
if(name==='next/link')return {default:'a'};
if(name==='../book/components/TermsAcceptance')return load('app/(portal)/book/components/TermsAcceptance.tsx');
return require(name);
},mod.exports);return mod.exports;}
const policy=load('lib/membershipPolicy.ts'),terms=load('app/(portal)/book/components/TermsAcceptance.tsx');
for(const presentation of ['page','modal'])test(presentation+' retains the exact new cancellation text, other membership terms and holiday dates',()=>{
const html=renderToStaticMarkup(React.createElement(terms.MembershipPolicyContent,{presentation}));
const decoded=html.replaceAll('&#x27;',"'").replaceAll('&#39;',"'");
assert.ok(decoded.includes(policy.CANCELLATION_POLICY_HEADING));for(const paragraph of policy.CANCELLATION_POLICY_PARAGRAPHS)assert.ok(decoded.includes(paragraph),paragraph);
for(const text of ['Membership and payments','Payments continue during holiday periods.','Annual fee review','each May','2026/2027','5 Apr - 18 Apr','27 Jun - 8 Aug','21 Dec - 4 Jan'])assert.ok(decoded.includes(text),text);
assert.doesNotMatch(decoded,/30.day|30 days/i);
});
test('booking acceptance identifies the full academy name; custom party/camp terms remain independent',()=>{
const html=renderToStaticMarkup(React.createElement(terms.default,{accepted:false,onAccept(){}}));assert.match(html,/By booking with Eagle Gymnastics Academy/);
const custom=renderToStaticMarkup(React.createElement(terms.MembershipPolicyContent,{warningText:null,sections:[{title:'Party terms',body:'Original party terms'}]}));assert.match(custom,/Original party terms/);assert.doesNotMatch(custom,/Cancelling your membership|holiday/i);
});
test('new and add-class review flows share membership terms including holiday dates for both programmes',()=>{
const review=fs.readFileSync('app/(portal)/book/components/BookingReview.tsx','utf8');assert.match(review,/needsTerms = !addition \|\| addition.requiresTerms/);assert.match(review,/<TermsAcceptance accepted=\{accepted\} onAccept=\{onAccept\}/);
for(const programme of ['competition','recreational'])assert.match(fs.readFileSync('app/(portal)/book/'+programme+'/review/ReviewClient.tsx','utf8'),/requiresTerms: true/);
});
test('standalone policy and customer cancellation emails share the same wording',()=>{
const page=load('app/(portal)/cancellation-policy/page.tsx');const html=renderToStaticMarkup(React.createElement(page.default));assert.match(html,/Cancel on your payment date or the day after/);assert.doesNotMatch(html,/30.day|30 days/i);
const email=load('lib/server/accountChangeEmailTemplate.ts');for(const kind of ['class-cancelled','subscription-cancelled']){const message=email.renderAccountChangeEmail({kind,childName:'Alex',programme:'competition',currency:'gbp',classes:[],effectiveAt:1800000000,monthlyAmount:2000,payments:[]},'https://example.test/account');assert.ok(message.text.includes(policy.CANCELLATION_POLICY_TEXT));assert.doesNotMatch(message.text,/30.day|30 days/i);}
});
