/* eslint-disable @typescript-eslint/no-require-imports -- Isolated behavioral QA with mocked network services. */
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
const {NextRequest}=require("next/server");
function load(file,mocks={},env={},globals={}) {
 const mod={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(file,"utf8"),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext("(function(require,module,exports){"+code+"\n})",{process:{env:{NODE_ENV:"development",SUPABASE_SERVICE_ROLE_KEY:"qa-secret",...env}},console,Date,Intl,URL,Buffer,...globals})(name=>name==="server-only"?{}:name in mocks?mocks[name]:name==="@/lib/bookingAge"?load("lib/bookingAge.ts"):name==="@/lib/enrolledBookingStatus"?load("lib/enrolledBookingStatus.ts"):name==='@/lib/membershipPolicy'?load('lib/membershipPolicy.ts'):require(name),mod,mod.exports);
 return mod.exports;
}
const stamp=value=>Date.parse(value)/1000;
function monthlySub(overrides={}) {
 return {id:"sub_qa",customer:"cus_qa",livemode:false,status:"active",collection_method:"charge_automatically",billing_cycle_anchor:stamp("2026-11-23T12:00:00Z"),latest_invoice:{id:"in_qa",status:"paid"},metadata:{},discounts:[],automatic_tax:{enabled:false},items:{data:[{id:"si_qa",quantity:1,current_period_start:stamp("2026-11-23T12:00:00Z"),current_period_end:stamp("2026-12-23T12:00:00Z"),price:{id:"price_old",unit_amount:12020,currency:"gbp",billing_scheme:"per_unit",recurring:{interval:"month",interval_count:1,usage_type:"licensed"}},tax_rates:[],discounts:[]}]},...overrides};
}
function management() {
 return load("lib/server/subscriptionManagement.ts",{"@/lib/admin":{supabaseAdmin:{}}});
}
function stripePreview(amount=12020) {
 return {customers:{retrieve:async()=>({id:"cus_qa",balance:0})},invoices:{list:async()=>({data:[]}),createPreview:async()=>({amount_due:amount,currency:"gbp",lines:{has_more:false,data:[]}})},invoiceItems:{list:async()=>({data:[]})}};
}
test("cancelling the day after payment needs no further payment",async()=>{
 const result=await management().cancellationPreview(stripePreview(),monthlySub(),stamp("2026-11-24T12:00:00Z"));
 assert.equal(result.effectiveAt,stamp("2026-12-23T12:00:00Z"));
 assert.equal(result.payments.length,0);
});
test("notice ending exactly on renewal does not add another payment",async()=>{
 const at=stamp("2026-11-23T12:00:00Z");
 const result=await management().cancellationPreview(stripePreview(),monthlySub(),at);
 assert.equal(result.effectiveAt,stamp("2026-12-23T12:00:00Z"));assert.equal(result.payments.length,0);
});
test("month-end billing restores original 31st after February",async()=>{
 const sub=monthlySub({billing_cycle_anchor:stamp("2026-01-31T12:00:00Z")});
 sub.items.data[0].current_period_start=stamp("2026-01-31T12:00:00Z");sub.items.data[0].current_period_end=stamp("2026-02-28T12:00:00Z");
 const result=await management().cancellationPreview(stripePreview(),sub,stamp("2026-02-15T12:00:00Z"));
 assert.equal(result.effectiveAt,stamp("2026-03-31T12:00:00Z"));assert.equal(result.payments[0].date,stamp("2026-02-28T12:00:00Z"));
});
test("scheduled cancellation after final payment reports no future payments",async()=>{
 const sub=monthlySub({cancel_at:stamp("2027-01-23T12:00:00Z"),metadata:{customerCancellation:"true",cancellationRequestedAt:String(stamp("2026-11-24T12:00:00Z"))}});
 sub.items.data[0].current_period_end=sub.cancel_at;
 const result=await management().cancellationPreview(stripePreview(),sub,stamp("2026-12-24T12:00:00Z"));
 assert.equal(result.payments.length,0);assert(result.scheduled);
});
for(const [name,change]of [
 ["unpaid invoices",s=>s.latest_invoice.status="open"],["pending schedule",s=>s.schedule="sched_other"],
 ["discounts",s=>s.discounts=[{}]],["pending update",s=>s.pending_update={}],["paused collection",s=>s.pause_collection={}],
 ["automatic tax",s=>s.automatic_tax.enabled=true],
])test("cancellation refuses unsupported "+name,async()=>{const sub=monthlySub();change(sub);await assert.rejects(management().cancellationPreview(stripePreview(),sub,stamp("2026-11-24T12:00:00Z")));});
test("signed previews reject tampering and expiry",()=>{
 const api=management();const token=api.signBillingPreview({accountId:"own",expires:Date.now()+60000});
 assert.equal(api.readBillingPreview(token).accountId,"own");assert.throws(()=>api.readBillingPreview(token+"x"));assert.throws(()=>api.readBillingPreview(api.signBillingPreview({expires:1})));
});
test("customer labels honor two-hour bookings inside three-hour classes",()=>{
 const api=load("lib/classDisplay.ts");
 assert.equal(api.bookedClassEndTime("18:00",120,"21:00"),"20:00");
 assert.match(api.customerClassLabel({weekday:"Tuesday",startTime:"18:00",endTime:"21:00",className:"raw comp",bookedDurationMinutes:120}),/8:00 pm/);
 assert.equal(api.bookedClassEndTime("bad",120,"21:00"),"21:00");
});
function reconciliation(options={}) {
 const effective=stamp("2027-01-23T12:00:00Z"),rows=[{id:"booking_drop",status:"active"},{id:"booking_keep",status:"active"}],calls={writes:0,releases:0,tags:0};
 const schedule={id:"sched_qa",livemode:false,status:"active",customer:"cus_qa",subscription:"sub_qa",current_phase:{start_date:options.before?effective-1:effective},metadata:{kind:"class-cancellation",state:"pending",bookingId:"booking_drop",classId:"class_drop",accountId:"parent",childId:"child",programme:"competition",requestedAt:String(stamp("2026-11-24T12:00:00Z")),effectiveAt:String(effective),currentMonthlyAmount:"12020",newMonthlyAmount:"7035",remainingHours:"2",currency:"gbp",payments:"[]",newPriceId:"price_new",newQuantity:"1"}};
 const sub=monthlySub({customer:options.foreign?"cus_other":"cus_qa"});sub.items.data[0].price.id="price_new";
 const db={from(){let selected,write;const q={select(){return q},eq(key,value){if(key==="id")selected=value;return q},in(){return q},update(value){write=value;return q},maybeSingle:async()=>({data:rows.find(r=>r.id===selected),error:null}),then(resolve){if(write){calls.writes++;Object.assign(rows.find(r=>r.id===selected),write)}return Promise.resolve({data:[{id:selected}],error:null}).then(resolve)}};return q}};
 const stripe={subscriptions:{retrieve:async()=>sub},subscriptionSchedules:{update:async(_id,{metadata})=>{Object.assign(schedule.metadata,metadata);return schedule},release:async()=>{calls.releases++;schedule.status="released"}}};
 const api=load("lib/server/classCancellation.ts",{"@/lib/admin":{supabaseAdmin:db},"next/cache":{revalidateTag:()=>calls.tags++},"@/lib/classDisplay":{},"./classes":{},"./competitionStripePricing":{},"./subscriptionManagement":{}});
 return {api,stripe,schedule,rows,calls};
}
test("individual cancellation leaves all register bookings active before effective phase",async()=>{
 const f=reconciliation({before:true});await f.api.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.calls.writes,0);assert(f.rows.every(r=>r.status==="active"));
});
test("individual cancellation removes only selected booking at effective phase and retries safely",async()=>{
 const f=reconciliation();await f.api.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.rows[0].status,"cancelled");assert.equal(f.rows[1].status,"active");assert.equal(f.calls.writes,1);assert.equal(f.calls.tags,1);await f.api.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.calls.writes,1);
});
test("early schedule release is undo and does not remove a booking",async()=>{
 const f=reconciliation({before:true});f.schedule.status="released";f.schedule.released_at=stamp("2026-12-01T12:00:00Z");f.schedule.released_subscription=f.schedule.subscription;f.schedule.subscription=null;await f.api.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.calls.writes,0);
});
test("mismatched Stripe customer cannot cancel a database booking",async()=>{
 const f=reconciliation({foreign:true});await assert.rejects(f.api.reconcileClassCancellation(f.stripe,f.schedule));assert.equal(f.calls.writes,0);
});
test("individual cancellation removes legacy register enrollment statuses too",async()=>{
 for(const status of ["confirmed","current"]){const f=reconciliation();f.rows[0].status=status;await f.api.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.rows[0].status,"cancelled");assert.equal(f.rows[1].status,"active");}
});
function resumeFixture(status,exact=false,sessionId="cs_qa") {
 const calls={expired:0,writes:0};let table;
 const db={from(name){table=name;const t=name;const q={select(){return q},eq(){return q},gt(){return q},in(){return q},update(){calls.writes++;return q},then(resolve){return Promise.resolve({error:null,data:t==="ClassBookingGroups"?[{id:"group",stripeCheckoutSessionId:sessionId}]:[{bookingGroupId:"group",classId:exact?"new":"old",bookedDurationMinutes:120}]}).then(resolve)}};return q}};
 const api=load("lib/server/resumableClassCheckout.ts",{"@/lib/admin":{supabaseAdmin:db}});
 const stripe={checkout:{sessions:{retrieve:async()=>({status,url:"https://checkout.test",metadata:{bookingGroupId:"group"}}),expire:async()=>{calls.expired++}}}};
 return {calls,run:()=>api.findResumableClassCheckout({stripe,accountId:"parent",childId:"child",bookingType:"competition",selections:[{classId:"new",bookedDurationMinutes:120}]}),unused:()=>table};
}
test("different-class open checkout is expired before another subscription can be created",async()=>{
 const f=resumeFixture("open");assert.equal((await f.run()).status,"none");assert.equal(f.calls.expired,1);
});
test("identical selection resumes the existing checkout",async()=>{
 const f=resumeFixture("open",true);assert.equal((await f.run()).status,"open");assert.equal(f.calls.expired,0);assert.equal(f.calls.writes,0);
});
test("completed different-class checkout blocks creating another subscription",async()=>{
 const f=resumeFixture("complete");assert.equal((await f.run()).status,"processing");assert.equal(f.calls.writes,0);
});
test("checkout being prepared is not cancelled by a second request",async()=>{
 const f=resumeFixture("open",false,null);assert.equal((await f.run()).status,"processing");assert.equal(f.calls.writes,0);
});
function staffFixture(role="member") {
 const calls={rpc:[],mutations:0};
 const db={rpc:async(name,body)=>{calls.rpc.push({name,body});return {data:[],error:null}}};
 const api=load("app/api/admin/classes/route.ts",{"@/lib/admin":{supabaseAdmin:db},"next/cache":{revalidatePath(){},revalidateTag(){}},"@/lib/server/authRouteClient":{createAuthRouteClient:()=>({supabase:{auth:{getUser:async()=>({data:{user:role==="signed-out"?null:{id:"staff"}}})}},applyCookies:r=>r})},"@/lib/server/webAccountRole":{getWebAccountRoleForUser:async()=>role}});
 return {calls,api,patch:body=>api.PATCH(new NextRequest("https://gym.test/api/admin/classes",{method:"PATCH",headers:{Origin:"https://gym.test","Content-Type":"application/json"},body:JSON.stringify(body)}))};
}
for(const role of ["member","signed-out"])test("manage classes denies "+role+" without reaching privileged RPC",async()=>{const f=staffFixture(role);const response=await f.api.GET(new NextRequest("https://gym.test/api/admin/classes"));assert.equal(response.status,role==="member"?403:401);assert.equal(f.calls.rpc.length,0)});
test("manage classes accepts only capacity and preserves locked class-name snapshot",async()=>{
 const f=staffFixture("admin"),body={classId:"11111111-1111-4111-8111-111111111111",expected:{className:"Monday",capacity:28},capacity:29};
 assert.equal((await f.patch({...body,className:"New name"})).status,400);
 assert.equal((await f.patch({...body,startTime:"19:00"})).status,400);
 assert.equal((await f.patch({...body,capacity:-1})).status,400);assert.equal(f.calls.rpc.length,0);
 assert.equal((await f.patch(body)).status,200);assert.equal(f.calls.rpc[0].body.p_class_name,"Monday");assert.equal(f.calls.rpc[0].body.p_capacity,29);
});
for(const programme of ["competition","recreational"]) {
 test(programme+" new checkout rejects foreign origins before any service access",async()=>{
  const mocks={"@/lib/admin":{},"@/lib/server/initialCheckoutLock":{},"@/lib/server/bookingContext":{},"@/lib/server/stripeCheckoutCustomer":{},"@/lib/server/resumableClassCheckout":{},"@/lib/server/competitionBookingDrafts":{},"@/lib/server/classes":{},"@/lib/competitionBookingSelection":{},"@/lib/server/competitionStripePricing":{getCompetitionStripeSecretKey:()=> "sk_test_qa"},"@/lib/server/recreationalStripePricing":{},"@/lib/recreationalClassPricing":{}};
  const api=load("app/api/checkout/"+programme+"/route.ts",mocks);
  const r=await api.POST(new Request("https://gym.test/api/checkout/"+programme,{method:"POST",headers:{Origin:"https://other.test"},body:"{}"}));assert.equal(r.status,403);
 });
 test(programme+" new checkout enforces terms before holds, sessions or subscriptions",async()=>{
  const mocks={"@/lib/admin":{},"@/lib/server/initialCheckoutLock":{},"@/lib/server/bookingContext":{getBookingContext:async()=>({status:"existing",accountId:"parent",children:[{id:"child"}]})},"@/lib/server/stripeCheckoutCustomer":{},"@/lib/server/resumableClassCheckout":{},"@/lib/server/competitionBookingDrafts":{},"@/lib/server/classes":{},"@/lib/competitionBookingSelection":{},"@/lib/server/competitionStripePricing":{getCompetitionStripeSecretKey:()=>"sk_test_qa"},"@/lib/server/recreationalStripePricing":{recreationalStripe:()=>({})},"@/lib/recreationalClassPricing":{}};
  const api=load("app/api/checkout/"+programme+"/route.ts",mocks);
  const r=await api.POST(new Request("https://gym.test/api/checkout/"+programme,{method:"POST",headers:{Origin:"https://gym.test","Content-Type":"application/json"},body:JSON.stringify({childId:"child",classIds:["class"],acceptedTerms:false})}));assert.equal(r.status,400);assert.match((await r.json()).error,/accept/);
 });
}

