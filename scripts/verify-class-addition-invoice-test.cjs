require("@next/env").loadEnvConfig(process.cwd());
const fs = require("fs"), vm = require("vm"), ts = require("typescript"), assert = require("node:assert/strict"), Stripe = require("stripe");
const key = process.env.TEST_COMP_STRIPE_SECRET_KEY?.trim();
assert(key?.startsWith("sk_test_"), "TEST key required");
const stripe = new Stripe(key, { apiVersion: "2026-01-28.clover" });
const moduleScope = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/server/classAdditionInvoice.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: moduleScope, exports: moduleScope.exports, require: name => name === "server-only" ? {} : require(name) });
const { previewClassAdditionInvoice } = moduleScope.exports;
(async () => {
  const prices = [];
  for await (const price of stripe.prices.list({ active:true, type:"recurring", limit:100 })) {
    assert(!price.livemode);
    if (price.metadata.bookingType === "competition" && price.metadata.pricingYear === "26/27") prices.push(price);
  }
  const oldPrice = prices.find(p => p.unit_amount === 12020 && p.metadata.hoursPerWeek === "5");
  const newPrice = prices.find(p => p.unit_amount === 14369 && p.metadata.hoursPerWeek === "7");
  assert(oldPrice && newPrice);
  const customer = await stripe.customers.create({name:"Four-class addition verification",metadata:{fixture:"four-class-addition-verification"}});
  assert(!customer.livemode);
  const method = await stripe.paymentMethods.attach("pm_card_visa", {customer:customer.id});
  for (const due of [0, 587, 2349]) {
    const sub = await stripe.subscriptions.create({customer:customer.id,default_payment_method:method.id,items:[{price:oldPrice.id}],metadata:{fixture:"four-class-addition-verification"}});
    assert(!sub.livemode);
    try {
      const at = Math.floor(Date.now()/1000);
      const quote = await previewClassAdditionInvoice(stripe, sub, [{id:sub.items.data[0].id,price:newPrice.id}], at, due);
      assert.equal(quote.amount, due);
      const updated = await stripe.subscriptions.update(sub.id, {items:[{id:sub.items.data[0].id,price:newPrice.id}],add_invoice_items:quote.invoiceItems,proration_behavior:"always_invoice",proration_date:at,payment_behavior:"error_if_incomplete",billing_cycle_anchor:"unchanged"});
      assert(!updated.livemode);
      const invoice = await stripe.invoices.retrieve(updated.latest_invoice);
      assert(!invoice.livemode); assert.equal(invoice.amount_due,due); assert.equal(invoice.amount_paid,due); assert.equal(invoice.status,"paid"); assert.equal(invoice.billing_reason,"subscription_update");
      assert.equal(updated.billing_cycle_anchor,sub.billing_cycle_anchor); assert.equal(updated.items.data[0].price.id,newPrice.id);
      if (due === 2349) {
        await stripe.subscriptions.update(sub.id,{items:[{id:updated.items.data[0].id,price:oldPrice.id}],proration_behavior:"none"});
        const decline = await stripe.paymentMethods.attach("pm_card_chargeCustomerFail",{customer:customer.id});
        const base = await stripe.subscriptions.update(sub.id,{default_payment_method:decline.id});
        const retryAt = Math.floor(Date.now()/1000);
        const failedQuote = await previewClassAdditionInvoice(stripe,base,[{id:base.items.data[0].id,price:newPrice.id}],retryAt,1000);
        await assert.rejects(stripe.subscriptions.update(sub.id,{items:[{id:base.items.data[0].id,price:newPrice.id}],add_invoice_items:failedQuote.invoiceItems,proration_behavior:"always_invoice",proration_date:retryAt,payment_behavior:"error_if_incomplete"}),e => e.type === "StripeCardError");
        const unchanged = await stripe.subscriptions.retrieve(sub.id);
        assert.equal(unchanged.items.data[0].price.id,oldPrice.id);
        assert.equal(unchanged.billing_cycle_anchor,base.billing_cycle_anchor);
        assert.equal((await stripe.invoiceItems.list({customer:customer.id,pending:true})).data.length,0);
        console.log("Declined payment: recurring price and billing date unchanged; no pending adjustment.");
      }
      console.log(JSON.stringify({testOnly:true,invoicePaid:due,zeroInvoiceReconciles:due===0,billingDateUnchanged:true}));
    } finally { await stripe.subscriptions.cancel(sub.id,{prorate:false,invoice_now:false}); }
  }
  const reducedPrice = prices.find(p => p.metadata.hoursPerWeek === '3' && p.unit_amount === 8914);
  assert(reducedPrice);
  for (const due of [3106, 0]) {
    const creditCustomer = await stripe.customers.create({name:'Negative proration addition QA',metadata:{fixture:'negative-proration-addition-qa',accountId:'a1fb68e0-1b7f-4531-ac07-3bee2da1e42d'}});
    assert(!creditCustomer.livemode);
    const creditMethod = await stripe.paymentMethods.attach('pm_card_visa',{customer:creditCustomer.id});
    const previouslyHigher = await stripe.subscriptions.create({customer:creditCustomer.id,default_payment_method:creditMethod.id,items:[{price:newPrice.id}],metadata:{fixture:'negative-proration-addition-qa'}});
    assert(!previouslyHigher.livemode);
    try {
      const reduced = await stripe.subscriptions.update(previouslyHigher.id,{items:[{id:previouslyHigher.items.data[0].id,price:reducedPrice.id}],proration_behavior:'none',billing_cycle_anchor:'unchanged'});
      const at = Math.floor(Date.now()/1000),items=[{id:reduced.items.data[0].id,price:oldPrice.id}];
      const native = await stripe.invoices.createPreview({subscription:reduced.id,subscription_details:{items,proration_behavior:'always_invoice',proration_date:at}});
      assert.equal(native.amount_due,0);assert(native.total<0);
      const quote = await previewClassAdditionInvoice(stripe,reduced,items,at,due);
      assert.equal(quote.amount,due);
      const updated = await stripe.subscriptions.update(reduced.id,{items,add_invoice_items:quote.invoiceItems,proration_behavior:'always_invoice',proration_date:at,payment_behavior:'error_if_incomplete',billing_cycle_anchor:'unchanged'});
      const invoice = await stripe.invoices.retrieve(updated.latest_invoice);assert(!invoice.livemode);assert.equal(invoice.status,'paid');assert.equal(invoice.amount_paid,due);assert.equal(invoice.total,due);assert.equal(updated.billing_cycle_anchor,previouslyHigher.billing_cycle_anchor);
      assert.equal((await stripe.customers.retrieve(creditCustomer.id)).balance,0);
      console.log(`Negative native proration after 7-to-3-hour reset: 3-to-5-hour joining invoice GBP${(due/100).toFixed(2)} paid correctly, no residual credit.`);
    } finally { await stripe.subscriptions.cancel(previouslyHigher.id,{prorate:false,invoice_now:false}); }
  }
  const plateauOld = prices.find(p => p.metadata.hoursPerWeek === "12");
  const plateauNew = prices.find(p => p.metadata.hoursPerWeek === "14");
  assert(plateauOld && plateauNew && plateauOld.unit_amount === plateauNew.unit_amount);
  const plateau = await stripe.subscriptions.create({customer:customer.id,default_payment_method:method.id,items:[{price:plateauOld.id}],metadata:{fixture:"four-class-addition-verification"}});
  assert(!plateau.livemode);
  try {
    const at = Math.floor(Date.now()/1000);
    const quote = await previewClassAdditionInvoice(stripe, plateau, [{id:plateau.items.data[0].id,price:plateauNew.id}], at, 0);
    const changed = await stripe.subscriptions.update(plateau.id,{items:[{id:plateau.items.data[0].id,price:plateauNew.id}],add_invoice_items:quote.invoiceItems,proration_behavior:"always_invoice",proration_date:at,payment_behavior:"error_if_incomplete",billing_cycle_anchor:"unchanged"});
    const invoice = await stripe.invoices.retrieve(changed.latest_invoice);
    assert(!invoice.livemode); assert.equal(invoice.amount_due,0); assert.equal(invoice.status,"paid"); assert.equal(invoice.billing_reason,"subscription_update");
    assert.equal(changed.billing_cycle_anchor,plateau.billing_cycle_anchor);
    console.log("Equal-price hours tiers: zero joining invoice and unchanged billing date verified.");
  } finally { await stripe.subscriptions.cancel(plateau.id,{prorate:false,invoice_now:false}); }
  console.log("All isolated Stripe TEST fixtures cancelled. No customer booking subscriptions changed.");
})().catch(error=>{console.error(error.message);process.exitCode=1;});
