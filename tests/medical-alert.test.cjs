/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const mod={exports:{}};
const code=ts.transpileModule(fs.readFileSync('lib/medicalAlert.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
vm.runInNewContext('(function(exports){'+code+'})')(mod.exports);
const {hasMeaningfulMedicalValue:flag}=mod.exports;
test('explicit no-medical-information responses do not raise an alert',()=>{for(const value of [null,undefined,'','  ','None',' NONE ','none.','No','N/A','n/a','nil','not provided'])assert.equal(flag(value),false,String(value))});
test('genuine notes remain flagged including notes beginning with no or none',()=>{for(const value of ['Asthma','Peanut allergy','No penicillin','None currently; carries an inhaler','None except hay fever','Needs help with medication'])assert.equal(flag(value),true,value)});
test('both register types use the shared health-only alert check, excluding GP details',()=>{for(const path of ['app/(admin)/admin/register/[classId]/page.tsx','app/(admin)/admin/summer-camp-register/[campDate]/page.tsx']){const source=fs.readFileSync(path,'utf8');assert.match(source,/@\/lib\/medicalAlert/);const expression=source.match(/const hasMedicalAlert =([\s\S]*?);/)[1];assert.doesNotMatch(expression,/surgery|doctor/);for(const field of ['medicalConditions','medications','disabilities','behaviouralConditions','allergies','dietaryNeeds'])assert.ok(expression.includes('medical?.'+field))}});