test("initial checkout lock excludes concurrent attempts and permits safe retry after release",async()=>{
 const rows=new Map();
 const db={from(){return {
  async insert(row){if(rows.has(row.subscription_id))return {error:{code:"23505"}};rows.set(row.subscription_id,{...row});return {error:null}},
  update(value){const conditions={};const q={eq(key,val){conditions[key]=val;return q},select:async()=>{const row=rows.get(conditions.subscription_id);if(row&&Object.entries(conditions).every(([k,v])=>row[k]===v)){Object.assign(row,value);return {data:[{subscription_id:row.subscription_id}],error:null}}return {data:[],error:null}}};return q},
 }}};
 const api=load("lib/server/initialCheckoutLock.ts",{"@/lib/admin":{supabaseAdmin:db},"./subscriptionManagement":{releaseBillingOperation:async(id,token)=>{const row=rows.get(id);if(row?.token===token)row.active=false}}});
 const first=await api.claimInitialCheckout("parent","child","competition");
 await assert.rejects(api.claimInitialCheckout("parent","child","competition"),/already/);
 await api.releaseInitialCheckout(first);
 await assert.rejects(api.claimInitialCheckout("other-parent","child","competition"),/already/);
 const second=await api.claimInitialCheckout("parent","child","competition");assert.notEqual(second.token,first.token);
 await api.releaseInitialCheckout(first);assert.equal(rows.get(second.id).active,true);
 await api.releaseInitialCheckout(second);assert.equal(rows.get(second.id).active,false);
});
test("class-based invoice adjustment preserves the approved amount rather than native day proration",async()=>{
 const calls=[];const stripe={invoices:{createPreview:async params=>{calls.push(params);return {amount_due:params.invoice_items?750:900,total:params.invoice_items?750:900,currency:"gbp",lines:{has_more:false}}}}};
 const api=load("lib/server/classAdditionInvoice.ts"),sub=monthlySub({currency:"gbp"});sub.items.data[0].price.product="prod_qa";
 const quote=await api.previewClassAdditionInvoice(stripe,sub,[{id:"si_qa",price:"new"}],123,750);
 assert.equal(quote.amount,750);assert.equal(quote.invoiceItems[0].price_data.unit_amount,-150);
 assert.equal(calls[0].subscription_details.proration_date,123);assert.equal(calls[1].invoice_items[0].amount,-150);
});
test("class-based invoice rejects a mismatched corrected invoice",async()=>{
 const api=load("lib/server/classAdditionInvoice.ts"),sub=monthlySub({currency:"gbp"});sub.items.data[0].price.product="prod_qa";
 await assert.rejects(api.previewClassAdditionInvoice({invoices:{createPreview:async()=>({amount_due:900,total:900,currency:"gbp",lines:{has_more:false}})}},sub,[],123,750),/verified/);
});
test('joining adjustment accounts for a negative native total even when Stripe reports zero due',async()=>{
 for(const amount of [0,750]){
  const calls=[],stripe={invoices:{createPreview:async params=>{calls.push(params);return params.invoice_items?{amount_due:amount,total:amount,starting_balance:0,ending_balance:0,currency:'gbp',lines:{has_more:false}}:{amount_due:0,total:-200,starting_balance:0,ending_balance:-200,currency:'gbp',lines:{has_more:false}}}}};
  const api=load('lib/server/classAdditionInvoice.ts'),sub=monthlySub({currency:'gbp'});sub.items.data[0].price.product='prod_qa';
  const quote=await api.previewClassAdditionInvoice(stripe,sub,[{id:'si_qa',price:'new'}],123,amount);
  assert.equal(quote.amount,amount);assert.equal(quote.invoiceItems[0].price_data.unit_amount,amount+200);assert.equal(calls[1].invoice_items[0].amount,amount+200);
 }
});
test('joining preview refuses to consume an existing customer balance or leave an unintended credit',async()=>{
 const api=load('lib/server/classAdditionInvoice.ts'),sub=monthlySub({currency:'gbp'});sub.items.data[0].price.product='prod_qa';
 await assert.rejects(api.previewClassAdditionInvoice({invoices:{createPreview:async()=>({amount_due:0,total:0,starting_balance:-100,currency:'gbp',lines:{has_more:false}})}},sub,[],123,0),/billing review/);
 await assert.rejects(api.previewClassAdditionInvoice({invoices:{createPreview:async()=>({amount_due:0,total:0,starting_balance:0,ending_balance:-100,currency:'gbp',lines:{has_more:false}})}},sub,[],123,0),/verified/);
});

