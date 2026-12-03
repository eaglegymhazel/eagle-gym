require("@next/env").loadEnvConfig(process.cwd());
const assert=require("node:assert/strict"),Stripe=require("stripe"),{createClient}=require("@supabase/supabase-js"),{createServerClient}=require("@supabase/ssr");
const ACCOUNT="a1fb68e0-1b7f-4531-ac07-3bee2da1e42d",EMAIL="violetspawn@gmail.com",MON="d3bafa67-eee8-4a42-9188-0f36710b96b0";
const unwrap=r=>{if(r.error)throw Error(r.error.message);return r.data;};
(async()=>{
 const key=process.env.TEST_COMP_STRIPE_SECRET_KEY?.trim(),secret=process.env.TEST_COMP_STRIPE_WEBHOOK_SECRET?.trim();assert(key?.startsWith("sk_test_")&&secret);
 const stripe=new Stripe(key,{apiVersion:"2026-01-28.clover"}),origin=new URL(process.env.APP_URL||"http://localhost:3000");assert(["localhost","127.0.0.1"].includes(origin.hostname));
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const missedEvents=process.argv.includes('--recover-missed-events');
 // Exercise the same production recovery services, scoped to this authorized
 // TEST account, without delivering the cancellation boundary webhooks.
 const recover=async()=>{
  const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
  const cache=new Map();
  const files={'@/lib/membershipPolicy':'lib/membershipPolicy.ts',
   '@/lib/enrolledBookingStatus':'lib/enrolledBookingStatus.ts',
   './cancelSubscriptionBookings':'lib/server/cancelSubscriptionBookings.ts',
   './classCancellation':'lib/server/classCancellation.ts',
  };
  const load=file=>{
   if(cache.has(file))return cache.get(file);
   const loaded={exports:{}};
   const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
   vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{Date,console,process,Buffer})(name=>{
    if(name==='server-only'||['@/lib/classDisplay','./classes','./competitionStripePricing','./subscriptionManagement'].includes(name))return {};
    if(name==='@/lib/admin')return {supabaseAdmin:db};
    if(name==='next/cache')return {revalidateTag(){}};
    if(files[name])return load(files[name]);
    return require(name);
   },loaded,loaded.exports);
   cache.set(file,loaded.exports);return loaded.exports;
  };
  const result=await load('lib/server/cancellationReconciliation.ts').reconcileCancellationBookings({stripe,programme:'competition',livemode:false,accountId:ACCOUNT});
  assert(result.complete);assert.equal(result.failures.length,0,JSON.stringify(result.failures));
  console.log('Missed-event recovery completed:',JSON.stringify(result));
 };
 const original=unwrap(await db.from("Bookings").select("id,status,stripeSubscriptionId").eq("accountId",ACCOUNT).order("id"));
 const link=unwrap(await db.auth.admin.generateLink({type:"magiclink",email:EMAIL})),jar=new Map();
 const auth=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{cookies:{getAll:()=>[...jar].map(([name,value])=>({name,value})),setAll:values=>values.forEach(c=>jar.set(c.name,c.value))}});
 unwrap(await auth.auth.verifyOtp({token_hash:link.properties.hashed_token,type:"magiclink"}));
 const headers=()=>({Origin:origin.origin,"Content-Type":"application/json",Cookie:[...jar].map(([k,v])=>k+"="+v).join("; ")});
 const api=async(path,body)=>{const response=await fetch(new URL(path,origin),{method:body?"POST":"GET",headers:headers(),...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();assert(response.ok,data.error||data.message);return data};
 const forward=async(event)=>{assert(!event.livemode);const payload=JSON.stringify(event);const response=await fetch(new URL("/api/stripe/webhook",origin),{method:"POST",headers:{"Content-Type":"application/json","stripe-signature":stripe.webhooks.generateTestHeaderString({payload,secret})},body:payload});assert(response.ok,await response.text())};
 const eventsFor=async(type,id)=>{for(let i=0;i<20;i++){const events=await stripe.events.list({types:[type],limit:100});const event=events.data.find(e=>e.data.object.id===id);if(event)return event;await new Promise(resolve=>setTimeout(resolve,250));}throw Error("Expected test event not found: "+type);};
 const advance=async(clock,target)=>{await stripe.testHelpers.testClocks.advance(clock,{frozen_time:target});for(let i=0;i<150;i++){const state=await stripe.testHelpers.testClocks.retrieve(clock);if(state.status==="ready")return;await new Promise(resolve=>setTimeout(resolve,250));}throw Error("Test clock did not become ready");};
 let childId,sub,groupId;
 try{
  const child=(await api("/api/account/children/create",{firstName:"Quality",lastName:"Lifecycle",dateOfBirth:"2020-01-01",photoConsent:false,waiverAccepted:true,pickedUp:"Yes"})).child;childId=child.id;
  unwrap(await db.from("Children").update({competitionEligible:true}).eq("id",childId).eq("accountId",ACCOUNT));
  const prices=[];for await(const p of stripe.prices.list({active:true,type:"recurring",limit:100})){assert(!p.livemode);if(p.metadata.pricingYear==="26/27"&&p.metadata.bookingType==="competition")prices.push(p);}
  const p6=prices.find(p=>p.metadata.hoursPerWeek==="5"&&p.unit_amount===12020),p3=prices.find(p=>p.metadata.hoursPerWeek==="3"&&p.unit_amount===8914);assert(p6&&p3);
  const clock=await stripe.testHelpers.testClocks.create({frozen_time:Math.floor(Date.now()/1000),name:"Eagle cancellation lifecycle QA"});
  const customer=await stripe.customers.create({test_clock:clock.id,name:"QA cancellation lifecycle",metadata:{fixture:"eagle-cancellation-lifecycle-qa",accountId:ACCOUNT,childId}});assert(!customer.livemode);
  const pm=await stripe.paymentMethods.attach("pm_card_visa",{customer:customer.id});
  const available=(await api("/api/admin/classes")).classes;
  const selectedKeep=available.find(c=>c.isCompetitionClass&&c.durationMinutes===180&&(c.capacity==null||c.capacity>c.activeBookings+c.reservedPlaces));assert(selectedKeep,"An available three-hour class is needed");
  const hold=unwrap(await db.rpc("create_competition_class_booking_hold",{p_account_id:ACCOUNT,p_child_id:childId,p_selections:[{classId:MON,bookedDurationMinutes:120},{classId:selectedKeep.id,bookedDurationMinutes:180}],p_hold_minutes:31}))[0];groupId=hold.booking_group_id;assert(groupId);
  unwrap(await db.from("ClassBookingGroups").update({holdExpiresAt:"infinity",stripeCustomerId:customer.id}).eq("id",groupId).eq("childId",childId));
  sub=await stripe.subscriptions.create({customer:customer.id,default_payment_method:pm.id,items:[{price:p6.id}],metadata:{fixture:"eagle-cancellation-lifecycle-qa",accountId:ACCOUNT,childId,bookingGroupId:groupId,bookingType:"competition",totalHours:"5"},payment_behavior:"error_if_incomplete",expand:["latest_invoice"]});assert(!sub.livemode);assert.equal(sub.latest_invoice.status,"paid");
  unwrap(await db.from("ClassBookingGroups").update({stripeSubscriptionId:sub.id}).eq("id",groupId).eq("childId",childId));
  unwrap(await db.rpc("finalize_competition_addition",{p_group_id:groupId,p_subscription_id:sub.id,p_customer_id:customer.id}));
  const bookings=unwrap(await db.from("Bookings").select("id,classId,status").eq("accountId",ACCOUNT).eq("childId",childId).eq("stripeSubscriptionId",sub.id));assert.equal(bookings.length,2);
  const drop=bookings.find(b=>b.classId===MON),keep=bookings.find(b=>b.classId===selectedKeep.id);assert(drop&&keep);
  const preview=(await api("/api/account/class-cancellations",{action:"preview",bookingId:drop.id})).preview;assert.equal(preview.newMonthlyAmount,8914);assert.equal(preview.remainingHours,3);
  await api("/api/account/class-cancellations",{action:"cancel",bookingId:drop.id,previewToken:preview.previewToken});
  let scheduled=await stripe.subscriptions.retrieve(sub.id);assert(scheduled.schedule);assert.equal(scheduled.items.data[0].price.id,p6.id);
  assert(unwrap(await db.from("Bookings").select("status").eq("childId",childId)).every(b=>b.status==="active"));
  console.log("Notice scheduled: both real fixture bookings remain active; current monthly price unchanged.");
  // Advance one period first to stay within Stripe's two-interval clock limit.
  await advance(clock.id,scheduled.items.data[0].current_period_end+1);
  const clockState=await stripe.testHelpers.testClocks.retrieve(clock.id);
  if(clockState.frozen_time<preview.effectiveAt)await advance(clock.id,preview.effectiveAt);
  const changed=await stripe.subscriptions.retrieve(sub.id);assert.equal(changed.items.data[0].price.id,p3.id);
  const updatedEvent=await eventsFor("customer.subscription.updated",sub.id);
  if(missedEvents)await recover();else await forward(updatedEvent);
  let rows=unwrap(await db.from("Bookings").select("id,status").eq("childId",childId).eq("stripeSubscriptionId",sub.id));assert.equal(rows.find(b=>b.id===drop.id).status,"cancelled");assert.equal(rows.find(b=>b.id===keep.id).status,"active");
  // Replaying the same genuine event must not remove the remaining class.
  if(missedEvents)await recover();else await forward(updatedEvent);
  rows=unwrap(await db.from("Bookings").select("id,status").eq("childId",childId));assert.equal(rows.find(b=>b.id===keep.id).status,"active");
  let lower=await stripe.invoices.retrieve(changed.latest_invoice);assert(!lower.livemode);assert.equal(lower.amount_due,8914);
  if(lower.status==="draft")lower=await stripe.invoices.finalizeInvoice(lower.id);
  if(lower.status==="open")lower=await stripe.invoices.pay(lower.id);
  assert.equal(lower.status,"paid");assert.equal(lower.amount_paid,8914);
  console.log("Effective boundary: only selected class removed, remaining class active, GBP89.14 renewal paid; duplicate event safe.");
  const billing=await api("/api/account/subscriptions"),entry=billing.subscriptions.find(s=>s.bookingId===keep.id);assert(entry?.previewToken);
  await api("/api/account/subscriptions",{bookingId:keep.id,action:"cancel",previewToken:entry.previewToken});
  scheduled=await stripe.subscriptions.retrieve(sub.id);assert(scheduled.cancel_at);
  assert.equal(unwrap(await db.from("Bookings").select("status").eq("id",keep.id).single()).status,"active");
  await advance(clock.id,scheduled.cancel_at);
  const deleted=await eventsFor("customer.subscription.deleted",sub.id);
  if(missedEvents)await recover();else await forward(deleted);
  rows=unwrap(await db.from("Bookings").select("status").eq("childId",childId).eq("stripeSubscriptionId",sub.id));assert(rows.every(b=>b.status==="cancelled"));
  const upcoming=await api("/api/staff/cancellations");assert(!upcoming.rows.some(row=>row.bookings.some(b=>b.childId===childId)));
  console.log("Full cancellation boundary: remaining real fixture booking removed and no longer in upcoming cancellations.");
  assert.deepEqual(unwrap(await db.from("Bookings").select("id,status,stripeSubscriptionId").eq("accountId",ACCOUNT).neq("childId",childId).order("id")),original);
 }finally{
  if(sub){
   const current=await stripe.subscriptions.retrieve(sub.id);assert(!current.livemode);
   if(current.status!=="canceled")await stripe.subscriptions.cancel(sub.id,{prorate:false,invoice_now:false});
   const deleted=await eventsFor("customer.subscription.deleted",sub.id);await forward(deleted);
   unwrap(await db.from("BillingOperationLocks").update({active:false}).eq("account_id",ACCOUNT).eq("subscription_id",sub.id));
  }
  if(groupId){unwrap(await db.from("ClassBookingGroupItems").update({status:"cancelled"}).eq("bookingGroupId",groupId).eq("status","pending"));unwrap(await db.from("ClassBookingGroups").update({status:"failed"}).eq("id",groupId).eq("status","pending"));}
  if(childId){const result=await api("/api/account/children/delete",{childId,confirmDelete:true});assert(result.ok);console.log("Lifecycle QA fixture cancelled and child archived; original children/bookings untouched.");}
  await auth.auth.signOut({ scope: "local" });
 }
})().catch(error=>{console.error(error.message);process.exitCode=1});
