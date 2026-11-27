require("@next/env").loadEnvConfig(process.cwd());
const fs=require("fs"),vm=require("vm"),ts=require("typescript"),assert=require("node:assert/strict"),Stripe=require("stripe");
const key=process.env.TEST_REC_STRIPE_SECRET_KEY?.trim();assert(key?.startsWith("sk_test_"));
const stripe=new Stripe(key,{apiVersion:"2026-01-28.clover"});
const scope={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/server/classAdditionInvoice.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:scope,exports:scope.exports,require:name=>name==="server-only"?{}:require(name)});
(async()=>{
 let price;for await(const p of stripe.prices.list({active:true,type:"recurring",limit:100})){assert(!p.livemode);if(p.currency==="gbp"&&p.unit_amount===2000&&p.recurring.interval==="month"&&p.recurring.interval_count===1){price=p;break;}}assert(price,"Existing TEST GBP20 monthly price required");
 const customer=await stripe.customers.create({name:"Recreational four-class verification",metadata:{fixture:"four-class-addition-verification"}});assert(!customer.livemode);
 const pm=await stripe.paymentMethods.attach("pm_card_visa",{customer:customer.id});
 const sub=await stripe.subscriptions.create({customer:customer.id,default_payment_method:pm.id,items:[{price:price.id,quantity:1}],metadata:{fixture:"four-class-addition-verification"}});assert(!sub.livemode);
 try{
  const at=Math.floor(Date.now()/1000);
  const quote=await scope.exports.previewClassAdditionInvoice(stripe,sub,[{id:sub.items.data[0].id,quantity:2}],at,1500);
  assert.equal(quote.amount,1500);
  const updated=await stripe.subscriptions.update(sub.id,{items:[{id:sub.items.data[0].id,quantity:2}],add_invoice_items:quote.invoiceItems,billing_cycle_anchor:"unchanged",proration_behavior:"always_invoice",proration_date:at,payment_behavior:"error_if_incomplete"});
  const invoice=await stripe.invoices.retrieve(updated.latest_invoice);assert(!invoice.livemode);assert.equal(invoice.amount_paid,1500);assert.equal(invoice.status,"paid");assert.equal(invoice.billing_reason,"subscription_update");assert.equal(updated.items.data[0].quantity,2);assert.equal(updated.billing_cycle_anchor,sub.billing_cycle_anchor);
  const next=await stripe.invoices.createPreview({subscription:updated.id});assert.equal(next.amount_due,4000);
  console.log(JSON.stringify({testOnly:true,joiningPaid:15,newMonthly:40,billingDateUnchanged:true,quantityIncreasePassed:true}));
 }finally{await stripe.subscriptions.cancel(sub.id,{prorate:false,invoice_now:false});}
})().catch(e=>{console.error(e.message);process.exitCode=1});
