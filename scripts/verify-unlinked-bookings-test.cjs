// Authenticated read-only local API check. Never submits a confirmed link.
require('@next/env').loadEnvConfig(process.cwd());
const assert = require('node:assert/strict'), { createClient } = require('@supabase/supabase-js'), { createServerClient } = require('@supabase/ssr');
(async () => {
 const origin = new URL(process.env.APP_URL || 'http://localhost:3000');
 assert(['localhost','127.0.0.1'].includes(origin.hostname));
 const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const unwrap = result => { if(result.error) throw Error(result.error.message); return result.data; };
 const snapshot = async () => unwrap(await db.from('Bookings').select('id,status,stripeCustomerId,stripeSubscriptionId').in('status',['active','confirmed','current']).is('stripeSubscriptionId',null).order('id'));
 const before = await snapshot();
 const audits = async () => { const result=await db.from('BookingSubscriptionLinkAudit').select('id',{head:true,count:'exact'});if(result.error)throw Error(result.error.message);return result.count; };
 const beforeAudits = await audits();
 const link = unwrap(await db.auth.admin.generateLink({type:'magiclink',email:'violetspawn@gmail.com'})), jar = new Map();
 const auth = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{cookies:{getAll:()=>[...jar].map(([name,value])=>({name,value})),setAll:values=>values.forEach(c=>jar.set(c.name,c.value))}});
 unwrap(await auth.auth.verifyOtp({token_hash:link.properties.hashed_token,type:'magiclink'}));
 try {
  const request = async (pathname,body) => {
   assert(!body?.confirm,'Confirmed linking is forbidden in this verification');
   const response = await fetch(new URL(pathname,origin),{method:body?'POST':'GET',headers:{Origin:origin.origin,'Content-Type':'application/json',Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')},...(body?{body:JSON.stringify(body)}:{})});
   const result = await response.json();assert(response.ok,result.error);return result;
  };
  const list = await request('/api/admin/unlinked-bookings');
  assert.equal(list.rows.length,before.length);
  let previews = 0, noCandidates = 0;
  for(const row of list.rows){
   const options = await request('/api/admin/link-stripe-subscription',{bookingId:row.id,action:'list',includeLinked:true});
   const candidate = options.subscriptions.find(option=>option.studentMatch!=='conflict');
   if(!candidate){noCandidates++;continue;}
   const result=await request('/api/admin/link-stripe-subscription',{bookingId:row.id,subscriptionId:candidate.id,confirm:false});
   assert.equal(result.preview.subscriptionId,candidate.id);assert(Array.isArray(result.preview.warnings));previews++;
  }
  assert.deepEqual(await snapshot(),before);assert.equal(await audits(),beforeAudits);
  console.log(JSON.stringify({unlinkedBookings:list.rows.length,subscriptionPreviews:previews,noCandidates,bookingLinksUnchanged:true,auditRowsUnchanged:true}));
 } finally { await auth.auth.signOut({scope:'local'}); }
})().catch(error=>{console.error(error.message);process.exitCode=1});
