/* eslint-disable @typescript-eslint/no-require-imports -- Isolated audit of manual admin changes; no real database or Stripe access. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {NextRequest}=require('next/server');
function load(file,mocks={}){
 const mod={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://db.test',NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'}},Date,URL,console})(name=>name==='server-only'?{}:name in mocks?mocks[name]:name==='@/lib/enrolledBookingStatus'?load('lib/enrolledBookingStatus.ts'):name==='@/lib/membershipPolicy'?load('lib/membershipPolicy.ts'):require(name),mod,mod.exports);
 return mod.exports;
}
const effective=Date.parse('2027-01-23T12:00:00Z')/1000;
function fixture(programme='recreational',role='admin'){
 const bookings=['drop','keep'].map(id=>({id,accountId:'parent',childId:'child',classId:'class_'+id,bookingType:programme,status:'active',stripeSubscriptionId:'sub_own',stripeCustomerId:'cus_own',bookedDurationMinutes:60}));
 const classes=['drop','keep','new'].map(id=>({id:'class_'+id,isCompetitionClass:programme==='competition',durationMinutes:60}));
 const tables={Bookings:bookings,Children:[{id:'child',accountId:'parent',competitionEligible:true,isArchived:false,dateOfBirth:'2010-01-01'}],Classes:classes};
 const calls={writes:0,scheduleUpdates:0,releases:0,locksClaimed:0,locksReleased:0};
 const db={auth:{getUser:async()=>({data:{user:{id:'staff'}}})},from(table){const filters=[];let values,insert;
  const q={select(){return q},eq(k,v){filters.push(row=>row[k]===v);return q},is(k,v){filters.push(row=>row[k]==v);return q},in(k,vs){filters.push(row=>vs.includes(row[k]));return q},order(){return q},limit(){return q},update(v){values=v;return q},insert(v){insert=v;return q},async maybeSingle(){const r=execute();return {...r,data:r.data[0]??null}},then(resolve,reject){return Promise.resolve().then(execute).then(resolve,reject)}};
  function execute(){const selected=tables[table].filter(row=>filters.every(fn=>fn(row)));if(insert){const created={id:'new_booking',...insert};tables[table].push(created);calls.writes++;return {data:[{...created}],error:null}}if(values){calls.writes++;selected.forEach(row=>Object.assign(row,values))}return {data:selected.map(row=>({...row})),error:null}}
  return q;
 }};
 const metadata={kind:'class-cancellation',state:'pending',accountId:'parent',childId:'child',bookingId:'drop',classId:'class_drop',programme,requestedAt:String(effective-60*86400),effectiveAt:String(effective),newPriceId:'price_reduced',newQuantity:'1',currentMonthlyAmount:'4000',newMonthlyAmount:'2000',remainingHours:'1',currency:'gbp',payments:'[]'};
 const schedule={id:'sched_own',metadata,livemode:false,subscription:'sub_own',customer:'cus_own',status:'active',current_phase:{start_date:effective}};
 const sub={id:'sub_own',livemode:false,customer:'cus_own',status:'active',schedule:'sched_own',metadata:{accountId:'parent'},items:{data:[{price:{id:'price_reduced'},quantity:1}]}};
 const stripe={subscriptions:{retrieve:async()=>sub},subscriptionSchedules:{retrieve:async()=>schedule,update:async(_id,{metadata})=>{calls.scheduleUpdates++;Object.assign(schedule.metadata,metadata)},release:async()=>{calls.releases++;schedule.status='released'}}};
 const guard=load('lib/server/adminBookingMoveGuard.ts',{'./subscriptionManagement':{billingStripe:()=>stripe}});
 const common={'@supabase/ssr':{createServerClient:()=>db},'@/lib/admin':{supabaseAdmin:db},'@/lib/server/adminBookingMoveGuard':guard,'@/lib/server/subscriptionManagement':{claimBillingOperation:async()=>{calls.locksClaimed++;return 'lock'},releaseBillingOperation:async()=>{calls.locksReleased++}},'@/lib/server/webAccountRole':{getWebAccountRoleForUser:async()=>role,isAdminRole:value=>value==='admin'},'next/cache':{revalidateTag(){}}};
 const api=load('app/api/admin/class-bookings/route.ts',common),move=load('app/api/admin/move-recreational-booking/route.ts',common);
 const cancellation=load('lib/server/classCancellation.ts',{...common,'@/lib/classDisplay':{},'./classes':{},'./competitionStripePricing':{},'./subscriptionManagement':{}});
 const full=load('lib/server/cancelSubscriptionBookings.ts',common);
 const request=(body,method='POST')=>new NextRequest('https://gym.test/api/admin/class-bookings',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 return {bookings,db,calls,sub,schedule,stripe,cancellation,full,remove:id=>api.POST(request({bookingId:id,confirmedStripeUpdate:true})),add:()=>api.PUT(request({childId:'child',classId:'class_new',bookedDurationMinutes:60,confirmedStripeUpdate:true},'PUT')),move:(bookingId='drop')=>move.POST(request({bookingId,classId:'class_new'}))};
}
for(const programme of ['recreational','competition']){
 test(programme+' admin removal is immediate and does not amend the scheduled Stripe change',async()=>{
  const f=fixture(programme);assert.equal((await f.remove('drop')).status,200);assert.equal(f.bookings[0].status,'cancelled');assert.equal(f.schedule.metadata.state,'pending');assert.equal(f.calls.scheduleUpdates,0);
  await f.cancellation.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.bookings[1].status,'active');assert.equal(f.schedule.metadata.state,'applied');
 });
 test(programme+' manual addition is unlinked and does not modify an existing cancellation',async()=>{
  const f=fixture(programme);assert.equal((await f.add()).status,200);const b=f.bookings.at(-1);assert.equal(b.status,'active');assert.equal(b.stripeSubscriptionId,undefined);assert.equal(f.calls.scheduleUpdates,0);
  await f.cancellation.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.bookings[0].status,'cancelled');assert.equal(b.status,'active');assert.equal(f.bookings[1].status,'active');
 });
 test(programme+' full subscription ending removes linked bookings but cannot identify an unlinked manual addition',async()=>{
  const f=fixture(programme);await f.add();f.sub.status='canceled';await f.full.cancelSubscriptionBookings(f.sub);assert.equal(f.bookings[0].status,'cancelled');assert.equal(f.bookings[1].status,'cancelled');assert.equal(f.bookings[2].status,'active');
 });
 test(programme+' customer cannot schedule a second class cancellation while the first schedule exists',async()=>{
  const f=fixture(programme);const api=load('lib/server/classCancellation.ts',{'@/lib/admin':{supabaseAdmin:{}},'next/cache':{},'@/lib/classDisplay':{},'./classes':{},'./competitionStripePricing':{},'./subscriptionManagement':{ownedSubscription:async()=>({stripe:f.stripe,subscription:f.sub,booking:f.bookings[1],programme})}});
  await assert.rejects(api.classCancellationPreview('parent','keep'),/change is already scheduled/);
 });
 test(programme+' server rejects additions and full-cancellation previews while a class change is scheduled',async()=>{
  const f=fixture(programme),management=load('lib/server/subscriptionManagement.ts',{'@/lib/admin':{supabaseAdmin:f.db}});
  const owned={stripe:f.stripe,subscription:f.sub,booking:f.bookings[0],programme};
  const api=load('lib/server/'+(programme==='competition'?'competitionAddition':'recreationalAddition')+'.ts',{
   '@/lib/admin':{supabaseAdmin:f.db},'@/lib/bookingAge':{bookingAge:()=>10,eligibleBookingAge:()=>true},'@/lib/classAdditionProration':{},'./classAdditionInvoice':{},'@/lib/classDisplay':{},'@/lib/recreationalClassPricing':{},'./recreationalStripePricing':{},
   './subscriptionManagement':{ownedSubscription:async()=>owned,cancellationPreview:management.cancellationPreview},
   './competitionBookingDrafts':{getCompetitionBookingDraftById:async()=>({childId:'child',selections:[{classId:'class_new',bookedDurationMinutes:60}]})},
   './competitionBookingSnapshot':{getCompetitionBookingSnapshot:async()=>f.bookings.map(b=>({...b,durationMinutes:60}))},'./classes':{getCompetitionPricing:async()=>[]},'./competitionStripePricing':{},
  });
  await assert.rejects(programme==='competition'?api.competitionAddition('parent','draft'):api.recreationalAddition('parent','child',['class_new']),/cannot confirm the final payments/);
  await assert.rejects(management.cancellationPreview(f.stripe,f.sub),/cannot confirm the final payments/);assert.equal(f.calls.writes,0);assert.equal(f.calls.scheduleUpdates,0);
 });
}
test('server blocks moving the class selected for cancellation so the original cancellation still completes',async()=>{
 const f=fixture(),response=await f.move();assert.equal(response.status,409);assert.match((await response.json()).error,/cancellation is scheduled/);assert.equal(f.bookings[0].classId,'class_drop');assert.equal(f.calls.writes,0);assert.equal(f.calls.locksReleased,1);
 await f.cancellation.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.bookings[0].status,'cancelled');assert.equal(f.bookings[1].status,'active');assert.equal(f.schedule.metadata.state,'applied');
});
test('resolving a schedule before moving prevents the old cancellation removing the replacement class',async()=>{
 const f=fixture();f.schedule.status='released';f.schedule.released_at=effective-86400;f.schedule.current_phase=null;f.schedule.released_subscription='sub_own';f.schedule.subscription=null;
 assert.equal((await f.move()).status,200);await f.cancellation.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.bookings[0].status,'active');assert.equal(f.bookings[0].classId,'class_new');assert.equal(f.calls.scheduleUpdates,0);
});
test('competition manual removal and re-add is possible but the new booking requires linking',async()=>{
 const f=fixture('competition');await f.remove('drop');await f.add();assert.equal(f.bookings[0].status,'cancelled');assert.equal(f.bookings[2].bookingType,'competition');assert.equal(f.bookings[2].stripeSubscriptionId,undefined);
});
test('non-admins cannot use manual edits to bypass the customer restrictions',async()=>{
 const f=fixture('recreational','member');assert.equal((await f.remove('drop')).status,403);assert.equal((await f.add()).status,403);assert.equal((await f.move()).status,403);assert.equal(f.calls.writes,0);
});

test('other bookings on the same subscription cannot be moved while a class cancellation is pending',async()=>{
 const f=fixture();assert.equal((await f.move('keep')).status,409);assert.equal(f.calls.writes,0);assert.equal(f.calls.locksClaimed,1);assert.equal(f.calls.locksReleased,1);
});
for(const setting of ['cancel_at','cancel_at_period_end'])test('full subscription cancellation blocks moves ('+setting+') but permits immediate admin removal',async()=>{
 const f=fixture();f.sub.schedule=null;f.sub[setting]=setting==='cancel_at'?effective:true;assert.equal((await f.move()).status,409);assert.equal(f.calls.writes,0);assert.equal((await f.remove('drop')).status,200);assert.equal(f.bookings[0].status,'cancelled');assert.equal(f.sub[setting],setting==='cancel_at'?effective:true);
});
test('normal recreational moves remain available and keep the existing subscription link',async()=>{
 const f=fixture();f.sub.schedule=null;assert.equal((await f.move()).status,200);assert.equal(f.bookings[0].classId,'class_new');assert.equal(f.bookings[0].stripeSubscriptionId,'sub_own');assert.equal(f.calls.scheduleUpdates,0);assert.equal(f.calls.locksReleased,1);
});
test('unlinked manual bookings can still be moved without a Stripe request or billing lock',async()=>{
 const f=fixture();f.bookings[0].stripeSubscriptionId=null;f.stripe.subscriptions.retrieve=async()=>{throw Error('Unexpected Stripe call')};assert.equal((await f.move()).status,200);assert.equal(f.calls.locksClaimed,0);assert.equal(f.bookings[0].classId,'class_new');
});
for(const reason of ['outage','mode','customer'])test('unverifiable Stripe '+reason+' blocks a move without blocking manual removal',async()=>{
 const f=fixture();if(reason==='outage')f.stripe.subscriptions.retrieve=async()=>{throw Error('Network unavailable')};if(reason==='mode')f.sub.livemode=true;if(reason==='customer')f.sub.customer='cus_other';
 const response=await f.move();assert.equal(response.status,503);assert.equal(f.calls.writes,0);assert.equal(f.calls.locksReleased,1);assert.equal((await f.remove('drop')).status,200);
});
test('a concurrent removal cannot be overwritten by the booking move',async()=>{
 const f=fixture();f.sub.schedule=null;f.stripe.subscriptions.retrieve=async()=>{f.bookings[0].status='cancelled';return f.sub};assert.equal((await f.move()).status,409);assert.equal(f.bookings[0].classId,'class_drop');assert.equal(f.bookings[0].status,'cancelled');assert.equal(f.calls.locksReleased,1);
});
test('historical resolved schedule metadata does not permanently block remaining bookings',async()=>{
 const f=fixture();f.sub.schedule=null;f.sub.metadata.classCancellationScheduleId='sched_own';f.schedule.metadata.state='applied';f.schedule.status='released';f.schedule.subscription=null;f.schedule.released_subscription='sub_own';assert.equal((await f.move('keep')).status,200);
});
