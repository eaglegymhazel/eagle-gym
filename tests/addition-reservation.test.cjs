/* eslint-disable @typescript-eslint/no-require-imports -- Route regressions with isolated services. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function fixture(programme,failReservation=true,unknownPayment=false,quoteChanged=false,completionDelayed=false){
 const calls={stripe:0,released:0,cancelled:0,linked:0,validations:0,completed:0};
 const selections=[{classId:'new_class',bookedDurationMinutes:120}];
 const result={subscription:{id:'sub_original',items:{data:[{id:'si_original',price:{id:'price_original'}}]}},customerId:'cus_original',fingerprint:'same',draft:{childId:'child',selections},childId:'child',classIds:['new_class'],allClassIds:['old_class','new_class'],quantity:2,newPriceId:'price_new',invoiceItems:[],preview:{proratedAmount:1000,newMonthlyAmount:14000,currency:'gbp',currentPeriodEnd:1900000000},stripe:{subscriptions:{update:async()=>{calls.stripe++;if(unknownPayment&&calls.stripe===2)throw Error('Network response lost');return {latest_invoice:{status:'paid'}};}}}};
 if(quoteChanged)result.fingerprint='changed-price-or-first-class-date';
 const db={rpc:async()=>({data:[{booking_group_id:'group'}],error:null}),from(table){let values;const q={update(value){values=value;return q},eq(){return q},then(resolve){const linking=table==='ClassBookingGroups'&&values.stripeSubscriptionId;if(linking)calls.linked++;if(values.status==='cancelled'||values.status==='failed')calls.cancelled++;return Promise.resolve({data:null,error:linking&&failReservation?{code:'23505',message:'duplicate subscription index'}:null}).then(resolve)}};return q}};
 const management={readBillingPreview:()=>({accountId:'parent',subscriptionId:'sub_original',draftId:'draft',childId:'child',classIds:['new_class'],prorationDate:123,fingerprint:'same'}),claimBillingOperation:async()=> 'token',releaseBillingOperation:async()=>{calls.released++}};
 const validate=async()=>{calls.validations++;return result};
 const complete=async()=>{calls.completed++;if(completionDelayed)throw Error('Database temporarily unavailable')};
 const mocks={'@/lib/server/accountChangeEmails':{prepareAccountChangeEmail:async()=>{}},'stripe':{default:{errors:{StripeCardError:class extends Error{}}}},'@/lib/admin':{supabaseAdmin:db},'@/lib/server/bootstrapAccount':{getBootstrapAccount:async()=>({status:'existing',account:{id:'parent'}})},'@/lib/server/competitionAddition':{competitionAddition:validate},'@/lib/server/recreationalAddition':{recreationalAddition:validate},'@/lib/server/subscriptionManagement':management,'@/lib/server/classAdditionCompletion':{finalizeCompetitionSubscriptionAddition:complete,finalizeRecreationalSubscriptionAddition:complete}};
 const code=ts.transpileModule(fs.readFileSync('app/api/checkout/'+programme+'/update-add/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod={exports:{}};vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{Error,console:{error(){}},URL})(name=>mocks[name]??require(name),mod,mod.exports);
 return {calls,run:(overrides={})=>mod.exports.POST(new Request('http://localhost/api/checkout/'+programme+'/update-add',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost'},body:JSON.stringify({draftId:'draft',previewToken:'signed',selections,childId:'child',classIds:['new_class'],acceptedTerms:true,...overrides})}))};
}
for(const programme of ['competition','recreational']){
 for(const acceptedTerms of [undefined,false,'true',1])test(programme+' addition rejects unaccepted terms ('+String(acceptedTerms)+') before reservation or billing work',async()=>{
  const f=fixture(programme,false),response=await f.run({acceptedTerms}),data=await response.json();assert.equal(response.status,400);assert.match(data.error,/read and accept/);assert.equal(f.calls.stripe,0);assert.equal(f.calls.validations,0);assert.equal(f.calls.linked,0);assert.equal(f.calls.completed,0);assert.equal(f.calls.released,0);
 });
 test(programme+' reservation failure releases unpaid hold/lock, never reaches Stripe and permits quote-preserving retry',async()=>{
  const f=fixture(programme),response=await f.run(),data=await response.json();assert.equal(response.status,409);assert.equal(data.paymentState,'not-started');assert.match(data.error,/No payment was taken/);assert.equal(f.calls.stripe,0);assert.equal(f.calls.released,1);assert.equal(f.calls.cancelled,2);
 });
 test(programme+' successful reservation attaches a new group to the original subscription',async()=>{
  const f=fixture(programme,false),response=await f.run();assert.equal(response.status,200);assert.equal(f.calls.linked,1);assert.equal(f.calls.stripe,2);assert.equal(f.calls.cancelled,0);assert.equal(f.calls.released,0);assert.equal(f.calls.validations,1);assert.equal(f.calls.completed,1);assert.match((await response.json()).url,/addition=group/);
 });
 test(programme+' unknown payment outcome invalidates retry and retains capacity/lock for reconciliation',async()=>{
  const f=fixture(programme,false,true),response=await f.run(),data=await response.json();assert.equal(response.status,409);assert.equal(data.paymentState,'processing');assert.equal(f.calls.released,0);assert.equal(f.calls.cancelled,0);
 });
 test(programme+' changed price or first-class details require a refreshed review before any payment',async()=>{
  const f=fixture(programme,false,false,true),response=await f.run(),data=await response.json();assert.equal(response.status,409);assert.equal(data.refreshPreview,true);assert.equal(data.paymentState,'not-started');assert.equal(f.calls.stripe,0);assert.equal(f.calls.released,1);assert.equal(f.calls.linked,0);
 });
 test(programme+' paid but delayed database completion returns a receipt path, preserving webhook recovery instead of another charge attempt',async()=>{
  const f=fixture(programme,false,false,false,true),response=await f.run(),data=await response.json();assert.equal(response.status,200);assert.match(data.url,/addition=group/);assert.equal(f.calls.stripe,2);assert.equal(f.calls.cancelled,0);assert.equal(f.calls.released,0);
 });
}
