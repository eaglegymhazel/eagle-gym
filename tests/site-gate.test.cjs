/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm');
const env={SITE_GATE_ENABLED:'true',SITE_GATE_PASSWORD:'local-test-password',SITE_GATE_SECRET:'local-test-secret'};
const code=ts.transpileModule(fs.readFileSync('lib/siteGate.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};
vm.runInNewContext('(function(exports){'+code+'})',{process:{env},crypto:require('node:crypto').webcrypto,TextEncoder,Date})(mod.exports);
const gate=mod.exports;
test('private access has no timed expiry and rejects forged and revoked tokens',async()=>{
 assert.equal(await gate.isValidSiteGatePassword('wrong'),false);
 assert.equal(await gate.isValidSiteGatePassword(env.SITE_GATE_PASSWORD),true);
 const token=await gate.createSiteGateToken();
 assert.equal(await gate.isValidSiteGateToken(token),true);
 assert.equal(await gate.isValidSiteGateToken(token+'x'),false);
 assert.equal(token.includes('.'),false);
 env.SITE_GATE_PASSWORD='changed';
 assert.equal(await gate.isValidSiteGateToken(token),false);
 delete env.SITE_GATE_SECRET;
 assert.equal(await gate.isValidSiteGateToken(token),false);
});
const responses={next:()=>({kind:'next',headers:new Headers()}),json:(body,options)=>({body,...options})};
function Response(body,options){Object.assign(this,{body,...options})}
Object.assign(Response,responses);
const proxyModule={exports:{}};
const proxyCode=ts.transpileModule(fs.readFileSync('proxy.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
vm.runInNewContext('(function(require,exports){'+proxyCode+'})',{Headers,crypto:require('node:crypto').webcrypto,process:{env:{}}})((name)=>{
 if(name==='next/server')return {NextResponse:Response};
 if(name==='@/lib/siteGate')return {SITE_GATE_COOKIE:'access',isSiteGateEnabled:()=>true,isValidSiteGateToken:async t=>t==='valid'};
 if(name==='@supabase/ssr')return {};
 return {};
},proxyModule.exports);
function request(path,token,method='GET'){return {nextUrl:new URL('https://example.test'+path),headers:new Headers(),cookies:{get:()=>token?{value:token}:undefined},method}}
test('maintenance blocks public pages and API writes, including dotted API paths',async()=>{
 for(const path of ['/','/account','/book','/auth/callback','/api/admin/classes.json'])assert.equal((await proxyModule.exports.proxy(request(path))).status,503);
 const api=await proxyModule.exports.proxy(request('/api/checkout/competition',undefined,'POST'));
 assert.equal(api.status,503);assert.equal(api.headers['Cache-Control'],'private, no-store');
});
test('private access and essential server endpoints pass through maintenance',async()=>{
 for(const path of ['/site-access','/api/site-gate/unlock','/api/stripe/webhook','/api/cron/cancellations','/api/cron/account-emails','/api/sanity/revalidate','/brand/new_logo1.png'])assert.equal((await proxyModule.exports.proxy(request(path))).kind,'next');
 assert.equal((await proxyModule.exports.proxy(request('/account','valid'))).kind,'next');
});
