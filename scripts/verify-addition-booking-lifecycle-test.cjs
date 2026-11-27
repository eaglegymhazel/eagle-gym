// Actual local addition APIs + TEST Stripe + real, temporary account-scoped
// bookings. No live Stripe calls; fixtures are cancelled/archived in finally.
require('@next/env').loadEnvConfig(process.cwd());
const assert=require('node:assert/strict'),Stripe=require('stripe'),{createClient}=require('@supabase/supabase-js'),{createServerClient}=require('@supabase/ssr');
const ACCOUNT='a1fb68e0-1b7f-4531-ac07-3bee2da1e42d',EMAIL='violetspawn@gmail.com';
const unwrap=r=>{if(r.error)throw Error(r.error.message);return r.data;};
(async()=>{
 const origin=new URL(process.env.APP_URL||'http://localhost:3000');assert(['localhost','127.0.0.1'].includes(origin.hostname));
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const original=unwrap(await db.from('Bookings').select('id,status,stripeSubscriptionId').eq('accountId',ACCOUNT).order('id'));
 const login=unwrap(await db.auth.admin.generateLink({type:'magiclink',email:EMAIL})),jar=new Map();
 const auth=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{cookies:{getAll:()=>[...jar].map(([name,value])=>({name,value})),setAll:values=>values.forEach(c=>jar.set(c.name,c.value))}});
 unwrap(await auth.auth.verifyOtp({token_hash:login.properties.hashed_token,type:'magiclink'}));
 const api=async(path,body)=>{const response=await fetch(new URL(path,origin),{method:body?'POST':'GET',headers:{Origin:origin.origin,'Content-Type':'application/json',Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')},...(body?{body:JSON.stringify(body)}:{})});const result=await response.json();assert(response.ok,result.error||result.message);return result;};
 const fixtures=[];
 async function eventFor(stripe,type,id){for(let n=0;n<25;n++){const events=await stripe.events.list({types:[type],limit:100});const event=events.data.find(e=>e.data.object.id===id);if(event)return event;await new Promise(resolve=>setTimeout(resolve,250));}throw Error('TEST event not found: '+type);}
 async function forward(f,event){assert(!event.livemode);const secret=process.env[`TEST_${f.prefix}_STRIPE_WEBHOOK_SECRET`]?.trim();assert(secret);const payload=JSON.stringify(event);const response=await fetch(new URL('/api/stripe/webhook',origin),{method:'POST',headers:{'Content-Type':'application/json','stripe-signature':f.stripe.webhooks.generateTestHeaderString({payload,secret})},body:payload});assert(response.ok,await response.text());}
 try {
  const availability=(await api('/api/admin/classes')).classes;
  const free=c=>c.capacity==null||c.capacity>c.activeBookings+c.reservedPlaces;
  const comp=availability.filter(c=>c.isCompetitionClass&&free(c));
  const tuesday=comp.find(c=>c.id==='98170630-1022-4fe5-a1df-575272edd494');
  const wednesday=comp.find(c=>c.id==='d3bafa67-eee8-4a42-9188-0f36710b96b0');
  const extra=comp.filter(c=>c.durationMinutes===180&&c.id!==tuesday?.id&&c.id!==wednesday?.id);
  assert(tuesday&&wednesday&&extra.length>=2,'Available fixture classes required');
  const metadata=unwrap(await db.from('Classes').select('id,ageMin,ageMax,className,isCompetitionClass'));
  const rec=availability.filter(c=>!c.isCompetitionClass&&free(c)&&metadata.some(m=>m.id===c.id&&Number(m.ageMin)<=6&&Number(m.ageMax)>=6)&&c.id!=='3725c430-9208-423e-bcaa-310c2cd01842').slice(0,3);
  assert(rec.length===3,'Three age-appropriate available recreational classes required');
  for(const programme of ['competition','recreational']){
   const prefix=programme==='competition'?'COMP':'REC',key=process.env[`TEST_${prefix}_STRIPE_SECRET_KEY`]?.trim();assert(key?.startsWith('sk_test_'));
   const f={programme,prefix,stripe:new Stripe(key,{apiVersion:'2026-01-28.clover'}),childId:null,sub:null};fixtures.push(f);
   f.childId=(await api('/api/account/children/create',{firstName:'Quality',lastName:programme==='competition'?'AdditionCompetition':'AdditionRecreational',dateOfBirth:'2020-01-01',photoConsent:false,waiverAccepted:true,pickedUp:'Yes'})).child.id;
   if(programme==='competition')unwrap(await db.from('Children').update({competitionEligible:true}).eq('id',f.childId).eq('accountId',ACCOUNT));
   let price;
   if(programme==='competition'){
    const prices=[];for await(const p of f.stripe.prices.list({active:true,type:'recurring',limit:100}))if(p.metadata.hoursPerWeek==='5'&&p.metadata.pricingYear==='26/27'&&p.unit_amount===12020)prices.push(p);
    assert(prices.length);price=prices[0];
   }else{
    const priceId=process.env.TEST_REC_STRIPE_STANDARD_PRICE_ID?.trim()||process.env.TEST_REC_STRIPE_PRICE_ID?.trim();assert(priceId);price=await f.stripe.prices.retrieve(priceId);
   }
   assert(!price.livemode);
   const customer=await f.stripe.customers.create({name:'QA addition lifecycle',metadata:{fixture:'eagle-addition-lifecycle-qa',accountId:ACCOUNT,childId:f.childId}});assert(!customer.livemode);
   const pm=await f.stripe.paymentMethods.attach('pm_card_visa',{customer:customer.id});
   const initialSelections=programme==='competition'?[{classId:wednesday.id,bookedDurationMinutes:120},{classId:extra[0].id,bookedDurationMinutes:180}]:null;
   const hold=unwrap(await db.rpc(programme==='competition'?'create_competition_class_booking_hold':'create_recreational_class_booking_hold',{
    p_account_id:ACCOUNT,p_child_id:f.childId,p_hold_minutes:31,...(initialSelections?{p_selections:initialSelections}:{p_class_ids:[rec[0].id]}),
   }))[0];assert(hold.booking_group_id);
   f.sub=await f.stripe.subscriptions.create({customer:customer.id,default_payment_method:pm.id,items:[{price:price.id,quantity:1}],metadata:{fixture:'eagle-addition-lifecycle-qa',accountId:ACCOUNT,childId:f.childId,bookingType:programme},payment_behavior:'error_if_incomplete',expand:['latest_invoice']});assert(!f.sub.livemode);assert.equal(f.sub.latest_invoice.status,'paid');
   unwrap(await db.from('ClassBookingGroups').update({stripeSubscriptionId:f.sub.id,stripeCustomerId:customer.id,holdExpiresAt:'infinity'}).eq('id',hold.booking_group_id).eq('childId',f.childId));
   unwrap(await db.rpc(programme==='competition'?'finalize_competition_addition':'finalize_recreational_addition',{p_group_id:hold.booking_group_id,p_subscription_id:f.sub.id,p_customer_id:customer.id}));
   for(let addition=0;addition<2;addition++){
    let body;
    if(programme==='competition'){
     const selections=[{classId:addition===0?tuesday.id:extra[1].id,bookedDurationMinutes:120}];
     const draft=await api('/api/booking-drafts/competition',{childId:f.childId,selections});
     const quote=await api('/api/checkout/competition/preview-add',{draftId:draft.draftId});
     body={draftId:draft.draftId,selections,previewToken:quote.previewToken,acceptedTerms:true};f.quote=quote;
    }else{
     const classIds=[rec[addition+1].id],quote=await api('/api/checkout/recreational/preview-add',{childId:f.childId,classIds});
     body={childId:f.childId,classIds,previewToken:quote.previewToken,acceptedTerms:true};f.quote=quote;
    }
    const submittedAt=Date.now();
    const response=await api(`/api/checkout/${programme}/update-add`,body);const receiptUrl=new URL(response.url,origin),additionGroupId=receiptUrl.searchParams.get('addition');assert(additionGroupId);
    const receipt=await api('/api/account/class-additions/receipt?group='+additionGroupId);
    assert.equal(receipt.state,'complete');assert.equal(receipt.joiningAmount,f.quote.proratedAmount);assert.equal(receipt.monthlyAmount,f.quote.newMonthlyAmount);assert.equal(receipt.classes.length,1);
    console.log(`${programme}: paid booking and receipt ready before webhook delivery (${Date.now()-submittedAt}ms).`);
    const updated=await f.stripe.subscriptions.retrieve(f.sub.id);assert(!updated.livemode);assert.equal(updated.billing_cycle_anchor,f.sub.billing_cycle_anchor);
    const invoice=await f.stripe.invoices.retrieve(updated.latest_invoice);assert(!invoice.livemode);assert.equal(invoice.status,'paid');assert.equal(invoice.amount_paid,f.quote.proratedAmount);
    const event=await eventFor(f.stripe,'invoice.paid',invoice.id);await forward(f,event);await forward(f,event);
    const bookings=unwrap(await db.from('Bookings').select('id,status').eq('childId',f.childId).eq('stripeSubscriptionId',f.sub.id).eq('status','active'));
    assert.equal(bookings.length,(programme==='competition'?3:2)+addition);
    const groups=unwrap(await db.from('ClassBookingGroups').select('id,status').eq('childId',f.childId).eq('stripeSubscriptionId',f.sub.id));assert.equal(groups.length,addition+2);assert(groups.every(g=>g.status==='paid'));
    const settled=await f.stripe.subscriptions.retrieve(f.sub.id);assert(!settled.metadata.pendingBookingGroupId);
    assert.equal(unwrap(await db.from('BillingOperationLocks').select('active').eq('subscription_id',f.sub.id).single()).active,false);
    console.log(`${programme} addition ${addition+1}: paid invoice matches quote, ${bookings.length} active bookings / ${groups.length} paid groups share the original subscription; replay safe.`);
   }
  }
 } finally {
  for(const f of fixtures){
   if(f.sub){const current=await f.stripe.subscriptions.retrieve(f.sub.id);assert(!current.livemode);if(current.status!=='canceled')await f.stripe.subscriptions.cancel(f.sub.id,{prorate:false,invoice_now:false});await forward(f,await eventFor(f.stripe,'customer.subscription.deleted',f.sub.id));unwrap(await db.from('BillingOperationLocks').update({active:false}).eq('account_id',ACCOUNT).eq('subscription_id',f.sub.id));}
   if(f.childId){
    const groups=unwrap(await db.from('ClassBookingGroups').select('id').eq('childId',f.childId).eq('accountId',ACCOUNT));
    if(groups.length){unwrap(await db.from('ClassBookingGroupItems').update({status:'cancelled'}).in('bookingGroupId',groups.map(g=>g.id)).eq('status','pending'));unwrap(await db.from('ClassBookingGroups').update({status:'failed'}).eq('childId',f.childId).eq('status','pending'));}
    const removed=await api('/api/account/children/delete',{childId:f.childId,confirmDelete:true});assert(removed.ok);
   }
  }
  await auth.auth.signOut({scope:'local'});
  const fixtureIds=fixtures.map(f=>f.childId).filter(Boolean);
  const after=unwrap(await db.from('Bookings').select('id,childId,status,stripeSubscriptionId').eq('accountId',ACCOUNT).order('id')).filter(b=>!fixtureIds.includes(b.childId)).map(b=>({id:b.id,status:b.status,stripeSubscriptionId:b.stripeSubscriptionId}));
  assert.deepEqual(after,original);
  console.log('Temporary addition subscriptions cancelled, fixture children archived, all original account booking rows unchanged.');
 }
})().catch(e=>{console.error(e.message);process.exitCode=1});
