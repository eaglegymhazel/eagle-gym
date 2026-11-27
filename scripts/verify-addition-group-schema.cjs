// Isolated PostgreSQL regression for real initial-checkout plus addition groups.
// Uses temporary PGlite only, never Supabase/Stripe credentials.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {PGlite}=require(path.join(os.tmpdir(),'EagleGym-archive-qa/node_modules/@electric-sql/pglite'));
(async()=>{const db=new PGlite();try{
 await db.exec(`CREATE TABLE public."ClassBookingGroups"(id int PRIMARY KEY,"stripeSubscriptionId" text,"stripeCheckoutSessionId" text);
 CREATE UNIQUE INDEX uniq_class_booking_groups_stripesubscriptionid ON public."ClassBookingGroups"("stripeSubscriptionId") WHERE "stripeSubscriptionId" IS NOT NULL;
 CREATE UNIQUE INDEX "uniq_class_booking_groups_stripeSubscriptionId" ON public."ClassBookingGroups"("stripeSubscriptionId") WHERE "stripeSubscriptionId" IS NOT NULL;
 CREATE UNIQUE INDEX "uniq_class_booking_groups_stripeCheckoutSessionId" ON public."ClassBookingGroups"("stripeCheckoutSessionId") WHERE "stripeCheckoutSessionId" IS NOT NULL;
 INSERT INTO public."ClassBookingGroups" VALUES(1,'sub_comp','cs_comp'),(2,'sub_rec','cs_rec'),(3,NULL,NULL);`);
 await assert.rejects(db.exec(`UPDATE public."ClassBookingGroups" SET "stripeSubscriptionId"='sub_comp' WHERE id=3`),/duplicate key/);
 const migration=fs.readFileSync(path.join(__dirname,'../sql/class_booking_groups_subscription_additions.sql'),'utf8');await db.exec(migration);
 // Original group remains; first and subsequent additions attach to the same sub.
 await db.exec(`UPDATE public."ClassBookingGroups" SET "stripeSubscriptionId"='sub_comp' WHERE id=3;
 INSERT INTO public."ClassBookingGroups" VALUES(4,'sub_comp',NULL),(5,'sub_rec',NULL),(6,'sub_rec',NULL);`);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM public."ClassBookingGroups"')).rows[0].n,6);
 await assert.rejects(db.exec(`INSERT INTO public."ClassBookingGroups" VALUES(7,'sub_comp','cs_other')`),/duplicate key/);
 await assert.rejects(db.exec(`INSERT INTO public."ClassBookingGroups" VALUES(7,'sub_other','cs_comp')`),/duplicate key/);
 await db.exec(migration);assert.equal((await db.query('SELECT count(*)::int AS n FROM public."ClassBookingGroups"')).rows[0].n,6);
 console.log('Reproduced historical duplicate-key failure; first/repeated competition and recreational additions now pass while initial-subscription/Checkout-session uniqueness and existing rows remain intact.');
}finally{await db.close()}})().catch(e=>{console.error(e);process.exitCode=1});