test("staff cancellations endpoint denies members and signed-out users before reading Stripe",async()=>{
 for(const access of [{status:"unauthorized"},{status:"authenticated",role:"member"}]){
 const api=load("app/api/staff/cancellations/route.ts",{"@/lib/classDisplay":{},"@/lib/server/webAccountRole":{getCurrentUserWebAccountRole:async()=>access},"@/lib/admin":{},"@/lib/server/subscriptionManagement":{},"@/lib/server/classCancellation":{}});
 assert.equal((await api.GET()).status,access.status==="unauthorized"?401:403);
 }
});

test("18-month preschool eligibility and inclusive whole-year limits stay consistent",()=>{
 const api=load("lib/bookingAge.ts"),at=Date.parse("2026-11-26T12:00:00Z");
 assert.equal(api.bookingAge("2025-05-26",at),1.5);
 assert(api.eligibleBookingAge(api.bookingAge("2025-05-26",at),1.5,3));
 assert(!api.eligibleBookingAge(api.bookingAge("2025-05-27",at),1.5,3));
 assert(api.eligibleBookingAge(api.bookingAge("2019-01-01",at),4,7));
 assert(!api.eligibleBookingAge(api.bookingAge("2018-11-26",at),4,7));
 assert.equal(api.bookingAge("2027-01-01",at),null);assert.equal(api.bookingAge("2025-02-31",at),null);
});
test("expired checkout resume releases a confirmed unpaid reservation",async()=>{
 const f=resumeFixture("expired");assert.equal((await f.run()).status,"none");assert.equal(f.calls.writes,2);
});
function expiryFixture(status="pending",sessionStatus="expired"){
 const calls={writes:[],filters:[]};
 const db={from(table){const q={select(){return q},eq(k,v){calls.filters.push([k,v]);return q},maybeSingle:async()=>({data:{id:"group",status},error:null}),update(value){calls.writes.push({table,value});return q},then(resolve){return Promise.resolve({error:null}).then(resolve)}};return q;}};
 const api=load("lib/server/expireClassCheckout.ts",{"@/lib/admin":{supabaseAdmin:db},"next/cache":{revalidateTag(){}}});
 const session={id:"cs_qa",status:sessionStatus,mode:"subscription",customer:"cus_qa",metadata:{bookingType:"competition",bookingGroupId:"group",accountId:"parent",childId:"child"}};
 return {api,session,calls};
}
test("signed expiry frees pending class holds using exact account, child, customer and session",async()=>{
 const f=expiryFixture();await f.api.expireClassCheckout(f.session);assert.equal(f.calls.writes.length,2);assert(f.calls.writes.every(write=>write.value.status==="expired"));
 for(const field of ["accountId","childId","stripeCustomerId","stripeCheckoutSessionId"])assert(f.calls.filters.some(([key])=>key===field));
});
test("late expiry cannot remove a paid reservation or an active booking",async()=>{
 const f=expiryFixture("paid");await f.api.expireClassCheckout(f.session);assert.equal(f.calls.writes.length,0);
 const active=expiryFixture("pending","complete");await active.api.expireClassCheckout(active.session);assert.equal(active.calls.writes.length,0);
});

