/* eslint-disable @typescript-eslint/no-require-imports -- Isolated release configuration checks; no hosted jobs or emails run. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
test('register saves reject direct public/customer calls while preserving server execution',async t=>{
 let PGlite;try{({PGlite}=require(path.join(os.tmpdir(),'EagleGym-archive-qa/node_modules/@electric-sql/pglite')))}catch{return t.skip('Isolated PostgreSQL dependency unavailable')}
 const db=new PGlite();try{
  await db.exec(`create role anon;create role authenticated;create role service_role;
   create function save_class_register_atomic(uuid,date,uuid,integer,integer,jsonb) returns integer language sql security definer as $$select 1$$;
   create function save_summer_camp_register_atomic(text,date,uuid,integer,integer,jsonb) returns integer language sql security definer as $$select 1$$;`);
  const sql=fs.readFileSync('sql/register_save_server_permissions.sql','utf8');await db.exec(sql);await db.exec(sql);
  for(const name of ['save_class_register_atomic','save_summer_camp_register_atomic']){
   for(const role of ['anon','authenticated','service_role']){
    await db.exec('set role '+role);
    const call='select public.'+name+'(null,null,null,0,0,\'[]\'::jsonb) as saved';
    if(role==='service_role')assert.equal((await db.query(call)).rows[0].saved,1);
    else await assert.rejects(db.query(call),/permission denied/);
    await db.exec('reset role');
   }
  }
 }finally{await db.close()}
});
test('booking reservations reject direct public/customer RPC access and preserve server execution',async t=>{
 let PGlite;try{({PGlite}=require(path.join(os.tmpdir(),'EagleGym-archive-qa/node_modules/@electric-sql/pglite')))}catch{return t.skip('Isolated PostgreSQL dependency unavailable')}
 const db=new PGlite();try{
  await db.exec(`create role anon;create role authenticated;create role service_role;
   create function create_recreational_class_booking_hold(uuid,uuid,uuid[],integer) returns void language sql as $$select$$;
   create function create_competition_class_booking_hold(uuid,uuid,jsonb,integer) returns void language sql as $$select$$;`);
  const sql=fs.readFileSync('sql/booking_hold_server_permissions.sql','utf8');await db.exec(sql);await db.exec(sql);
  for(const signature of ['create_recreational_class_booking_hold(uuid,uuid,uuid[],integer)','create_competition_class_booking_hold(uuid,uuid,jsonb,integer)']){
   for(const role of ['anon','authenticated','service_role'])assert.equal((await db.query("select has_function_privilege($1,$2,'EXECUTE') as allowed",[role,signature])).rows[0].allowed,role==='service_role');
  }
 }finally{await db.close()}
});
test('Vercel backup branch stays protected and only the approved daily recovery is scheduled',()=>{
 const config=JSON.parse(fs.readFileSync('vercel.json','utf8'));assert.equal(config.git.deploymentEnabled['customer-account-testing'],false);assert.equal(config.crons.length,1);assert.equal(config.crons[0].path,'/api/cron/cancellations');assert.equal(config.crons[0].schedule,'0 3 * * *');
});
test('Supabase email scheduler is staged inactive, protects its secret and records HTTP request IDs',async t=>{
 let PGlite;try{({PGlite}=require(path.join(os.tmpdir(),'EagleGym-archive-qa/node_modules/@electric-sql/pglite')))}catch{return t.skip('Isolated PostgreSQL dependency unavailable')}
 const db=new PGlite();try{
  await db.exec(`
   create role anon;create role authenticated;create role service_role;
   create schema cron;create schema vault;create schema net;
   create table cron.job(jobid bigserial primary key,jobname text unique,schedule text,command text,active boolean default true);
   create function cron.schedule(n text,s text,c text) returns bigint language plpgsql as $$declare result bigint;begin insert into cron.job(jobname,schedule,command) values(n,s,c) on conflict(jobname) do update set schedule=s,command=c returning jobid into result;return result;end$$;
   create function cron.alter_job(job_id bigint,active boolean) returns void language sql as $$update cron.job set active=$2 where jobid=$1$$;
   create table vault.secrets(id uuid primary key default gen_random_uuid(),name text unique,secret text);
   create view vault.decrypted_secrets as select id,name,secret as decrypted_secret from vault.secrets;
   create function vault.create_secret(s text,n text,d text) returns uuid language sql as $$insert into vault.secrets(name,secret) values(n,s) returning id$$;
   create function vault.update_secret(i uuid,s text) returns void language sql as $$update vault.secrets set secret=s where id=i$$;
   create table net.requests(id bigserial primary key,url text,headers jsonb,timeout_milliseconds integer);
   create function net.http_get(url text,params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds integer default 2000) returns bigint language sql as $$insert into net.requests(url,headers,timeout_milliseconds) values($1,$3,$4) returning id$$;
   select cron.schedule('existing_maintenance','0 2 * * *','unrelated');
  `);
  const sql=fs.readFileSync('sql/stage_account_email_recovery.sql','utf8').replace(/^create extension[^;]+;/m,'');
  await db.exec(sql);await db.exec(sql);
  let jobs=(await db.query('select * from cron.job order by jobid')).rows;const staged=jobs.find(j=>j.jobname==='retry_account_change_emails_every_five_minutes');
  assert.equal(jobs.length,2);assert.equal(staged.active,false);assert.equal(staged.schedule,'*/5 * * * *');assert.equal(jobs.find(j=>j.jobname==='existing_maintenance').active,true);assert.equal((await db.query('select count(*)::int as n from net.requests')).rows[0].n,0);
  await assert.rejects(db.query('select maintenance.request_account_email_recovery()'),/secret is not configured/);
  await assert.rejects(db.query("select configure_account_email_recovery_secret('short')"),/strong recovery secret/);
  const secret='only-an-isolated-mock-secret-for-qa';await db.query('select configure_account_email_recovery_secret($1)',[secret]);
  await db.query('select maintenance.request_account_email_recovery()');const request=(await db.query('select * from net.requests')).rows[0];assert.equal(request.url,'https://www.eaglegymnastics.co.uk/api/cron/account-emails');assert.equal(request.headers.Authorization,'Bearer '+secret);assert.equal(request.timeout_milliseconds,270000);assert.equal((await db.query('select request_id from maintenance.account_email_recovery_requests')).rows[0].request_id,request.id);
  assert(!staged.command.includes(secret));assert.equal((await db.query("select has_function_privilege('anon','configure_account_email_recovery_secret(text)','EXECUTE') as allowed")).rows[0].allowed,false);assert.equal((await db.query("select has_function_privilege('authenticated','maintenance.request_account_email_recovery()','EXECUTE') as allowed")).rows[0].allowed,false);
  await db.query('select cron.alter_job($1,true)',[staged.jobid]);await assert.rejects(db.query('select configure_account_email_recovery_secret($1)',[secret]),/Pause email recovery/);await assert.rejects(db.exec(sql),/already active/);await db.exec('rollback');
 }finally{await db.close()}
});
