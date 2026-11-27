require("@next/env").loadEnvConfig(process.cwd());
const assert=require("node:assert/strict"),Stripe=require("stripe"),{createClient}=require("@supabase/supabase-js");
const ACCOUNT="a1fb68e0-1b7f-4531-ac07-3bee2da1e42d",CHILD="f353c7be-b5c8-4b13-9c67-cec106031939";
const unwrap=r=>{if(r.error)throw Error(r.error.message);return r.data;};
(async()=>{
 const key=process.env.TEST_COMP_STRIPE_SECRET_KEY?.trim(),secret=process.env.TEST_COMP_STRIPE_WEBHOOK_SECRET?.trim();assert(key?.startsWith("sk_test_")&&secret);
 const stripe=new Stripe(key,{apiVersion:"2026-01-28.clover"}),origin=new URL(process.env.APP_URL||"http://localhost:3000");assert(["localhost","127.0.0.1"].includes(origin.hostname));
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const child=unwrap(await db.from("Children").select("firstName,lastName").eq("id",CHILD).eq("accountId",ACCOUNT).single());assert.equal(child.firstName,"Benjymne");assert.equal(child.lastName,"Carberryee");
 const before=unwrap(await db.from("Bookings").select("id,status,stripeSubscriptionId").eq("accountId",ACCOUNT).order("id"));
 const existing=unwrap(await db.from("ClassBookingGroups").select("id").eq("accountId",ACCOUNT).eq("childId",CHILD).eq("status","pending"));assert.equal(existing.length,0,"Do not interfere with an existing checkout");
 const prices=[];for await(const p of stripe.prices.list({active:true,type:"recurring",limit:100})){assert(!p.livemode);if(p.metadata.pricingYear==="26/27"&&p.metadata.bookingType==="competition"&&Number(p.metadata.hoursPerWeek)===2&&p.unit_amount===7035)prices.push(p)}assert.equal(prices.length,1);
 const hold=unwrap(await db.rpc("create_competition_class_booking_hold",{p_account_id:ACCOUNT,p_child_id:CHILD,p_selections:[{classId:"90877576-14b2-4ae9-abe7-a31cbc01aa07",bookedDurationMinutes:120}],p_hold_minutes:31}))[0];assert(hold?.booking_group_id);
 const groupId=hold.booking_group_id;
 let session;
 try{
  const customer=await stripe.customers.create({name:"Checkout expiry QA",metadata:{fixture:"eagle-checkout-expiry-qa",accountId:ACCOUNT,childId:CHILD}});assert(!customer.livemode);
  session=await stripe.checkout.sessions.create({mode:"subscription",customer:customer.id,line_items:[{price:prices[0].id,quantity:1}],success_url:new URL("/account",origin).href,cancel_url:new URL("/account",origin).href,metadata:{bookingGroupId:groupId,accountId:ACCOUNT,childId:CHILD,bookingType:"competition",fixture:"eagle-checkout-expiry-qa"}},{idempotencyKey:"qa-expiry-"+groupId});assert(!session.livemode);
  unwrap(await db.from("ClassBookingGroups").update({stripeCheckoutSessionId:session.id,stripeCustomerId:customer.id,holdExpiresAt:"infinity"}).eq("id",groupId).eq("accountId",ACCOUNT).eq("childId",CHILD));
  session=await stripe.checkout.sessions.expire(session.id);assert.equal(session.status,"expired");
  let event;
  for(let attempt=0;attempt<5&&!event;attempt++){event=(await stripe.events.list({types:["checkout.session.expired"],limit:20})).data.find(e=>e.data.object.id===session.id);if(!event)await new Promise(resolve=>setTimeout(resolve,500));}assert(event);assert(!event.livemode);
  const payload=JSON.stringify(event),signature=stripe.webhooks.generateTestHeaderString({payload,secret});
  const response=await fetch(new URL("/api/stripe/webhook",origin),{method:"POST",headers:{"Content-Type":"application/json","stripe-signature":signature},body:payload});assert(response.ok,await response.text());
  assert.equal(unwrap(await db.from("ClassBookingGroups").select("status").eq("id",groupId).single()).status,"expired");
  const items=unwrap(await db.from("ClassBookingGroupItems").select("status").eq("bookingGroupId",groupId));assert(items.every(item=>item.status==="expired"));
  assert.deepEqual(unwrap(await db.from("Bookings").select("id,status,stripeSubscriptionId").eq("accountId",ACCOUNT).order("id")),before);
  console.log(JSON.stringify({testOnly:true,genuineExpiryWebhookVerified:true,unpaidCapacityReleased:true,existingBookingsUnchanged:true}));
 }finally{
  if(session){const current=await stripe.checkout.sessions.retrieve(session.id);assert(!current.livemode);if(current.status==="open")await stripe.checkout.sessions.expire(session.id);assert.notEqual(current.status,"complete","Paid checkout requires reconciliation");}
  // Definitely unpaid fixture only; retain the history, release any hold after
  // a failed assertion without deleting customer booking records.
  unwrap(await db.from("ClassBookingGroupItems").update({status:"expired"}).eq("bookingGroupId",groupId).eq("status","pending"));
  unwrap(await db.from("ClassBookingGroups").update({status:"expired"}).eq("id",groupId).eq("status","pending"));
 }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