for(const programme of ["competition","recreational"])test(programme+" initial checkout refuses an existing subscription including legacy class flags",async()=>{
 let released=0,claims=0;
 const rows=[{id:"booking",bookingType:null,Classes:{isCompetitionClass:programme==="competition"}}];
 const db={from(){const q={select(){return q},eq(){return q},then(resolve){return Promise.resolve({data:rows,error:null}).then(resolve)}};return q}};
 const mocks={
  "@/lib/bookingAge":{},"@/lib/admin":{supabaseAdmin:db},
  "@/lib/server/initialCheckoutLock":{claimInitialCheckout:async()=>{claims++;return {id:"lock",token:"token"}},releaseInitialCheckout:async()=>{released++}},
  "@/lib/server/bookingContext":{getBookingContext:async()=>({status:"existing",accountId:"parent",children:[{id:"child",competitionEligible:true}]})},
  "@/lib/server/competitionBookingDrafts":{getCompetitionBookingDraftById:async()=>({childId:"child",selections:[{classId:"class",bookedDurationMinutes:120}]})},
  "@/lib/server/stripeCheckoutCustomer":{},"@/lib/server/resumableClassCheckout":{},"@/lib/server/classes":{},"@/lib/competitionBookingSelection":{},
  "@/lib/server/competitionStripePricing":{getCompetitionStripeSecretKey:()=>"sk_test_qa"},
  "@/lib/server/recreationalStripePricing":{recreationalStripe:()=>({})},"@/lib/recreationalClassPricing":{},
 };
 const api=load("app/api/checkout/"+programme+"/route.ts",mocks);
 const response=await api.POST(new Request("https://gym.test/api/checkout/"+programme,{method:"POST",headers:{Origin:"https://gym.test","Content-Type":"application/json"},body:JSON.stringify({childId:"child",draftId:"draft",classIds:["class"],acceptedTerms:true})}));
 assert.equal(response.status,409);assert.equal(claims,1);assert.equal(released,1);
});
test("billing cache deduplicates simultaneous and repeat reads until explicit invalidation",async()=>{
 let calls=0;
 const react={createContext:()=>({Provider:"provider"}),useRef:value=>({current:value}),useState:value=>[value,()=>{}],useCallback:fn=>fn,useMemo:fn=>fn()};
 const api=load("components/AccountBillingCache.tsx",{react},{},{fetch:async()=>{calls++;return {ok:true,json:async()=>({subscriptions:[]})}}});
 const cache=api.AccountBillingCache({children:null}).props.value;
 await Promise.all([cache.read("/billing"),cache.read("/billing")]);assert.equal(calls,1);
 await cache.read("/billing");assert.equal(calls,1);cache.invalidate();await cache.read("/billing");assert.equal(calls,2);
});
test("multi-child groups keep both programmes together and do not merge identical names",()=>{
 const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
 const styles=new Proxy({},{get:(_target,key)=>String(key)});
 const api=load("components/ChildBookingSections.tsx",{"./childBookingSections.module.css":{default:styles}});
 const entries=[{key:"one",childId:"child-a",childName:"Same Name",count:2,programme:"competition",content:React.createElement("p",null,"A competition")},{key:"two",childId:"child-a",childName:"Same Name",count:1,programme:"recreational",content:React.createElement("p",null,"A recreation")},{key:"three",childId:"child-b",childName:"Same Name",count:1,programme:"competition",content:React.createElement("p",null,"B competition")}];
 const markup=renderToStaticMarkup(React.createElement(api.default,{enabled:true,unit:"class",entries}));
 assert.equal((markup.match(/<details/g)||[]).length,2);assert.match(markup,/3 classes/);assert.match(markup,/A competition/);assert.match(markup,/A recreation/);
 const direct=renderToStaticMarkup(React.createElement(api.default,{enabled:false,unit:"class",entries:entries.slice(0,2)}));assert(!direct.includes("<details"));
});
function cardFixture(options={}) {
 const calls={updates:0,claims:0,releases:0,schedules:0,emails:0};
 const sub=monthlySub({metadata:options.metadata??{},default_payment_method:options.currentMethod??"pm_old",livemode:options.wrongMode??false});
 const stripe={subscriptions:{retrieve:async()=>sub,update:async(_id,value)=>{calls.updates++;Object.assign(sub.metadata,value.metadata);sub.default_payment_method=value.default_payment_method}},setupIntents:{retrieve:async()=>({id:"seti_qa",status:"succeeded",livemode:false,customer:options.foreign?"cus_other":"cus_qa",payment_method:"pm_new"})},subscriptionSchedules:{update:async()=>{calls.schedules++}}};
 class FakeStripe {constructor(){return stripe;}}
 const db={from(){const q={select(){return q},eq(){return q},then(resolve){return Promise.resolve({data:[{accountId:"parent",stripeCustomerId:"cus_qa",bookingType:"competition"}],error:null}).then(resolve)}};return q}};
 const api=load("lib/server/subscriptionCardUpdate.ts",{"./accountChangeEmails":{prepareSubscriptionCardEmail:async()=>{calls.emails++}},stripe:{default:FakeStripe},"@/lib/admin":{supabaseAdmin:db},"./subscriptionManagement":{claimBillingOperation:async()=>{calls.claims++},releaseBillingOperation:async()=>{calls.releases++}},"./classCancellation":{pendingClassCancellation:async()=>options.schedule?{schedule:{id:"sched_qa"}}:null}},{TEST_COMP_STRIPE_SECRET_KEY:"sk_test_qa"});
 const session={id:"cs_qa",status:"complete",mode:"setup",livemode:false,customer:"cus_qa",setup_intent:"seti_qa",created:100,metadata:{bookingType:"subscription-card-update",programme:"competition",accountId:"parent",subscriptionId:"sub_qa",operationToken:"token"}};
 return {api,calls,session,sub};
}
test("card update rejects mismatched setup customer and mode before writes",async()=>{
 for(const options of [{foreign:true},{wrongMode:true}]){const f=cardFixture(options);await assert.rejects(f.api.updateSubscriptionCard(f.session));assert.equal(f.calls.updates,0);}
});
test("older card setup return cannot replace a newer saved card",async()=>{
 const f=cardFixture({metadata:{cardUpdatedAt:"101",cardUpdateSession:"cs_newer"}});assert.equal(await f.api.updateSubscriptionCard(f.session),"superseded");assert.equal(f.calls.updates,0);assert.equal(f.calls.claims,0);
});
test("card webhook and return deduplicate and synchronize a pending class-change schedule",async()=>{
 const f=cardFixture({schedule:true});
 const result=await Promise.all([f.api.updateSubscriptionCard(f.session),f.api.updateSubscriptionCard(f.session)]);
 assert.equal(result[0],"saved");assert.equal(result[1],"saved");assert.equal(f.calls.updates,1);assert.equal(f.calls.schedules,1);assert.equal(f.calls.emails,1);
 assert.equal(await f.api.updateSubscriptionCard(f.session),"saved");assert.equal(f.calls.updates,1);assert.equal(f.calls.emails,1);
});

