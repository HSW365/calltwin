'use strict';
// HSW365 Prospect Intelligence — shared, independently implemented module.
const dns = require('node:dns').promises;
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const clean = (v, max=180) => String(v ?? '').trim().replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max);
const categories = {
  HVAC:'["craft"="hvac"]', Plumber:'["craft"="plumber"]', Electrician:'["craft"="electrician"]',
  Roofer:'["craft"="roofer"]', Contractor:'["craft"="builder"]', Dentist:'["amenity"="dentist"]',
  Restaurant:'["amenity"="restaurant"]', Auto:'["shop"="car_repair"]', Salon:'["shop"="hairdresser"]',
  Landscaping:'["craft"="gardener"]', Lawyer:'["office"="lawyer"]'
};
function isPublic(ip) {
  if (net.isIP(ip) !== 4) return false; // IPv4 only; no mapped or private IPv6.
  const [a,b,c] = ip.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||
    a===192&&(b===168||b===0||b===88&&c===99)||a===100&&b>=64&&b<=127||
    a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
async function publicUrl(raw) {
  const str=clean(raw,2048);
  if (!str) throw Error('Enter a public website URL.');
  const u=new URL(/^https?:\/\//i.test(str)?str:'https://'+str);
  if (!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port&&
      u.port!==(u.protocol==='https:'?'443':'80')||net.isIP(u.hostname)) throw Error('Only public web domains on standard ports are allowed.');
  const addresses=await dns.lookup(u.hostname,{all:true,family:4});
  if (!addresses.length||addresses.some(x=>!isPublic(x.address))) throw Error('Domain is not safely reachable.');
  return {u,ip:addresses[0].address};
}
async function readPage(raw, deadline=Date.now()+12000, redirects=0) {
  if (redirects>3||Date.now()>=deadline) throw Error('Redirect or time limit reached.');
  const {u,ip}=await publicUrl(raw);
  const started=Date.now();
  const result=await new Promise((resolve,reject)=>{
    const client=u.protocol==='https:'?https:http;
    let timer;
    const req=client.get(u,{family:4,lookup:(_host,opts,cb)=>opts.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4),
      headers:{'User-Agent':'HSW365-BusinessAudit/1.0','Accept':'text/html,application/xhtml+xml','Accept-Encoding':'identity'}},
      res=>{
        const status=res.statusCode;
        if (status>=300&&status<400&&res.headers.location) {
          res.resume();return resolve({redirect:new URL(res.headers.location,u).href});
        }
        if (status<200||status>=300) {res.resume();return reject(Error('Website returned HTTP '+status));}
        if (!/text\/html|application\/xhtml/i.test(res.headers['content-type']||'')) {res.resume();return reject(Error('Website did not return HTML.'));}
        let bytes=0;const chunks=[];
        res.on('data',chunk=>{bytes+=chunk.length;if(bytes>1500000){req.destroy(Error('Page exceeds audit size limit.'));return;}chunks.push(chunk);});
        res.on('end',()=>resolve({html:Buffer.concat(chunks).toString('utf8'),url:u.href,responseMs:Date.now()-started}));
        res.on('error',reject);
      });
    req.on('error',reject);req.on('close',()=>clearTimeout(timer));
    timer=setTimeout(()=>req.destroy(Error('Website timed out.')),Math.max(1,deadline-Date.now()));
  });
  return result.redirect?readPage(result.redirect,deadline,redirects+1):result;
}
function inspect(html,url,responseMs) {
  const document=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ');
  const title=clean((document.match(/<title[^>]*>([\s\S]*?)<\/title>/i)||[])[1]);
  const tags=document.match(/<(?:a|form|input|meta|button)\b[^>]*>/gi)||[];
  const all=tags.join(' ');
  const text=document.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
  const signals={
    https:new URL(url).protocol==='https:', title:Boolean(title),
    description:/<meta\b[^>]*\bname\s*=\s*["']?description\b/i.test(all),
    mobileViewport:/<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i.test(all),
    phone:/\bhref\s*=\s*["']?tel:/i.test(all),
    email:/\bhref\s*=\s*["']?mailto:/i.test(all),
    form:/<form\b/i.test(all),
    booking:/\b(?:book(?:ing)?|appointment|schedule|reserv(?:e|ation))\b/i.test(all),
    cta:/\b(?:request a quote|free estimate|contact us|call now|book now|get a quote|schedule)\b/i.test(text),
    socialProof:/\b(?:testimonials?|reviews?|customer stories)\b/i.test(text),
    fastResponse:responseMs<2500
  };
  const checks=[
    ['https',8,'No HTTPS on inspected page'],['title',5,'Page title not detected'],
    ['description',5,'Meta description not detected'],['mobileViewport',9,'Mobile viewport not detected'],
    ['phone',9,'Click-to-call link not detected'],['form',9,'Lead form not detected'],
    ['booking',12,'Booking link or control not detected'],['cta',8,'Clear action phrase not detected'],
    ['socialProof',5,'Review or testimonial text not detected'],['fastResponse',5,'HTML response exceeded 2.5 seconds']
  ];
  const findings=checks.filter(([key])=>!signals[key]).map(([key,points,message])=>({key,points,message}));
  return {url,title,signals,findings,needScore:findings.reduce((n,f)=>n+f.points,0),maxScore:75,responseMs,
    limitations:'Single HTML response; JavaScript widgets, mobile rendering, actual call handling and full site speed were not tested.'};
}
function estimate(input) {
  const keys=['monthlyInquiries','missedPercent','recoverPercent','closePercent','averageSale'];
  if(keys.some(k=>input[k]===undefined||input[k]===null||input[k]===''||!Number.isFinite(Number(input[k]))))return null;
  const [inquiries,missed,recover,close,sale]=keys.map(k=>Number(input[k]));
  if(inquiries<0||inquiries>1e6||sale<0||sale>1e7||[missed,recover,close].some(n=>n<0||n>100))throw Error('Use valid nonnegative inputs and percentages from 0–100.');
  const base=inquiries*missed/100*recover/100*close/100*sale;
  return {monthlyOpportunity:Math.round(base),low:Math.round(base*.5),high:Math.round(base*1.5),
    assumptions:{monthlyInquiries:inquiries,missedPercent:missed,recoverPercent:recover,closePercent:close,averageSale:sale},
    confidence:'Scenario only — not measured revenue, profit, or guaranteed results. Range is illustrative sensitivity, not a statistical confidence interval.'};
}
async function discover({city,state,category,name}) {
  city=clean(city,80);state=clean(state,2).toUpperCase();name=clean(name,100);
  if(!city||!/^[A-Z]{2}$/.test(state)||!categories[category]&&!name)throw Error('Enter a US city, two-letter state and category or business name.');
  const quote=JSON.stringify;
  const tags=name?'["name"='+quote(name)+']':categories[category]+'["name"]';
  const query='[out:json][timeout:20];area["ISO3166-2"="US-'+state+'"]->.state;area(area.state)["name"='+quote(city)+']['+'"boundary"="administrative"]->.city;(nwr(area.city)'+tags+');out center 30;';
  const response=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','User-Agent':'HSW365-BusinessAudit/1.0'},body:new URLSearchParams({data:query}),signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw Error('Business directory temporarily unavailable (HTTP '+response.status+'). Try a smaller area or import a verified lead.');
  const data=await response.json();
  return (data.elements||[]).map(e=>({id:'osm:'+e.type+':'+e.id,name:clean(e.tags?.name),category:category||'Business',city,state,
    website:clean(e.tags?.['contact:website']||e.tags?.website,2048),phone:clean(e.tags?.['contact:phone']||e.tags?.phone),
    email:clean(e.tags?.['contact:email']||e.tags?.email),lat:e.lat??e.center?.lat,lon:e.lon??e.center?.lon,
    source:'OpenStreetMap',sourceUrl:'https://www.openstreetmap.org/'+e.type+'/'+e.id,score:null,
    note:'Missing directory fields are unknown, not evidence a business lacks a website or phone.'})).filter(e=>e.name);
}
function proposal({lead,report,model,offer,price}) {
  const name=clean(lead?.name)||'Your business';
  const findings=(report?.findings||[]).filter(f=>typeof f.message==='string').slice(0,10).map(f=>'- '+clean(f.message)).join('\n');
  const cost=price===''||price==null?'To be agreed':Number(price);
  if(typeof cost==='number'&&(!Number.isFinite(cost)||cost<0))throw Error('Enter a valid price.');
  const assumptions=model?estimate(model):null;
  return ['HSW365 | Business Growth Proposal',name,'','Observed website findings:',findings||'No verified website audit findings yet.',
    '', 'Suggested solution: '+clean(offer||'QUEENEE website improvement and CALLTWIN AI receptionist',300),
    'Project price: '+(typeof cost==='number'?'$'+cost.toLocaleString('en-US'):cost),
    ...(assumptions?['Illustrative monthly gross revenue opportunity: $'+assumptions.monthlyOpportunity.toLocaleString('en-US'),
      'Assumptions: '+JSON.stringify(assumptions.assumptions),assumptions.confidence]:[]),
    '', 'Next step: review the private demo, confirm business requirements and approve a written scope before activation.',
    'HSW365.NET | THE JOURNEY CONTINUES'].join('\n');
}
function simulate({name,services,scenario}) {
  const business=clean(name)||'your business';
  const s=clean(scenario,500)||'I need help with a service.';
  return [{role:'Receptionist',text:'Thanks for calling '+business+'. I’m the automated demo receptionist. How can I help?'},
    {role:'Caller',text:s},{role:'Receptionist',text:'I can gather the details for '+(clean(services)||'our services')+'. Is this urgent? May I have your name, callback number, and preferred appointment window? No appointment is confirmed in this demo.'}];
}
function mount(app,{brand,token,htmlPath}) {
  const envToken=()=>process.env.HSW365_INTELLIGENCE_TOKEN||token()||'';
  let busy=0,lastDiscovery=0;
  const auth=(req,res,next)=>{const expected=envToken(),actual=req.get('x-hsw365-token')||'';
    if(!expected||Buffer.byteLength(actual)!==Buffer.byteLength(expected)||!crypto.timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))return res.status(401).json({error:'Owner access required. Configure HSW365_INTELLIGENCE_TOKEN on the server.'});
    res.set('Cache-Control','no-store');next();};
  const route=(fn)=>async(req,res)=>{if(busy>=3)return res.status(429).json({error:'Too many scans in progress.'});busy++;
    try{res.json(await fn(req.body||{}));}catch(e){res.status(400).json({error:clean(e.message,300)||'Request failed.'});}finally{busy--;}};
  app.get('/business-intelligence',(req,res)=>res.sendFile(path.resolve(htmlPath)));
  app.post('/api/intelligence/discover',auth,route(async b=>{
    if(Date.now()-lastDiscovery<15000)throw Error('Wait 15 seconds before another directory request.');
    lastDiscovery=Date.now();return {leads:await discover(b),attribution:'© OpenStreetMap contributors — https://www.openstreetmap.org/copyright'};
  }));
  app.post('/api/intelligence/audit',auth,route(async b=>{const page=await readPage(b.url);return inspect(page.html,page.url,page.responseMs);}));
  app.post('/api/intelligence/estimate',auth,route(b=>({estimate:estimate(b)})));
  app.post('/api/intelligence/proposal',auth,route(b=>({text:proposal(b)})));
  app.post('/api/intelligence/simulate',auth,route(b=>({transcript:simulate(b),mode:'Scripted simulation; no live call, booking or phone provisioning.'})));
  app.get('/api/intelligence/status',auth,(req,res)=>res.json({brand,version:'1.0',discovery:'OpenStreetMap',voice:'scripted sandbox only'}));
}
module.exports={mount,isPublic,inspect,estimate,proposal,simulate};
