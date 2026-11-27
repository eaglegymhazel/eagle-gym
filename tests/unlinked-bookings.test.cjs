/* eslint-disable @typescript-eslint/no-require-imports -- Route verification with isolated services. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function fixture(options={}) {
 let reads=0;const unlinked=[{id:'001',childId:'child',bookingType:'competition',bookedDurationMinutes:120,created_at:'2026-11-01',Children:{firstName:'Test',lastName:'Student'},Accounts:{accFirstName:'Test',accLastName:'Parent',email:'parent@example.com'},Classes:{className:'Monday competition',weekday:'Monday',startTime:'18:00',endTime:'21:00',durationMinutes:180}}];
 const db={from(){reads++;let related=false,cursor;const q={select(){return q},in(){return q},is(){return q},not(){related=true;return q},order(){return q},limit(){return q},gt(_key,value){cursor=value;return q},then(resolve){return Promise.resolve({data:cursor||options.empty?[]:related?[{id:'002',childId:'child',bookingType:'competition',Classes:{className:'Wednesday competition'}}]:unlinked,error:options.error?{message:'database unavailable'}:null}).then(resolve)}};return q}};
 const mocks={'@/lib/admin':{supabaseAdmin:db},'@/lib/server/webAccountRole':{getCurrentUserWebAccountRole:async()=>options.signedOut?{status:'unauthorized'}:{status:'authenticated',role:options.role??'admin'},isAdminRole:role=>role==='admin'},'@/lib/enrolledBookingStatus':{ENROLLED_BOOKING_STATUSES:['active','confirmed','current']},'@/lib/classDisplay':{bookedClassEndTime:()=> '20:00'}};
 const code=ts.transpileModule(fs.readFileSync('app/api/admin/unlinked-bookings/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod={exports:{}};vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{console:{error(){}}})(name=>mocks[name]??require(name),mod,mod.exports);
 return {run:mod.exports.GET,reads:()=>reads};
}
test('unlinked list denies signed-out, parent and coach callers before reading data',async()=>{
 for(const options of [{signedOut:true},{role:'parent'},{role:'coach'}]){const f=fixture(options);assert.equal((await f.run()).status,options.signedOut?401:403);assert.equal(f.reads(),0);}
});
test('unlinked list includes student, family, booked duration and related linked classes without Stripe calls',async()=>{
 const f=fixture(),response=await f.run();assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const {rows}=await response.json();assert.equal(rows.length,1);assert.equal(rows[0].student,'Test Student');assert.equal(rows[0].parent,'Test Parent');assert.equal(rows[0].endTime,'20:00');assert.equal(rows[0].existingClasses[0].name,'Wednesday competition');
});
test('empty unlinked list skips related-class lookup',async()=>{const f=fixture({empty:true});assert.deepEqual((await(await f.run()).json()).rows,[]);assert.equal(f.reads(),1);});
test('database failure is an error, not a misleading empty list',async()=>{assert.equal((await fixture({error:true}).run()).status,500);});