test("checkout never takes over an existing Stripe customer owned by another account",async()=>{
 const calls={updates:0};
 const stripe={customers:{retrieve:async()=>({id:"cus_other",email:"same@example.com",metadata:{accountId:"other-parent"}}),update:async()=>{calls.updates++}}};
 const api=load("lib/server/stripeCheckoutCustomer.ts");
 await assert.rejects(api.getOrCreateStripeCheckoutCustomer({stripe,email:"same@example.com",accountId:"parent",existingCustomerId:"cus_other"}),/does not belong/);
 assert.equal(calls.updates,0);
});
test("checkout email lookup ignores another account's matching customer",async()=>{
 let updates=0,creates=0;
 const stripe={customers:{list:async()=>({data:[{id:"cus_other",email:"same@example.com",metadata:{accountId:"other-parent"}}]}),update:async()=>{updates++},create:async()=>{creates++;return {id:"cus_new"}}}};
 const api=load("lib/server/stripeCheckoutCustomer.ts");
 assert.equal(await api.getOrCreateStripeCheckoutCustomer({stripe,email:"same@example.com",accountId:"parent"}),"cus_new");
 assert.equal(updates,0);assert.equal(creates,1);
});

test("recreational checkout resumes by class even when held duration is populated",async()=>{
 const db={from(table){const q={select(){return q},eq(){return q},gt(){return q},in(){return q},then(resolve){return Promise.resolve({error:null,data:table==="ClassBookingGroups"?[{id:"group",stripeCheckoutSessionId:"cs_qa"}]:[{bookingGroupId:"group",classId:"class",bookedDurationMinutes:60}]}).then(resolve)}};return q}};
 let expired=0;const stripe={checkout:{sessions:{retrieve:async()=>({status:"open",url:"https://checkout.test",metadata:{bookingGroupId:"group"}}),expire:async()=>{expired++}}}};
 const api=load("lib/server/resumableClassCheckout.ts",{"@/lib/admin":{supabaseAdmin:db}});
 assert.equal((await api.findResumableClassCheckout({stripe,accountId:"parent",childId:"child",bookingType:"recreational",selections:[{classId:"class",bookedDurationMinutes:null}]})).status,"open");
 assert.equal(expired,0);
});

