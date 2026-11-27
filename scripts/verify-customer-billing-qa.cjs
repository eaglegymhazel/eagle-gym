require("@next/env").loadEnvConfig(process.cwd());
const assert=require("node:assert/strict"),{createClient}=require("@supabase/supabase-js"),{createServerClient}=require("@supabase/ssr"),Stripe=require("stripe"),fs=require("fs"),vm=require("vm"),ts=require("typescript");
const ACCOUNT="a1fb68e0-1b7f-4531-ac07-3bee2da1e42d",CHILD="15bcc53a-dd63-48fa-bde5-8873816516a2",EMAIL="violetspawn@gmail.com";
const unwrap=r=>{if(r.error)throw Error(r.error.message);return r.data};
(async()=>{
 const origin=new URL(process.env.APP_URL||"http://localhost:3000");assert(["localhost","127.0.0.1"].includes(origin.hostname));
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 assert.equal(unwrap(await db.from("Accounts").select("email").eq("id",ACCOUNT).single()).email,EMAIL);
 const child=unwrap(await db.from("Children").select("firstName,lastName").eq("id",CHILD).eq("accountId",ACCOUNT).single());assert.equal(child.firstName,"StripeTest");assert.equal(child.lastName,"Stripe");
 const initialBookings=unwrap(await db.from("Bookings").select("id,classId,status,stripeSubscriptionId,bookingType,bookedDurationMinutes").eq("accountId",ACCOUNT).eq("childId",CHILD).order("id"));
 const link=unwrap(await db.auth.admin.generateLink({type:"magiclink",email:EMAIL})),jar=new Map();
 const auth=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{cookies:{getAll:()=>[...jar].map(([name,value])=>({name,value})),setAll:values=>values.forEach(c=>jar.set(c.name,c.value))}});
 unwrap(await auth.auth.verifyOtp({token_hash:link.properties.hashed_token,type:"magiclink"}));
 const request=async(path,method="GET",body)=>{const response=await fetch(new URL(path,origin),{method,headers:{Origin:origin.origin,"Content-Type":"application/json",Cookie:[...jar].map(([k,v])=>k+"="+v).join("; ")},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()}};
 try {
 const billing=await request("/api/account/subscriptions");assert.equal(billing.status,200);assert.equal(billing.data.subscriptions.length,3);
 const admin=await request("/api/admin/classes");
 if(admin.status===200){
  const cls=admin.data.classes.find(c=>c.id==="d3bafa67-eee8-4a42-9188-0f36710b96b0");assert(cls);
  const body={classId:cls.id,expected:{className:cls.className,capacity:cls.capacity},capacity:cls.capacity};
  assert.equal((await request("/api/admin/classes","PATCH",{...body,className:"FORBIDDEN QA NAME"})).status,400);
  assert.equal((await request("/api/admin/classes","PATCH",body)).status,200);
  if(cls.activeBookings+cls.reservedPlaces>0)assert.equal((await request("/api/admin/classes","PATCH",{...body,capacity:cls.activeBookings+cls.reservedPlaces-1})).status,409);
  const after=(await request("/api/admin/classes")).data.classes.find(c=>c.id===cls.id);assert.equal(after.capacity,cls.capacity);assert.equal(after.className,cls.className);
  console.log("Staff QA: read classes, reject name edit, reject below occupied capacity, accept no-op, class unchanged.");
 }else{assert.equal(admin.status,403);console.log("Member denied staff classes; authorized staff paths covered with mocks.");}
 const {error: lockError}=await db.from("BillingOperationLocks").select("subscription_id").eq("account_id",ACCOUNT).limit(1);assert(!lockError,"Billing lock migration unavailable");
 const scope={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/server/initialCheckoutLock.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:scope,exports:scope.exports,require:name=>name==="server-only"?{}:name==="@/lib/admin"?{supabaseAdmin:db}:name==="./subscriptionManagement"?{releaseBillingOperation:async(id,token)=>{unwrap(await db.from("BillingOperationLocks").update({active:false}).eq("subscription_id",id).eq("token",token))}}:require(name)});
 const lock=await scope.exports.claimInitialCheckout(ACCOUNT,"f353c7be-b5c8-4b13-9c67-cec106031939","competition");
 try{await assert.rejects(scope.exports.claimInitialCheckout(ACCOUNT,"f353c7be-b5c8-4b13-9c67-cec106031939","competition"));}finally{await scope.exports.releaseInitialCheckout(lock);}
 console.log("Database checkout lock concurrency verified; test lock released.");
 if(process.argv.includes("--exercise"))for(const programme of ["competition","recreational"]){
  const booking=initialBookings.find(b=>b.bookingType===programme&&b.status==="active");assert(booking);
  const key=process.env[programme==="competition"?"TEST_COMP_STRIPE_SECRET_KEY":"TEST_REC_STRIPE_SECRET_KEY"];assert(key?.startsWith("sk_test_"));const stripe=new Stripe(key,{apiVersion:"2026-01-28.clover"});
  const before=await stripe.subscriptions.retrieve(booking.stripeSubscriptionId);assert(!before.livemode);assert.equal(before.metadata.accountId,ACCOUNT);assert.equal(before.metadata.childId,CHILD);
  if(before.cancel_at||before.cancel_at_period_end||before.schedule){console.log(programme+": existing scheduled change preserved; mutation exercise skipped.");continue;}
  const stable=s=>({items:s.items.data.map(i=>({price:i.price.id,quantity:i.quantity,start:i.current_period_start,end:i.current_period_end})),anchor:s.billing_cycle_anchor,invoice:s.latest_invoice,status:s.status,card:s.default_payment_method});
  const fresh=await request("/api/account/subscriptions"),entry=fresh.data.subscriptions.find(s=>s.classBookings?.some(b=>b.bookingId===booking.id));assert(entry?.previewToken);assert(entry.cancellation.effectiveAt>=Date.now()/1000+30*86400-5);
  let scheduled=false;
  try{
   const result=await request("/api/account/subscriptions","POST",{bookingId:entry.bookingId,action:"cancel",previewToken:entry.previewToken});assert.equal(result.status,200,result.data.error);scheduled=true;
   const ending=await stripe.subscriptions.retrieve(before.id);assert.equal(ending.cancel_at,entry.cancellation.effectiveAt);assert.deepEqual(stable(ending),stable(before));
   const rows=unwrap(await db.from("Bookings").select("id,classId,status,stripeSubscriptionId,bookingType,bookedDurationMinutes").eq("accountId",ACCOUNT).eq("childId",CHILD).order("id"));assert.deepEqual(rows,initialBookings);
   const upcoming=await request("/api/staff/cancellations");if(admin.status===200){assert.equal(upcoming.status,200);assert(upcoming.data.rows.some(row=>row.bookings.some(b=>b.childId===CHILD)&&row.programme===programme));}
   console.log(programme+": cancellation scheduled, full paid period retained, booking/register rows remain active.");
  }finally{
   if(scheduled){const result=await request("/api/account/subscriptions","POST",{bookingId:entry.bookingId,action:"withdraw"});assert.equal(result.status,200,"Cleanup/reactivation failed: "+result.data.error);}
  }
  const restored=await stripe.subscriptions.retrieve(before.id);assert(!restored.cancel_at&&!restored.cancel_at_period_end);assert.deepEqual(stable(restored),stable(before));
  console.log(programme+": reactivation passed; invoice, price, quantity, card and billing date unchanged.");
 }
 assert.deepEqual(unwrap(await db.from("Bookings").select("id,classId,status,stripeSubscriptionId,bookingType,bookedDurationMinutes").eq("accountId",ACCOUNT).eq("childId",CHILD).order("id")),initialBookings);
 console.log("QA completed; original booking rows retained.");
 }finally{await auth.auth.signOut({ scope: "local" });}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
