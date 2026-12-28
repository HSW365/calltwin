const test=require('node:test');
const assert=require('node:assert/strict');
const {isPublic,inspect,estimate,proposal,simulate,mount}=require('./business-intelligence');
test('rejects private, reserved, mapped and loopback addresses',()=>{
 for(const ip of ['127.0.0.1','10.1.2.3','169.254.169.254','172.16.1.2','192.168.0.2','100.64.0.1','0.0.0.0','::1','::ffff:127.0.0.1','198.18.0.1','203.0.113.1'])assert.equal(isPublic(ip),false,ip);
 assert.equal(isPublic('8.8.8.8'),true);
});
test('audit scores observed gaps out of 75, not inferred revenue',()=>{
 const report=inspect('<html><head><title>HVAC</title><meta name="viewport" content="width=device-width"></head><body><a href="tel:5555555555">Call now</a></body></html>','https://example.com',100);
 assert.equal(report.signals.phone,true);assert.equal(report.signals.booking,false);assert.equal(report.signals.mobileViewport,true);
 assert.equal(report.needScore,31);assert.equal(report.maxScore,75);
 assert.equal(inspect('','http://example.com',4000).needScore,75);
});
test('scenario requires all explicit inputs and bounds percentages',()=>{
 assert.equal(estimate({}),null);
 assert.equal(estimate({monthlyInquiries:100,missedPercent:20,recoverPercent:50,closePercent:50,averageSale:1000}).monthlyOpportunity,5000);
 assert.throws(()=>estimate({monthlyInquiries:100,missedPercent:101,recoverPercent:50,closePercent:50,averageSale:1000}));
});
test('proposal and simulation do not assert unverified revenue or confirmed booking',()=>{
 assert.match(proposal({lead:{name:'Test Co'},price:1500}),/No verified website audit findings/);
 assert.match(proposal({lead:{name:'Test Co'},price:1500}),/\$1,500/);
 assert.match(simulate({name:'Test Co'})[2].text,/No appointment is confirmed/);
});
test('every intelligence API requires owner authorization',()=>{
 const routes=[];const app={get:(p,...handlers)=>routes.push({p,handlers}),post:(p,...handlers)=>routes.push({p,handlers})};
 mount(app,{brand:'TEST',token:()=> 'test-key',htmlPath:__filename});
 const old=process.env.HSW365_INTELLIGENCE_TOKEN;delete process.env.HSW365_INTELLIGENCE_TOKEN;
 try{for(const r of routes.filter(r=>r.p.startsWith('/api/'))){let code=0,next=false;const response={status(n){code=n;return this;},json(){return this;},set(){return this;}};
 r.handlers[0]({get:()=>''},response,()=>{next=true;});assert.equal(code,401);assert.equal(next,false);
 r.handlers[0]({get:()=> 'test-key'},response,()=>{next=true;});assert.equal(next,true);}}finally{if(old!==undefined)process.env.HSW365_INTELLIGENCE_TOKEN=old;}
});