test('cancelling later than the day after payment takes exactly one more payment',async()=>{
 for(const now of ['2026-11-25T00:00:00Z','2026-12-22T23:59:00Z']){
 const result=await management().cancellationPreview(stripePreview(),monthlySub(),stamp(now));
 assert.equal(result.effectiveAt,stamp('2027-01-23T12:00:00Z'));assert.equal(result.payments.length,1);assert.equal(result.payments[0].date,stamp('2026-12-23T12:00:00Z'));
 }
});
test('the day-after allowance lasts until UK midnight, not 24 hours after payment',async()=>{
 const result=await management().cancellationPreview(stripePreview(),monthlySub(),stamp('2026-11-24T23:59:59Z'));
 assert.equal(result.effectiveAt,stamp('2026-12-23T12:00:00Z'));assert.equal(result.payments.length,0);
});
test('UK summer-time midnight closes the allowance even before UTC midnight',async()=>{
 const sub=monthlySub({billing_cycle_anchor:stamp('2026-07-23T09:00:00Z')});
 sub.items.data[0].current_period_start=stamp('2026-07-23T09:00:00Z');sub.items.data[0].current_period_end=stamp('2026-08-23T09:00:00Z');
 const before=await management().cancellationPreview(stripePreview(),sub,stamp('2026-07-24T22:59:59Z'));
 const after=await management().cancellationPreview(stripePreview(),sub,stamp('2026-07-24T23:00:00Z'));
 assert.equal(before.payments.length,0);assert.equal(after.payments.length,1);assert.equal(after.effectiveAt,stamp('2026-09-23T09:00:00Z'));
});
test('a short February billing month does not impose the former 30-day minimum',async()=>{
 const sub=monthlySub({billing_cycle_anchor:stamp('2027-02-01T12:00:00Z')});
 sub.items.data[0].current_period_start=stamp('2027-02-01T12:00:00Z');sub.items.data[0].current_period_end=stamp('2027-03-01T12:00:00Z');
 const result=await management().cancellationPreview(stripePreview(),sub,stamp('2027-02-02T23:59:00Z'));
 assert.equal(result.effectiveAt,stamp('2027-03-01T12:00:00Z'));assert.equal(result.payments.length,0);
});
test('month-end payment window follows the actual February boundary',async()=>{
 for(const [start,end,now] of [['2027-02-28','2027-03-31','2027-03-01'],['2028-02-29','2028-03-31','2028-03-01']]){
 const sub=monthlySub({billing_cycle_anchor:stamp(start.slice(0,4)+'-01-31T12:00:00Z')});
 sub.items.data[0].current_period_start=stamp(start+'T12:00:00Z');sub.items.data[0].current_period_end=stamp(end+'T12:00:00Z');
 const result=await management().cancellationPreview(stripePreview(),sub,stamp(now+'T23:59:00Z'));
 assert.equal(result.payments.length,0);assert.equal(result.effectiveAt,stamp(end+'T12:00:00Z'));
 }
});
test('new-policy individual cancellation reconciles an end less than 30 days after request',async()=>{
 const f=reconciliation();f.schedule.metadata.cancellationPolicyVersion='payment-date-v1';f.schedule.metadata.requestedAt=String(effectiveAt(f)-7*86400);
 await f.api.reconcileClassCancellation(f.stripe,f.schedule);assert.equal(f.rows[0].status,'cancelled');assert.equal(f.rows[1].status,'active');
 function effectiveAt(f){return Number(f.schedule.metadata.effectiveAt)}
});
test('legacy schedule validation remains intact and existing agreed dates are not shortened',async()=>{
 const f=reconciliation();f.schedule.metadata.requestedAt=String(Number(f.schedule.metadata.effectiveAt)-7*86400);
 await assert.rejects(f.api.reconcileClassCancellation(f.stripe,f.schedule),/billing review/);assert.equal(f.calls.writes,0);
 const sub=monthlySub({cancel_at:stamp('2027-01-23T12:00:00Z'),metadata:{customerCancellation:'true'}});
 const preview=await management().cancellationPreview(stripePreview(),sub,stamp('2026-11-24T12:00:00Z'));
 assert.equal(preview.effectiveAt,sub.cancel_at);assert.equal(preview.payments.length,1);
});
