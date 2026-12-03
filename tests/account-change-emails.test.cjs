/* eslint-disable @typescript-eslint/no-require-imports -- Isolated email transport and billing proofs; no outbound mail. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto'),path=require('node:path'),os=require('node:os');
function load(file,mocks={},env={}) {
 const mod={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{process:{env},Date,Intl,URL,Buffer,AbortSignal,fetch:mocks.fetch,console:{error(){}},...mocks.globals})(n=>n==='server-only'?{}:n in mocks?mocks[n]:n==='@/lib/membershipPolicy'?load('lib/membershipPolicy.ts'):require(n),mod,mod.exports);
 return mod.exports;
}
const template=load('lib/server/accountChangeEmailTemplate.ts');
const stamp=s=>Date.parse(s)/1000;
const effective=stamp('2027-01-23T14:36:10Z');
function fixture(options={}) {
 const env={NODE_ENV:'production',ACCOUNT_CHANGE_EMAILS_ENABLED:'true',RESEND_API_KEY:'fake_resend',BOOKING_FROM_EMAIL:'Eagle <bookings@example.test>',APP_URL:'https://example.test',LIVE_COMP_STRIPE_SECRET_KEY:'sk_live_mock',LIVE_REC_STRIPE_SECRET_KEY:'sk_live_mock',TEST_COMP_STRIPE_SECRET_KEY:'sk_test_mock',TEST_REC_STRIPE_SECRET_KEY:'sk_test_mock',...options.env};
 const events=[],rows=new Map(),callbacks=[],requests=[],provider=new Map();let fail=options.failProvider??false,failSentSave=options.failSentSave??false;
 const sub={id:'sub_own',customer:'cus_own',livemode:true,status:'active',cancel_at:effective,metadata:{accountId:'parent',customerCancellation:'true',emailOperation:'operation'},schedule:'sched_own'};
 const group={status:'paid',accountId:'parent',childId:'child',stripeSubscriptionId:'sub_own',stripeCustomerId:'cus_own'};
 const schedule={id:'sched_own',customer:'cus_own',livemode:true,status:'active',subscription:'sub_own',metadata:{accountId:'parent',childId:'child',emailOperation:'operation'},phases:[{start_date:effective}]};
 let queryCount=0;
 const db={from(table){queryCount++;let filters=[],values,upsert,ignore=false;
  const q={select(){return q},eq(k,v){filters.push([k,v]);return q},in(){return q},update(v){values=v;return q},upsert(v,o){upsert=v;ignore=o.ignoreDuplicates;return q},async maybeSingle(){return result(true)},then(resolve,reject){return Promise.resolve().then(()=>result(false)).then(resolve,reject)}};
  function result(single){
   if(table==='Accounts')return {data:{email:options.recipient??'customer@example.test'}};
   if(table==='Children')return {data:filters.some(([k,v])=>k==='accountId'&&v!=='parent')?null:{firstName:'Alex <script>',lastName:'Example'}};
   if(table==='Bookings')return {data:[{bookedDurationMinutes:120,Classes:{className:'raw',weekday:'Monday',startTime:'18:00',endTime:'21:00'}}]};
   if(table==='Classes')return {data:[{id:'class',className:'raw',weekday:'Tuesday',startTime:'18:00',endTime:'21:00'}]};
   if(table==='ClassBookingGroups')return {data:group};
   if(table!=='AccountChangeEmails')throw Error('Unexpected table '+table);
   if(upsert){events.push('queued');if(!ignore||!rows.has(upsert.id))rows.set(upsert.id,{...upsert,status:'pending',createdAt:new Date().toISOString(),firstSendAt:null,attempts:0,nextAttemptAt:new Date().toISOString()});return {data:null,error:null}}
   const matches=[...rows.values()].filter(r=>filters.every(([k,v])=>r[k]===v));
   if(values?.status==='sent'&&failSentSave){failSentSave=false;return {data:null,error:{message:'Lost database response'}}}
   if(values)matches.forEach(r=>Object.assign(r,values));return {data:single?matches[0]:matches,error:null};
  }return q;
 },async rpc(name,{p_id,p_token}){
  assert.equal(name,'claim_account_change_email');const r=rows.get(p_id);
  if(!r||r.status!=='pending'||r.lockToken||Date.parse(r.nextAttemptAt)>Date.now())return {data:[],error:null};
  r.lockToken=p_token;return {data:[structuredClone(r)],error:null};
 }};
 function Stripe(){return {subscriptions:{retrieve:async()=>sub},subscriptionSchedules:{retrieve:async()=>schedule}}}
 const api=load('lib/server/accountChangeEmails.ts',{
  stripe:{default:Stripe},'next/server':{after:fn=>callbacks.push(fn)},'@/lib/admin':{supabaseAdmin:db},'@/lib/classDisplay':{customerClassLabel:c=>`${c.weekday} 6:00–${c.bookedDurationMinutes===120?'8':'9'}:00 pm`},'./accountChangeEmailTemplate':template,
  fetch:async(url,request)=>{assert.equal(url,'https://api.resend.com/emails');requests.push(request);if(fail)return {ok:false,status:503};const key=request.headers['Idempotency-Key'];if(provider.has(key))assert.equal(provider.get(key).body,request.body);else provider.set(key,{id:crypto.randomUUID(),body:request.body});return {ok:true,json:async()=>({id:provider.get(key).id})}},
 },env);
 const input={id:'operation',accountId:'parent',livemode:true,programme:'competition',kind:'subscription-cancelled',proof:{subscriptionId:'sub_own',customerId:'cus_own',childId:'child',operationId:'operation',effectiveAt:effective},currency:'gbp',effectiveAt:effective,payments:[{date:stamp('2026-12-23T14:36:10Z'),amount:12020}]};
 return {api,env,input,rows,sub,group,schedule,callbacks,requests,provider,events,queryCount:()=>queryCount,setFailure:v=>fail=v,ready:()=>{rows.get(input.id).nextAttemptAt=new Date(0).toISOString()}};
}
test('customer templates escape names, show UK dates only and retain clear notice/payment information',()=>{
 const f=fixture();const result=template.renderAccountChangeEmail({...f.input,childName:'Alex <script>',classes:['Monday & Wednesday']},'https://example.test/account');
 assert.match(result.html,/Alex &lt;script&gt;/);assert.doesNotMatch(result.html,/<script>/);assert.match(result.text,/23 January 2027/);assert.match(result.text,/£120.20 on 23 December 2026/);assert.match(result.text,/Cancel on your payment date or the day after/);assert.doesNotMatch(result.text,/30.day|30 days/i);assert.doesNotMatch(result.text,/14:36|UK time|archive/);
});
test('single-class cancellation distinguishes lower future price and continuing classes',()=>{
 const result=template.renderAccountChangeEmail({kind:'class-cancelled',childName:'Alex',programme:'recreational',classes:['Monday'],currency:'gbp',effectiveAt:effective,monthlyAmount:2000,payments:[]},'https://example.test/account');
 assert.match(result.text,/other classes will continue/);assert.match(result.text,/Monthly payment from 23 January 2027: £20.00/);assert.match(result.text,/No further payments are scheduled before the end date/);
});
test('feature disabled does no database reads and registers no delivery',async()=>{const f=fixture({env:{ACCOUNT_CHANGE_EMAILS_ENABLED:'false'}});await f.api.prepareAccountChangeEmail(f.input);assert.equal(f.queryCount(),0);assert.equal(f.callbacks.length,0)});
test('development cannot send LIVE notifications, even with feature enabled',async()=>{const f=fixture({env:{NODE_ENV:'development'}});await f.api.prepareAccountChangeEmail(f.input);assert.equal(f.rows.size,0)});
test('TEST notifications require an exact explicit recipient; unrelated customers are excluded',async()=>{
 const f=fixture({env:{NODE_ENV:'development',ACCOUNT_CHANGE_EMAIL_TEST_RECIPIENT:'allowed@example.test'}});f.input.livemode=false;await f.api.prepareAccountChangeEmail(f.input);assert.equal(f.rows.size,0);
 assert.equal(f.api.accountChangeEmailsEnabled(false,'ALLOWED@example.test'),true);
});
test('confirmation is durably queued before billing changes and sends only once across concurrent workers and duplicate preparation',async()=>{
 const f=fixture();await f.api.prepareAccountChangeEmail(f.input);await f.api.prepareAccountChangeEmail(f.input);assert.equal(f.rows.size,1);assert.equal(f.requests.length,0);
 await Promise.all(f.callbacks.map(fn=>fn()));await f.api.deliverAccountChangeEmail(f.input.id);
 assert.equal(f.requests.length,1);assert.equal(f.rows.get(f.input.id).status,'sent');assert.match(JSON.parse(f.requests[0].body).text,/Monday 6:00–8:00 pm/);
});
test('failed additions never send a confirmation',async()=>{
 const f=fixture();f.input.kind='classes-added';f.input.proof.groupId='group';f.group.status='failed';await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.requests.length,0);assert.equal(f.rows.get(f.input.id).status,'superseded');
});
test('paid additions wait for database finalization, then retry without charging or changing Stripe',async()=>{
 const f=fixture();f.input.kind='classes-added';f.input.proof.groupId='group';f.group.status='pending';f.input.joiningAmount=3106;f.input.monthlyAmount=12020;f.input.renewalAt=stamp('2026-12-23T12:00:00Z');
 await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.requests.length,0);f.group.status='paid';f.ready();await f.api.deliverAccountChangeEmail(f.input.id);
 const message=JSON.parse(f.requests[0].body);assert.match(message.text,/£31.06/);assert.match(message.text,/£120.20 \/ month/);assert.equal(f.rows.get(f.input.id).status,'sent');
});
test('declined or unapplied full cancellation does not pass the operation marker check',async()=>{
 const f=fixture();f.sub.metadata.emailOperation='';f.sub.cancel_at=null;await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.requests.length,0);assert.equal(f.rows.get(f.input.id).status,'pending');
});
test('later reactivation supersedes a pending full-cancellation notice',async()=>{
 const f=fixture();f.sub.metadata.emailOperation='later';f.sub.cancel_at=null;await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.requests.length,0);assert.equal(f.rows.get(f.input.id).status,'superseded');
});
test('individual cancellation verifies configured schedule, then undo suppresses its stale email',async()=>{
 const f=fixture();f.input.kind='class-cancelled';f.input.classes=['Tuesday'];assert.equal(await f.api.verifyAccountChange({...f.input}, {subscriptions:{retrieve:async()=>f.sub},subscriptionSchedules:{retrieve:async()=>f.schedule}}),'confirmed');
 f.schedule.status='released';f.schedule.released_at=effective-86400;await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.requests.length,0);assert.equal(f.rows.get(f.input.id).status,'superseded');
});
test('individual cancellation undo is confirmed only after release before effective date',async()=>{
 const f=fixture();f.input.kind='class-restored';f.input.proof.scheduleId='sched_own';f.input.monthlyAmount=12020;await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.requests.length,0);
 f.schedule.status='released';f.schedule.released_at=effective-86400;f.ready();await f.api.deliverAccountChangeEmail(f.input.id);assert.equal(f.requests.length,1);assert.match(JSON.parse(f.requests[0].body).text,/scheduled cancellation has been removed/);
});
test('full reactivation waits for confirmed removal of cancellation',async()=>{
 const f=fixture();f.input.kind='subscription-reactivated';f.sub.metadata.emailOperation='';await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.requests.length,0);
 f.sub.metadata.emailOperation='operation';f.sub.cancel_at=null;f.ready();await f.api.deliverAccountChangeEmail(f.input.id);assert.equal(f.requests.length,1);
});
for(const mismatch of ['mode','customer','account','bookingChild'])test('delivery refuses cross-'+mismatch+' billing evidence',async()=>{
 const f=fixture();if(mismatch==='mode')f.sub.livemode=false;if(mismatch==='customer')f.sub.customer='cus_other';if(mismatch==='account')f.sub.metadata.accountId='other';if(mismatch==='bookingChild'){f.input.kind='classes-added';f.input.proof.groupId='group';f.group.childId='other'}
 await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.requests.length,0);assert.match(f.rows.get(f.input.id).lastError,/identity mismatch/);
});
test('provider failure retries an immutable payload with the same idempotency key',async()=>{
 const f=fixture({failProvider:true});await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.rows.get(f.input.id).status,'pending');assert.equal(f.rows.get(f.input.id).attempts,1);
 f.setFailure(false);f.ready();await f.api.deliverAccountChangeEmail(f.input.id);assert.equal(f.requests.length,2);assert.equal(f.requests[0].body,f.requests[1].body);assert.equal(f.requests[0].headers['Idempotency-Key'],f.requests[1].headers['Idempotency-Key']);assert.equal(f.provider.size,1);
});
test('ambiguous provider sends outside the idempotency window require review instead of automatic resending',async()=>{
 const f=fixture();await f.api.prepareAccountChangeEmail(f.input);f.rows.get(f.input.id).firstSendAt=new Date(Date.now()-24*3600000).toISOString();await f.callbacks[0]();assert.equal(f.requests.length,0);assert.equal(f.rows.get(f.input.id).status,'review');
});
test('provider acceptance followed by database failure does not send a second email on retry',async()=>{
 const f=fixture({failSentSave:true});await f.api.prepareAccountChangeEmail(f.input);await f.callbacks[0]();assert.equal(f.provider.size,1);assert.equal(f.rows.get(f.input.id).status,'pending');
 f.ready();await f.api.deliverAccountChangeEmail(f.input.id);assert.equal(f.requests.length,2);assert.equal(f.provider.size,1);assert.equal(f.rows.get(f.input.id).status,'sent');
});
function cardEmailInput(f, programme='competition') {
 const method={id:'pm_new',type:'card',livemode:true,customer:'cus_own',card:{brand:'visa',last4:'4242',exp_month:12,exp_year:2030,number:'sensitive-full-number',cvc:'sensitive-cvc'}};
 f.sub.metadata.cardUpdateSession='cs_new';f.sub.metadata.cardUpdatedAt='100';f.sub.default_payment_method='pm_new';
 return {stripe:{paymentMethods:{retrieve:async()=>method}},session:{id:'cs_new',created:100,livemode:true,metadata:{programme,emailConfirmation:'true'}},subscription:{...f.sub,currency:'gbp'},accountId:'parent',childId:'child',customerId:'cus_own',methodId:'pm_new',token:'operation',method};
}
for(const programme of ['competition','recreational'])test(programme+' card confirmation waits for the saved card and deduplicates webhook/return retries',async()=>{
 const f=fixture(),input=cardEmailInput(f,programme);f.sub.metadata.cardUpdateSession='';f.sub.metadata.cardUpdatedAt='0';f.sub.default_payment_method='pm_old';
 await f.api.prepareSubscriptionCardEmail(input);await f.api.prepareSubscriptionCardEmail(input);assert.equal(f.rows.size,1);await f.callbacks[0]();assert.equal(f.requests.length,0);
 f.sub.metadata.cardUpdateSession='cs_new';f.sub.default_payment_method='pm_new';f.ready();await Promise.all([f.api.deliverAccountChangeEmail('operation'),f.api.deliverAccountChangeEmail('operation')]);
 assert.equal(f.requests.length,1);const msg=JSON.parse(f.requests[0].body);assert.equal(msg.subject,'Your payment card has been updated');assert.match(msg.text,/Visa ending in 4242/);assert.match(msg.text,/Future payments for this subscription/);assert.match(msg.text,/If you did not make this change/);assert.doesNotMatch(f.requests[0].body,/sensitive|2030|cvc|expiry|scheduled cancellation has been removed/);
});
test('historical card setup replays do not backfill confirmation emails',async()=>{
 const f=fixture(),input=cardEmailInput(f);delete input.session.metadata.emailConfirmation;await f.api.prepareSubscriptionCardEmail(input);assert.equal(f.rows.size,0);
});
test('cancelled or replaced card update cannot generate a successful update notice',async()=>{
 const f=fixture(),input=cardEmailInput(f);await f.api.prepareSubscriptionCardEmail(input);f.sub.metadata.cardUpdateSession='cs_newer';f.sub.metadata.cardUpdatedAt='101';f.sub.default_payment_method='pm_newer';await f.callbacks[0]();assert.equal(f.requests.length,0);assert.equal(f.rows.get('operation').status,'superseded');
});
for(const field of ['customer','livemode','type'])test('card email rejects mismatched payment method '+field,async()=>{
 const f=fixture(),input=cardEmailInput(f);input.method[field]=field==='customer'?'cus_other':field==='livemode'?false:'bank_account';await assert.rejects(f.api.prepareSubscriptionCardEmail(input));assert.equal(f.rows.size,0);
});
function actionFixture(programme='competition',queueFails=false){
 const calls=[];
 const sub={id:'sub_own',livemode:true,status:'active',currency:'gbp',cancel_at:effective,metadata:{customerCancellation:'true'},items:{data:[{price:{unit_amount:12020},quantity:1,current_period_end:stamp('2026-12-23T12:00:00Z')}]}};
 const details={requestedAt:stamp('2026-11-24T12:00:00Z'),effectiveAt:effective,currency:'gbp',payments:[{date:stamp('2026-12-23T12:00:00Z'),amount:12020}],currentMonthlyAmount:12020,newMonthlyAmount:7035,remainingHours:2,classId:'class'};
 const stripe={subscriptions:{update:async(_id,values)=>{calls.push({kind:'update-sub',values});return sub}},subscriptionSchedules:{create:async()=>{calls.push({kind:'create-schedule'});return {id:'schedule',current_phase:{start_date:stamp('2026-11-23T12:00:00Z')}}},update:async(_id,values)=>{calls.push({kind:'update-schedule',values});return values},release:async()=>{calls.push({kind:'release-schedule'});return {}}}};
 const owned={stripe,programme,subscription:sub,customerId:'cus_own',booking:{childId:'child'}};
 const fresh={...details,scheduled:false};
 const result={...owned,details,classLabel:'Tuesday 6:00–8:00 pm',remainingClasses:['Monday'],fingerprint:'same',newPriceId:'price_new',newQuantity:1};
 const mocks={stripe:{default:{errors:{StripeInvalidRequestError:class extends Error{}}}},'@/lib/classDisplay':{},'@/lib/server/subscriptionPaymentCard':{},'@/lib/server/subscriptionCardUpdate':{},'@/lib/admin':{},
  '@/lib/server/bootstrapAccount':{getBootstrapAccount:async()=>({status:'existing',account:{id:'parent'}})},
  '@/lib/server/subscriptionManagement':{ownedSubscription:async()=>owned,claimBillingOperation:async()=> 'operation',releaseBillingOperation:async()=>{},cancellationPreview:async()=>fresh,readBillingPreview:()=>({...details,accountId:'parent',bookingId:'11111111-1111-4111-8111-111111111111',fingerprint:'same'}),signBillingPreview:()=> 'signed'},
  '@/lib/server/classCancellation':{classCancellationPreview:async()=>result,pendingClassCancellation:async()=>({details:{...details,bookingId:'11111111-1111-4111-8111-111111111111'},schedule:{id:'schedule',metadata:{accountId:'parent',childId:'child'}}})},
  '@/lib/server/accountChangeEmails':{prepareAccountChangeEmail:async input=>{calls.push({kind:'prepare',input});if(queueFails)throw Error('Unable to save email intent')}},
 };
 return {sub,fresh,calls,run:async(file,action)=>{
 const api=load(file,mocks);return api.POST(new Request('https://example.test/api',{method:'POST',headers:{origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({bookingId:'11111111-1111-4111-8111-111111111111',action,previewToken:'signed'})}));
 }};
}
for(const programme of ['competition','recreational']){
 for(const [route,action,kind] of [['subscriptions','cancel','subscription-cancelled'],['subscriptions','withdraw','subscription-reactivated'],['class-cancellations','cancel','class-cancelled'],['class-cancellations','undo','class-restored']]){
 test(programme+' '+action+' '+route+' durably prepares the correct email before changing billing',async()=>{
  const f=actionFixture(programme);const response=await f.run('app/api/account/'+route+'/route.ts',action);assert.equal(response.status,200);assert.equal(f.calls[0].kind,'prepare');assert.equal(f.calls[0].input.kind,kind);assert.equal(f.calls[0].input.programme,programme);assert.equal(f.calls[0].input.proof.childId,'child');assert(f.calls.length>1);
 });
 }
}
test('previewing a class cancellation produces no email and makes no billing changes',async()=>{
 const f=actionFixture();const response=await f.run('app/api/account/class-cancellations/route.ts','preview');assert.equal(response.status,200);assert.equal(f.calls.length,0);
});
test('already scheduled whole cancellation is not emailed again',async()=>{
 const f=actionFixture();f.fresh.scheduled=true;const response=await f.run('app/api/account/subscriptions/route.ts','cancel');assert.equal(response.status,200);assert.equal(f.calls.length,0);
});
test('unavailable durable email queue stops a new cancellation before any Stripe mutation',async()=>{
 const f=actionFixture('competition',true);const response=await f.run('app/api/account/subscriptions/route.ts','cancel');assert.equal(response.status,409);assert.equal(f.calls.length,1);assert.equal(f.calls[0].kind,'prepare');
});
test('email retry endpoint requires its own secret and does no work when disabled',async()=>{
 let dbCalls=0;const mocks={'@/lib/admin':{supabaseAdmin:{from(){dbCalls++;throw Error('Unexpected query')}}},'@/lib/server/accountChangeEmails':{}};
 const api=load('app/api/cron/account-emails/route.ts',mocks,{CRON_SECRET:'secret'});
 assert.equal((await api.GET(new Request('https://example.test/api/cron/account-emails'))).status,401);
 assert.equal((await api.GET(new Request('https://example.test/api/cron/account-emails',{headers:{authorization:'Bearer secret'}}))).status,200);assert.equal(dbCalls,0);
});
test('outbox migration has no backfill, protects customer data and atomically leases only pending messages',async t=>{
 let PGlite;try{({PGlite}=require(path.join(os.tmpdir(),'EagleGym-archive-qa/node_modules/@electric-sql/pglite')))}catch{return t.skip('Isolated PostgreSQL test dependency unavailable')}
 const db=new PGlite();try{
 await db.exec('create role anon; create role authenticated; create role service_role;');await db.exec(fs.readFileSync('sql/account_change_emails.sql','utf8'));await db.exec(fs.readFileSync('sql/account_change_card_emails.sql','utf8'));
 assert.equal((await db.query('select count(*)::int as n from "AccountChangeEmails"')).rows[0].n,0);
 const id=crypto.randomUUID(),token=crypto.randomUUID();await db.query('insert into "AccountChangeEmails" (id,"accountId",livemode,programme,kind,proof,message) values ($1,$2,false,\'competition\',\'classes-added\',\'{}\',\'{}\')',[id,crypto.randomUUID()]);
 assert.equal((await db.query('select * from claim_account_change_email($1,$2)',[id,token])).rows.length,1);
 assert.equal((await db.query('select * from claim_account_change_email($1,$2)',[id,crypto.randomUUID()])).rows.length,0);
 assert.equal((await db.query("select has_table_privilege('anon','\"AccountChangeEmails\"','SELECT') as allowed")).rows[0].allowed,false);
 assert.equal((await db.query("select has_function_privilege('authenticated','claim_account_change_email(uuid,uuid)','EXECUTE') as allowed")).rows[0].allowed,false);
 await db.query('update "AccountChangeEmails" set status=\'sent\',"lockedUntil"=null where id=$1',[id]);assert.equal((await db.query('select * from claim_account_change_email($1,$2)',[id,token])).rows.length,0);
 await db.query('update "AccountChangeEmails" set kind=\'card-updated\' where id=$1',[id]);assert.equal((await db.query('select kind from "AccountChangeEmails" where id=$1',[id])).rows[0].kind,'card-updated');
 }finally{await db.close()}
});
