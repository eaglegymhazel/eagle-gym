require("@next/env").loadEnvConfig(process.cwd());
const assert=require("node:assert/strict"),Stripe=require("stripe"),{createClient}=require("@supabase/supabase-js");
const ACCOUNT="a1fb68e0-1b7f-4531-ac07-3bee2da1e42d",CHILD="f353c7be-b5c8-4b13-9c67-cec106031939",ORIGINAL="15bcc53a-dd63-48fa-bde5-8873816516a2";
const FIXTURE="eagle-second-child-booking-test-v1",CLASS="d3bafa67-eee8-4a42-9188-0f36710b96b0",EMAIL="violetspawn@gmail.com";
const unwrap=r=>{if(r.error)throw Error(r.error.message);return r.data},test=o=>{assert.equal(o.livemode,false);return o;};
(async()=>{
 const key=process.env.TEST_COMP_STRIPE_SECRET_KEY?.trim();assert(key?.startsWith("sk_test_"));
 const stripe=new Stripe(key,{apiVersion:"2026-01-28.clover"});
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const account=unwrap(await db.from("Accounts").select("id,email").eq("id",ACCOUNT).single());assert.equal(account.email,EMAIL);
 const child=unwrap(await db.from("Children").select("id,firstName,lastName,competitionEligible,isArchived").eq("id",CHILD).eq("accountId",ACCOUNT).single());
 assert.equal(child.firstName,"Benjymne");assert.equal(child.lastName,"Carberryee");assert(!child.isArchived);
 const original=unwrap(await db.from("Bookings").select("id,classId,status,stripeSubscriptionId,bookedDurationMinutes").eq("accountId",ACCOUNT).eq("childId",ORIGINAL).order("id"));
 const originals=new Map();for(const id of new Set(original.filter(b=>b.stripeSubscriptionId&&b.stripeSubscriptionId.startsWith("sub_")&&b.classId!== "dc94a86e-3848-4666-8d37-8ca25c95ef63").map(b=>b.stripeSubscriptionId))){const sub=test(await stripe.subscriptions.retrieve(id));originals.set(id,JSON.stringify({price:sub.items.data[0].price.id,quantity:sub.items.data[0].quantity,anchor:sub.billing_cycle_anchor,invoice:sub.latest_invoice,status:sub.status,cancel:sub.cancel_at}));}
 const existing=unwrap(await db.from("Bookings").select("id,classId,stripeSubscriptionId").eq("accountId",ACCOUNT).eq("childId",CHILD).eq("status","active"));
 if(existing.length){assert.equal(existing.length,1);assert.equal(existing[0].classId,CLASS);const sub=test(await stripe.subscriptions.retrieve(existing[0].stripeSubscriptionId));assert.equal(sub.metadata.fixture,FIXTURE);console.log(JSON.stringify({alreadyConfigured:true,child:child.firstName+" "+child.lastName,bookingId:existing[0].id}));return;}
 const cls=unwrap(await db.from("Classes").select("id,className,weekday,startTime,endTime,durationMinutes,isCompetitionClass").eq("id",CLASS).single());assert(cls.isCompetitionClass);assert.equal(cls.durationMinutes,120);
 const rate=unwrap(await db.from("CompetitionPricing").select("monthlyPrice").eq("hoursPerWeek",2).single());assert.equal(Number(rate.monthlyPrice),70.35);
 const prices=[];for await(const p of stripe.prices.list({active:true,type:"recurring",limit:100})){test(p);if(p.metadata.bookingType==="competition"&&p.metadata.pricingYear==="26/27"&&Number(p.metadata.hoursPerWeek)===2&&p.unit_amount===7035&&p.currency==="gbp"&&p.recurring.interval==="month")prices.push(p);}assert.equal(prices.length,1);
 console.log(JSON.stringify({plan:{child:child.firstName+" "+child.lastName,class:cls.className,schedule:"Wednesday 16:00-18:00",monthlyGBP:70.35,enableCompetitionEligibility:!child.competitionEligible,stripe:"TEST only"},apply:process.argv.includes("--apply")}));
 if(!process.argv.includes("--apply"))return;
 const scope=async()=>{const current=unwrap(await db.from("Children").select("id,firstName,lastName,isArchived").eq("id",CHILD).eq("accountId",ACCOUNT).single());assert.equal(current.firstName,child.firstName);assert.equal(current.lastName,child.lastName);assert(!current.isArchived);};
 await scope();
 const customers=await stripe.customers.list({email:EMAIL,limit:100});customers.data.forEach(test);
 const fixtures=customers.data.filter(c=>c.metadata.fixture===FIXTURE&&c.metadata.accountId===ACCOUNT&&c.metadata.childId===CHILD);assert(fixtures.length<=1);
 const customer=fixtures[0]??test(await stripe.customers.create({email:EMAIL,name:"Benjymne competition account testing",metadata:{fixture:FIXTURE,accountId:ACCOUNT,childId:CHILD}},{idempotencyKey:FIXTURE+"-customer"}));
 const subscriptions=await stripe.subscriptions.list({customer:customer.id,status:"all",limit:100});subscriptions.data.forEach(test);
 const active=subscriptions.data.filter(s=>s.metadata.fixture===FIXTURE&&!["canceled","incomplete_expired"].includes(s.status));assert(active.length<=1);
 let sub=active[0],groupId=sub?.metadata.bookingGroupId;
 if(!groupId){
  const pending=unwrap(await db.from("ClassBookingGroups").select("id").eq("accountId",ACCOUNT).eq("childId",CHILD).eq("status","pending"));assert(pending.length<=1);
  if(pending.length) {
   const items=unwrap(await db.from("ClassBookingGroupItems").select("classId,bookedDurationMinutes").eq("bookingGroupId",pending[0].id).eq("status","pending"));assert.equal(items.length,1);assert.equal(items[0].classId,CLASS);assert.equal(items[0].bookedDurationMinutes,120);groupId=pending[0].id;
  } else {
   const hold=unwrap(await db.rpc("create_competition_class_booking_hold",{p_account_id:ACCOUNT,p_child_id:CHILD,p_selections:[{classId:CLASS,bookedDurationMinutes:120}],p_hold_minutes:31}));
   groupId=hold[0]?.booking_group_id;assert(groupId);
  }
 }
 await scope();
 unwrap(await db.from("ClassBookingGroups").update({holdExpiresAt:"infinity",stripeCustomerId:customer.id}).eq("id",groupId).eq("accountId",ACCOUNT).eq("childId",CHILD));
 if(!sub) {
  const pm=test(await stripe.paymentMethods.attach("pm_card_visa",{customer:customer.id},{idempotencyKey:FIXTURE+"-card"}));
  sub=test(await stripe.subscriptions.create({customer:customer.id,items:[{price:prices[0].id}],default_payment_method:pm.id,payment_behavior:"error_if_incomplete",metadata:{fixture:FIXTURE,accountId:ACCOUNT,childId:CHILD,bookingGroupId:groupId,bookingType:"competition",totalHours:"2",childFirstName:child.firstName,childLastName:child.lastName},expand:["latest_invoice"]},{idempotencyKey:FIXTURE+"-subscription-"+groupId}));
 }
 test(sub);assert.equal(sub.status,"active");assert.equal(sub.metadata.childId,CHILD);assert.equal(sub.metadata.accountId,ACCOUNT);assert.equal(sub.items.data[0].price.id,prices[0].id);
 const invoice=test(typeof sub.latest_invoice==="string"?await stripe.invoices.retrieve(sub.latest_invoice):sub.latest_invoice);assert.equal(invoice.status,"paid");assert.equal(invoice.amount_paid,7035);
 await scope();
 unwrap(await db.from("ClassBookingGroups").update({stripeSubscriptionId:sub.id,stripeCustomerId:customer.id}).eq("id",groupId).eq("accountId",ACCOUNT).eq("childId",CHILD));
 unwrap(await db.rpc("finalize_competition_addition",{p_group_id:groupId,p_subscription_id:sub.id,p_customer_id:customer.id}));
 unwrap(await db.from("Children").update({competitionEligible:true}).eq("id",CHILD).eq("accountId",ACCOUNT));
 const booked=unwrap(await db.from("Bookings").select("id,classId,status,bookedDurationMinutes,stripeSubscriptionId").eq("accountId",ACCOUNT).eq("childId",CHILD).eq("status","active"));assert.equal(booked.length,1);assert.equal(booked[0].stripeSubscriptionId,sub.id);assert.equal(booked[0].bookedDurationMinutes,120);
 assert.deepEqual(unwrap(await db.from("Bookings").select("id,classId,status,stripeSubscriptionId,bookedDurationMinutes").eq("accountId",ACCOUNT).eq("childId",ORIGINAL).order("id")),original);
 for(const [id,state] of originals){const current=test(await stripe.subscriptions.retrieve(id));assert.equal(JSON.stringify({price:current.items.data[0].price.id,quantity:current.items.data[0].quantity,anchor:current.billing_cycle_anchor,invoice:current.latest_invoice,status:current.status,cancel:current.cancel_at}),state);}
 console.log(JSON.stringify({ready:true,child:child.firstName+" "+child.lastName,bookingId:booked[0].id,subscriptionId:sub.id,monthlyGBP:70.35,day:"Wednesday",time:"4-6 pm",hours:2,competitionEligible:true,testOnly:true,originalChildUnchanged:true}));
})().catch(e=>{console.error("Second-child setup stopped; existing records retained:",e.message);process.exitCode=1;});
