/* eslint-disable @typescript-eslint/no-require-imports -- Execute real register pages with isolated database reads. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function fixture(camp,locked,{missing=false,fail=false,competition=false}={}){
 const reads=[];let currentCampReads=0;
 const child=id=>({id,childId:id,firstName:id,lastName:'Student',accountId:'parent',dateOfBirth:'2018-01-01',pickedUp:'no',photoConsent:true});
 const tables={Classes:[{id:'class',className:'Tuesday',weekday:'Tuesday',startTime:'17:00',endTime:'18:00',durationMinutes:60,isCompetitionClass:competition}],SummerCampSessions:[{id:'camp',slug:'camp',title:'Camp',campDate:'2026-12-01',startTime:'09:00',endTime:'15:00'}],
  Bookings:[{childId:'new',bookedDurationMinutes:60,status:'active',classId:'class'}],Children:[child('old'),child('new')],
  ClassRegisters:missing?[]:[{id:'saved',classId:'class',sessionDate:'2026-12-01'}],SummerCampRegisters:missing?[]:[{id:'saved',slug:'camp',campDate:'2026-12-01'}],
  ClassRegisterEntries:[{registerId:'saved',childId:'old',isPresent:true,requiresPickup:true,isCollected:true}],SummerCampRegisterEntries:[{registerId:'saved',childId:'old',isPresent:true,requiresPickup:true,isCollected:true}]};
 const db={from(table){reads.push(table);let data=tables[table]??[],single=false;const q={select(){return q},eq(k,v){data=data.filter(r=>r[k]===v);return q},in(k,v){data=data.filter(r=>v.includes(r[k]));return q},maybeSingle(){single=true;return q},then(resolve,reject){return Promise.resolve({data:single?data[0]??null:data,error:fail&&table.endsWith('RegisterEntries')?{message:'Attendance unavailable'}:null}).then(resolve,reject)}};return q;}};
 const medicalModule={exports:{}};
 const medicalCode=ts.transpileModule(fs.readFileSync('lib/medicalAlert.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext('(function(exports){'+medicalCode+'})')(medicalModule.exports);
 const mocks={'@/lib/medicalAlert':medicalModule.exports,'@/lib/admin':{supabaseAdmin:db},'@/lib/enrolledBookingStatus':{ENROLLED_BOOKING_STATUSES:['active','confirmed','current']},'@/lib/server/medical':{getMedicalInfoForChildren:async()=>({})},'@/lib/server/adminMissedPayments':{getDelinquentAccountFlags:async()=>new Map()},'@/lib/server/registerLock':{isRegisterLocked:()=>locked,isBeforeSaveWindow:()=>false,shouldBypassSaveWindow:()=>false},'@/lib/server/summerCampBookings':{getSummerCampRegisterStudents:async()=>{currentCampReads++;return [child('new')]}},'next/navigation':{notFound(){throw Error('Not found')}}};
 const file=camp?'app/(admin)/admin/summer-camp-register/[campDate]/page.tsx':'app/(admin)/admin/register/[classId]/page.tsx';
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;const mod={exports:{}};
 vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{Date,Intl,Map,Set})(name=>name.includes('RegisterSheetClient')?{__esModule:true,default:'register-sheet'}:name in mocks?mocks[name]:require(name),mod,mod.exports);
 return {async run(){const tree=await mod.exports.default({params:Promise.resolve(camp?{campDate:'2026-12-01'}:{classId:'class'}),searchParams:Promise.resolve(camp?{slug:'camp'}:{date:'2026-12-01'})});return tree.props},reads,get currentCampReads(){return currentCampReads}};
}
for(const camp of [false,true]){
 const label=camp?'camp':'regular class';
 test(label+': locked history keeps departed students and saved attendance/pickup; excludes new joiners',async()=>{
  const f=fixture(camp,true);const p=await f.run();assert.equal(p.students.length,1);assert.equal(p.students[0].id,'old');assert.equal(p.students[0].requiresPickup,true);assert.equal(p.initialStatuses.old,'present');assert.equal(p.initialCollected.old,true);assert.equal(p.isLocked,true);assert(!f.reads.includes('Bookings'));assert.equal(f.currentCampReads,0);
 });
 test(label+': saved but still-editable register keeps the current booking workflow',async()=>{
  const p=await fixture(camp,false).run();assert.equal(p.students.length,1);assert.equal(p.students[0].id,'new');assert.equal(p.students[0].requiresPickup,false);assert.equal(p.isLocked,false);assert.equal(p.allowPartialSave,true);
 });
 test(label+': upcoming unsaved register uses current bookings',async()=>{const p=await fixture(camp,false,{missing:true}).run();assert.equal(p.students[0].id,'new');assert.equal(Object.keys(p.initialStatuses).length,0)});
 test(label+': missing historical register does not invent a roster from current bookings',async()=>{const p=await fixture(camp,true,{missing:true}).run();assert.equal(p.students.length,0)});
 test(label+': failed historical attendance query does not fall back to current bookings',async()=>{await assert.rejects(fixture(camp,true,{fail:true}).run(),/Attendance unavailable/)});
}
test('competition history also uses saved entries after locking',async()=>{const p=await fixture(false,true,{competition:true}).run();assert.equal(p.students[0].id,'old');assert.equal(p.showCompetitionBookedDuration,true);assert.equal(p.students[0].bookedDurationMinutes,null)});
