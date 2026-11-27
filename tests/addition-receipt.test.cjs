/* eslint-disable @typescript-eslint/no-require-imports -- Account receipt API with isolated services. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const ID='11111111-1111-4111-8111-111111111111';
function fixture(options={}){
 let reads=0;
 const group={id:ID,accountId:options.foreign?'other':'parent',status:options.status??'paid',bookingType:'competition',additionJoiningAmount:options.initial?null:options.amount??1000,additionMonthlyAmount:14369,additionCurrency:'gbp',additionRenewalAt:'2026-12-23T12:00:00Z',Children:{firstName:'Test',lastName:'Student'}};
 const db={from(){reads++;let owner;const q={select(){return q},eq(key,value){if(key==='accountId')owner=value;return q},maybeSingle:async()=>({data:owner===group.accountId?group:null,error:null}),then(resolve){return Promise.resolve({data:[{bookedDurationMinutes:120,Classes:{className:'Raw name',weekday:'Tuesday',startTime:'18:00',endTime:'21:00'}}],error:null}).then(resolve)}};return q}};
 const mocks={'@/lib/admin':{supabaseAdmin:db},'@/lib/server/bootstrapAccount':{getBootstrapAccount:async()=>options.signedOut?{status:'unauthorized'}:{status:'existing',account:{id:'parent'}}},'@/lib/classDisplay':{customerClassLabel:row=>`${row.weekday}: ${row.bookedDurationMinutes} minutes`}};
 const code=ts.transpileModule(fs.readFileSync('app/api/account/class-additions/receipt/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,mod={exports:{}};
 vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{URL,console})(name=>mocks[name]??require(name),mod,mod.exports);
 return {run:(id=ID)=>mod.exports.GET(new Request('http://localhost/api/account/class-additions/receipt?group='+id)),reads:()=>reads};
}
test('receipt only exposes the signed-in account booking; no Stripe or mutation calls',async()=>{
 const f=fixture(),response=await f.run(),data=await response.json();assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(data.state,'complete');assert.equal(data.joiningAmount,1000);assert.equal(data.monthlyAmount,14369);assert.equal(data.childName,'Test Student');assert.match(data.classes[0],/120/);
 const other=fixture({foreign:true});assert.equal((await other.run()).status,404);assert.equal(other.reads(),1);
});
test('pending/failed groups never claim payment or completed booking',async()=>{
 for(const [status,state] of [['pending','processing'],['failed','failed'],['expired','failed']]){const data=await(await fixture({status}).run()).json();assert.equal(data.state,state);assert.equal(data.joiningAmount,null);assert.equal(data.monthlyAmount,null);}
});
test('paid zero joining charge is a valid confirmation, not an absent amount',async()=>{const data=await(await fixture({amount:0}).run()).json();assert.equal(data.state,'complete');assert.equal(data.joiningAmount,0);});
test('receipt rejects unauthenticated/invalid requests and unrelated initial checkouts',async()=>{
 const signedOut=fixture({signedOut:true});assert.equal((await signedOut.run()).status,401);assert.equal(signedOut.reads(),0);
 const invalid=fixture();assert.equal((await invalid.run('invalid')).status,400);assert.equal(invalid.reads(),0);
 assert.equal((await fixture({initial:true}).run()).status,404);
});
