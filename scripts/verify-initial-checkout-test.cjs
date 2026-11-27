require("@next/env").loadEnvConfig(process.cwd());
const assert=require("node:assert/strict"),Stripe=require("stripe"),{createClient}=require("@supabase/supabase-js"),{createServerClient}=require("@supabase/ssr");
const ACCOUNT="a1fb68e0-1b7f-4531-ac07-3bee2da1e42d",EMAIL="violetspawn@gmail.com";
const unwrap=r=>{if(r.error)throw Error(r.error.message);return r.data};
(async()=>{
 const origin=new URL(process.env.APP_URL||"http://localhost:3000");assert(["localhost","127.0.0.1"].includes(origin.hostname));
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const before=unwrap(await db.from("Bookings").select("id,status,stripeSubscriptionId").eq("accountId",ACCOUNT).order("id"));
 const link=unwrap(await db.auth.admin.generateLink({type:"magiclink",email:EMAIL})),jar=new Map();
 const auth=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{cookies:{getAll:()=>[...jar].map(([name,value])=>({name,value})),setAll:values=>values.forEach(c=>jar.set(c.name,c.value))}});
 unwrap(await auth.auth.verifyOtp({token_hash:link.properties.hashed_token,type:"magiclink"}));
 const post=async(path,body)=>{const response=await fetch(new URL(path,origin),{method:"POST",headers:{Origin:origin.origin,"Content-Type":"application/json",Cookie:[...jar].map(([k,v])=>k+"="+v).join("; ")},body:JSON.stringify(body)});return {status:response.status,data:await response.json()}};
 let childId;
 try{
  const created=await post("/api/account/children/create",{firstName:"Quality",lastName:"Assurance",dateOfBirth:"2020-01-01",photoConsent:false,waiverAccepted:true,pickedUp:"Yes"});assert.equal(created.status,200,created.data.error);childId=created.data.child.id;
  unwrap(await db.from("Children").update({competitionEligible:true}).eq("id",childId).eq("accountId",ACCOUNT));
  for(const programme of ["competition","recreational"]){
   const prefix=programme==="competition"?"TEST_COMP":"TEST_REC",key=process.env[prefix+"_STRIPE_SECRET_KEY"]?.trim(),secret=process.env[prefix+"_STRIPE_WEBHOOK_SECRET"]?.trim();assert(key?.startsWith("sk_test_")&&secret);
   const stripe=new Stripe(key,{apiVersion:"2026-01-28.clover"});
   let body;
   if(programme==="competition"){
    const draft=await post("/api/booking-drafts/competition",{childId,selections:[{classId:"d3bafa67-eee8-4a42-9188-0f36710b96b0",bookedDurationMinutes:120}]});assert.equal(draft.status,200,draft.data.error);
    body={draftId:draft.data.draftId,acceptedTerms:true};
   }else{
    const cls=unwrap(await db.from("Classes").select("id,price").eq("isCompetitionClass",false).eq("weekday","Monday").eq("startTime","16:00").single());
    const configured=process.env.TEST_REC_STRIPE_STANDARD_PRICE_ID?.trim()||process.env.TEST_REC_STRIPE_PRICE_ID?.trim();let amount;
    if(configured){const price=await stripe.prices.retrieve(configured);assert(!price.livemode);amount=price.unit_amount;}
    else {const list=[];for await(const p of stripe.prices.list({active:true,type:"recurring",limit:100})){assert(!p.livemode);if(p.unit_amount===Math.round(Number(cls.price)*100)&&p.currency==="gbp")list.push(p)}assert.equal(list.length,1);amount=list[0].unit_amount;}
    body={childId,classIds:[cls.id],expectedMonthlyTotal:amount,acceptedTerms:true};
   }
   const rejected=await post("/api/checkout/"+programme,{...body,acceptedTerms:false});assert.equal(rejected.status,400);
   const first=await post("/api/checkout/"+programme,body);assert.equal(first.status,200,first.data.error);assert(first.data.url);
   const groups=unwrap(await db.from("ClassBookingGroups").select("id,stripeCheckoutSessionId,holdExpiresAt").eq("accountId",ACCOUNT).eq("childId",childId).eq("bookingType",programme).eq("status","pending"));assert.equal(groups.length,1);const group=groups[0];assert.equal(group.holdExpiresAt,"infinity");
   const session=await stripe.checkout.sessions.retrieve(group.stripeCheckoutSessionId);assert(!session.livemode);assert.equal(session.status,"open");assert.equal(session.metadata.cancellationNoticeDays,"30");assert(session.metadata.termsAcceptedAt);assert.equal(session.subscription,null);
   const resumed=await post("/api/checkout/"+programme,body);assert.equal(resumed.status,200,resumed.data.error);assert.equal(resumed.data.resumed,true);assert.equal(resumed.data.url,first.data.url);
   await stripe.checkout.sessions.expire(session.id);
   let event;for(let i=0;i<5&&!event;i++){event=(await stripe.events.list({types:["checkout.session.expired"],limit:30})).data.find(e=>e.data.object.id===session.id);if(!event)await new Promise(resolve=>setTimeout(resolve,500));}assert(event&&!event.livemode);
   const payload=JSON.stringify(event),response=await fetch(new URL("/api/stripe/webhook",origin),{method:"POST",headers:{"Content-Type":"application/json","stripe-signature":stripe.webhooks.generateTestHeaderString({payload,secret})},body:payload});assert(response.ok,await response.text());
   assert.equal(unwrap(await db.from("ClassBookingGroups").select("status").eq("id",group.id).single()).status,"expired");
   console.log(programme+": initial checkout created, terms recorded, existing checkout resumed, signed expiry released capacity; no payment.");
  }
  assert.deepEqual(unwrap(await db.from("Bookings").select("id,status,stripeSubscriptionId").eq("accountId",ACCOUNT).order("id")),before);
 }finally{
  if(childId){
   const groups=unwrap(await db.from("ClassBookingGroups").select("id,bookingType,stripeCheckoutSessionId").eq("accountId",ACCOUNT).eq("childId",childId).eq("status","pending"));
   for(const group of groups){
    if(group.stripeCheckoutSessionId){const key=process.env[group.bookingType==="competition"?"TEST_COMP_STRIPE_SECRET_KEY":"TEST_REC_STRIPE_SECRET_KEY"];assert(key.startsWith("sk_test_"));const stripe=new Stripe(key),session=await stripe.checkout.sessions.retrieve(group.stripeCheckoutSessionId);assert(!session.livemode);assert.notEqual(session.status,"complete");if(session.status==="open")await stripe.checkout.sessions.expire(session.id);}
    unwrap(await db.from("ClassBookingGroupItems").update({status:"expired"}).eq("bookingGroupId",group.id).eq("status","pending"));
    unwrap(await db.from("ClassBookingGroups").update({status:"expired"}).eq("id",group.id).eq("status","pending"));
   }
   const removed=await post("/api/account/children/delete",{childId,confirmDelete:true});assert(removed.data.ok,removed.data.message||removed.data.error);
   console.log("Temporary QA child archived; original bookings unchanged.");
  }
  await auth.auth.signOut({ scope: "local" });
 }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
