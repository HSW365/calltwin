'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const Stripe = require('../backend/node_modules/stripe');
const env = process.env;
const stripe = env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY) : null;
const plans = Object.freeze({starter:[500000,49900],ultimate:[1500000,250000]});
const site = fs.readFileSync(path.join(__dirname,'index.html'));
const required = ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','PUBLIC_BASE_URL'];
const ready = () => required.every(k => !!env[k]);
const testBilling = () => ready() && env.ENABLE_TEST_CHECKOUT === 'true' && /^sk_test_/.test(env.STRIPE_SECRET_KEY||'') && !!env.STRIPE_WEBHOOK_SECRET && !!env.CHECKOUT_TEST_USER_ID;
const json = (res,status,data) => {res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
const fail = (code) => Object.assign(new Error('request failed'),{status:code});
async function read(req) {let n=0;const chunks=[];for await(const c of req){n+=c.length;if(n>262144)throw fail(413);chunks.push(c);}return Buffer.concat(chunks);}
async function sb(route,token,opts={},admin=false){
 const key=admin?env.SUPABASE_SERVICE_ROLE_KEY:env.SUPABASE_PUBLISHABLE_KEY;
 const r=await fetch(env.SUPABASE_URL.replace(/\/$/,'')+route,{...opts,headers:{apikey:key,Authorization:'Bearer '+(token||key),'Content-Type':'application/json',...(opts.headers||{})},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw fail(r.status===401?401:502);
 const raw=await r.text();return raw?JSON.parse(raw):null;
}
async function user(req){if(!ready())throw fail(503);const token=(req.headers.authorization||'').match(/^Bearer (.+)$/i)?.[1];if(!token)throw fail(401);const u=await sb('/auth/v1/user',token);if(!u.id)throw fail(401);return {u,token};}
async function saveBilling(subscription){
 const id=subscription.metadata?.owner_id;
 if(!id||id!==env.CHECKOUT_TEST_USER_ID||subscription.livemode) return;
 const current=await stripe.subscriptions.retrieve(subscription.id);
 await sb('/rest/v1/contractor_bundle_billing?on_conflict=owner_id',null,{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({owner_id:id,stripe_subscription_id:current.id,stripe_customer_id:current.customer,status:current.status,updated_at:new Date().toISOString()})},true);
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
 try{
 const url=new URL(req.url,'http://localhost'),p=url.pathname;
 if(req.method==='GET'&&p==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(site);}
 if(req.method==='GET'&&p==='/health')return json(res,200,{process:'ok',configured:ready(),testCheckout:testBilling(),productionCheckout:false});
 if(req.method==='GET'&&p==='/config')return json(res,200,{url:env.SUPABASE_URL||'',key:env.SUPABASE_PUBLISHABLE_KEY||'',testCheckout:testBilling()});
 if(req.method==='POST'&&p==='/stripe/webhook'){
 if(!testBilling())throw fail(503);
 let event;try{event=stripe.webhooks.constructEvent(await read(req),req.headers['stripe-signature'],env.STRIPE_WEBHOOK_SECRET);}catch{throw fail(400);}
 if(event.livemode)throw fail(400);
 if(['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted'].includes(event.type))await saveBilling(event.data.object);
 return json(res,200,{received:true});
 }
 const {u,token}=await user(req);
 if(req.method==='GET'&&p==='/api/opportunities'){
 if(!env.SAM_API_KEY||u.id!==env.CHECKOUT_TEST_USER_ID)throw fail(403);
 const state=(url.searchParams.get('state')||'').toUpperCase(),title=(url.searchParams.get('title')||'').trim();
 if(state&&!/^[A-Z]{2}$/.test(state)||title.length>100||!state&&!title)throw fail(400);
 const fmt=d=>[String(d.getUTCMonth()+1).padStart(2,'0'),String(d.getUTCDate()).padStart(2,'0'),d.getUTCFullYear()].join('/');
 const now=new Date(),from=new Date(now.getTime()-90*86400000);
 const params=new URLSearchParams({api_key:env.SAM_API_KEY,postedFrom:fmt(from),postedTo:fmt(now),limit:'50',offset:'0',ptype:'o'});
 if(state)params.set('state',state);if(title)params.set('title',title);
 const r=await fetch('https://api.sam.gov/opportunities/v2/search?'+params,{signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw fail(502);
 const data=await r.json();
 const opportunities=(data.opportunitiesData||[]).filter(x=>x.active==='Yes'&&Date.parse(x.responseDeadLine||x.reponseDeadLine)>Date.now()).map(x=>({title:String(x.title||'').slice(0,200),noticeId:x.noticeId,solicitation:x.solicitationNumber,deadline:x.responseDeadLine||x.reponseDeadLine,agency:x.fullParentPathName,naics:x.naicsCode,link:typeof x.noticeId==='string'&&/^[a-f0-9]{32}$/i.test(x.noticeId)?'https://sam.gov/opp/'+x.noticeId+'/view':null}));
 return json(res,200,{opportunities,scope:'First 50 solicitations posted within 90 days; only active notices with future deadlines. Not comprehensive.'});
 }
 const body=async()=>{try{return JSON.parse((await read(req)).toString());}catch(e){if(e.status)throw e;throw fail(400);}};
 if(req.method==='GET'&&p==='/api/work')return json(res,200,await sb('/rest/v1/contractor_work_items?select=*&order=created_at.desc&limit=100',token));
 if(req.method==='POST'&&p==='/api/work'){
 const b=await body();if(!['bid','service','estimate','dispatch','invoice'].includes(b.kind)||typeof b.title!=='string'||!b.title.trim()||b.title.length>200||typeof b.details!=='string'||b.details.length>10000)throw fail(400);
 const rows=await sb('/rest/v1/contractor_work_items',token,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({owner_id:u.id,kind:b.kind,title:b.title.trim(),details:b.details,status:'draft'})});return json(res,201,rows[0]);
 }
 if(req.method==='PATCH'&&/^\/api\/work\/[a-f0-9-]{36}$/i.test(p)){
 const b=await body();if(!['draft','review','approved','scheduled','completed','cancelled'].includes(b.status))throw fail(400);
 const rows=await sb('/rest/v1/contractor_work_items?id=eq.'+p.split('/').pop()+'&owner_id=eq.'+u.id,token,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status:b.status})});if(!rows.length)throw fail(404);return json(res,200,rows[0]);
 }
 if(req.method==='GET'&&p==='/api/billing')return json(res,200,await sb('/rest/v1/contractor_bundle_billing?select=status,updated_at',token));
 if(req.method==='POST'&&p==='/api/checkout'){
 if(!testBilling()||u.id!==env.CHECKOUT_TEST_USER_ID)throw fail(403);
 const b=await body();if(!Object.hasOwn(plans,b.plan))throw fail(400);
 const existing=await sb('/rest/v1/contractor_bundle_billing?select=status',token);if(existing.some(x=>!['canceled','incomplete_expired'].includes(x.status)))throw fail(409);
 const [setup,monthly]=plans[b.plan];const base=env.PUBLIC_BASE_URL.replace(/\/$/,'');
 const session=await stripe.checkout.sessions.create({mode:'subscription',client_reference_id:u.id,customer_email:u.email,line_items:[{price_data:{currency:'usd',product_data:{name:'HSW365 '+b.plan+' setup (TEST)'},unit_amount:setup},quantity:1},{price_data:{currency:'usd',product_data:{name:'HSW365 '+b.plan+' management (TEST)'},unit_amount:monthly,recurring:{interval:'month'}},quantity:1}],subscription_data:{metadata:{owner_id:u.id,plan:b.plan}},success_url:base+'/?checkout=returned',cancel_url:base+'/?checkout=cancelled'},{idempotencyKey:'contractor-test-'+u.id+'-'+b.plan+'-'+Math.floor(Date.now()/1800000)});return json(res,200,{url:session.url});
 }
 return json(res,404,{error:'not found'});
 }catch(e){return json(res,e.status||500,{error:e.status===401?'Sign in required':e.status===403?'Test checkout not enabled for this user':e.status===409?'Existing subscription':e.status===503?'Service not configured':'Request failed'});}
});
if(require.main===module)server.listen(Number(env.PORT||3000),'0.0.0.0');
module.exports={server,plans};
