// Zaiqa Netlify tests: handler flows (memory store) + real migration/
// Postgres store on pg-mem + backup/import scripts on a synthetic fixture.
// Run: npm test
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHandler, openNowInfo, isPhonePK, coordPair } from './lib/core.mjs';
import { createPgStore } from './lib/store-pg.mjs';
import { createMemoryStore } from './lib/memory-store.mjs';
import { DDL_SQL } from './lib/schema-sql.mjs';
import { poolConfig } from './lib/db.mjs';
import { parseIntent, sentimentOf, menuDescription, estimateEta } from './lib/ai.mjs';

const DIR=path.dirname(fileURLToPath(import.meta.url));
const ORDERING=true;
let passed=0; const failures=[];
const check=(name,cond,extra)=>{ if(cond)passed++; else failures.push(name+(extra!==undefined?' :: '+JSON.stringify(extra):'')); };
const NOW=Date.UTC(2026,11,11,15,0,0); // 20:00 PKT
const OWNER_PW='test-owner-password-123';
const CERT_PNG=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]).toString('base64');
const CERT={certificate_type:'Food Licence',certificate_number:'PFA-2026-12345',
  issuing_authority:'Punjab Food Authority',certificate_expires_at:'2028-12-31',
  certificate_file_base64:CERT_PNG};

function seedStore(){
  const vendors=[
    {id:1,manager_id:null,name:'SAMPLE — Chapli Kabab House',slug:'sample-chapli',category:'Desi',city:'Peshawar',
     area:'',address:'',description:'Sample',delivery_phone:'',status:'approved',open:1,delivery_enabled:0,
     delivery_fee_pkr:0,min_order_pkr:0,delivery_time:'',subscription_plan:null,subscription_expires_at:null,
     approved_at:new Date(NOW).toISOString(),halal_declared:0,halal_verified:0,payment_methods:'Cash on Delivery',is_demo:1},
    {id:2,manager_id:10,name:'Real Karahi',slug:'real-karahi',category:'Karahi',city:'Lahore',
     area:'Gulberg',address:'1 Main Blvd',description:'Real',delivery_phone:'03001234567',status:'approved',open:1,
     delivery_enabled:1,delivery_fee_pkr:150,min_order_pkr:500,delivery_time:'45 min',
     subscription_plan:'Premium',subscription_expires_at:'2027-06-01T00:00:00.000Z',
     approved_at:new Date(NOW).toISOString(),halal_declared:1,halal_verified:0,
     payment_methods:'Cash on Delivery, JazzCash',is_demo:0},
    {id:3,manager_id:null,name:'SAMPLE — Burns Road Nihari',slug:'sample-nihari',category:'Desi',city:'Karachi',
     area:'Sample area',address:'',description:'Sample listing',delivery_phone:'',status:'approved',open:1,delivery_enabled:0,
     delivery_fee_pkr:0,min_order_pkr:0,delivery_time:'',subscription_plan:null,subscription_expires_at:null,
     approved_at:new Date(NOW).toISOString(),halal_declared:0,halal_verified:0,payment_methods:'Cash on Delivery',is_demo:1},
    {id:4,manager_id:null,name:'Chapli Corner',slug:'chapli-corner',category:'Desi',city:'Peshawar',
     area:'',address:'',description:'Also try our nihari on Fridays',delivery_phone:'03001234567',status:'approved',open:1,delivery_enabled:1,
     delivery_fee_pkr:0,min_order_pkr:0,delivery_time:'',subscription_plan:'Basic',subscription_expires_at:'2027-06-01T00:00:00.000Z',
     approved_at:new Date(NOW).toISOString(),halal_declared:0,halal_verified:0,payment_methods:'Cash on Delivery',is_demo:0},
    {id:5,manager_id:null,name:'TEST Restaurant',slug:'test-restaurant',category:'Desi',city:'Lahore',
     area:'',address:'',description:'test',delivery_phone:'03001234567',status:'approved',open:1,delivery_enabled:1,
     delivery_fee_pkr:0,min_order_pkr:0,delivery_time:'',subscription_plan:'Basic',subscription_expires_at:'2027-06-01T00:00:00.000Z',
     approved_at:new Date(NOW).toISOString(),halal_declared:0,halal_verified:0,payment_methods:'Cash on Delivery',is_demo:0},
  ];
  const hours=[];
  for(const vid of [1,2]) for(let d=0;d<7;d++)
    hours.push({id:hours.length+1,vendor_id:vid,day_of_week:d,
      open_time:vid===2?'18:00':'11:00',close_time:vid===2?'02:00':'23:00',closed:0});
  return createMemoryStore({
    plans:[{id:1,name:'Basic',days:30,price_pkr:1500,published:1},
           {id:2,name:'Premium',days:90,price_pkr:4500,published:1}],
    vendors,vendor_hours:hours,
    menu_items:[{id:1,vendor_id:1,name:'SAMPLE Chapli Kabab',description:'',price_pkr:450,category:'Desi',available:1},
                {id:2,vendor_id:2,name:'Chicken Karahi',description:'',price_pkr:1200,category:'Karahi',available:1},
                {id:4,vendor_id:3,name:'SAMPLE Beef Nihari',description:'',price_pkr:650,category:'Desi',available:1},
                {id:3,vendor_id:2,name:'Sold Out Raita',description:'',price_pkr:100,category:'Karahi',available:0}],
    users:[],sessions:[],reviews:[],payments:[],notifications:[],order_intents:[],
    throttle_events:[],uploads:[],saved_vendors:[],contact_messages:[],
    newsletter_subscribers:[],listing_reports:[],vendor_update_requests:[],
    gallery_items:[],staff_assignments:[],audit_log:[],certificates:[],review_flags:[],app_settings:[],ai_events:[],locations:[],
  });
}
let ipN=0;
function client(handler){
  let cookie='',csrf=null;
  async function req(method,p,body){
    const headers={'x-nf-client-connection-ip':'10.2.0.'+(++ipN%250+1)};
    if(cookie)headers.cookie=cookie;
    if(csrf)headers['x-csrf-token']=csrf;
    if(body!==undefined)headers['Content-Type']='application/json';
    const res=await handler(new Request('https://example.test'+p,{method,headers,
      body:body!==undefined?JSON.stringify(body):undefined}));
    const sc=res.headers.get('set-cookie');
    if(sc){const m=/session=([a-f0-9]+)/.exec(sc);cookie=m?'session='+m[1]:'';}
    let data=null; const text=await res.text();
    try{data=JSON.parse(text);}catch{data=text;}
    if(data&&data.csrf_token)csrf=data.csrf_token;
    return {status:res.status,data,res};
  }
  return {req,get csrf(){return csrf;}};
}

async function handlerTests(){
  const sent=[];
  const store=seedStore();
  const env={ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'};
  const blobs=new Map();
  const handler=createHandler({store,env,now:()=>NOW,
    sendEmail:async(m)=>{sent.push(m);},
    blobStore:async()=>({set:async(k,v)=>blobs.set(k,v),get:async(k)=>blobs.get(k)||null,delete:async(k)=>blobs.delete(k)})});
  const anon=client(handler);

  let r=await anon.req('GET','/health');
  check('health public minimal, no operator flags',r.status===200&&r.data.ok===true&&r.data.email_codes_available===true&&!('admin_configured' in r.data)&&!('db_configured' in r.data),r.data);
  r=await anon.req('GET','/api/version');
  check('api version backend-connected v1.4.10',r.status===200&&r.data.version==='1.4.96'&&!!r.data.notes&&r.res.headers.get('cache-control')==='no-store',r.data);
  r=await anon.req('GET','/api/update');
  check('api update alias',r.status===200&&r.data.version==='1.4.96',r.data);
  for(const p of ['/api/manager/vendors','/api/manager/order-intents','/api/manager/payments','/api/manager/staff','/api/admin/vendors','/api/admin/users','/api/admin/payments','/api/admin/contacts','/api/account/orders','/api/saved']){
    const gr=await anon.req('GET',p);
    check('v1424 guest blocked '+p,gr.status===401,gr.status);
  }
  check('phone validation',isPhonePK('03001234567')&&isPhonePK('+923001234567')&&!isPhonePK('abc'));
  // Overnight hours: 18:00-02:00 open at 20:00 PKT and 01:00 PKT, closed 12:00.
  const hrs=Array.from({length:7},(_,d)=>({day_of_week:d,open_time:'18:00',close_time:'02:00',closed:0}));
  check('overnight open 20:00 PKT',openNowInfo(hrs,Date.UTC(2026,11,11,15,0)).open_now===true);
  check('overnight open 01:00 PKT',openNowInfo(hrs,Date.UTC(2026,11,11,20,0)).open_now===true);
  check('overnight closed 12:00 PKT',openNowInfo(hrs,Date.UTC(2026,11,11,7,0)).open_now===false);
  // v1.4.16 closed status: real next opening, never a past time today
  const noon=openNowInfo(hrs,Date.UTC(2026,11,11,7,0));
  check('v1415 closed noon opens today 18:00',noon.opens_at==='18:00'&&noon.opens_in_days===0&&noon.closes_at===null,noon);
  const early=openNowInfo(hrs,Date.UTC(2026,11,11,22,0)); // 03:00 PKT
  check('v1415 closed 03:00 opens today 18:00 not past close',early.open_now===false&&early.opens_at==='18:00'&&early.opens_in_days===0,early);
  const late=openNowInfo(hrs,Date.UTC(2026,11,11,20,0)); // 01:00 PKT, overnight
  check('v1415 overnight open closes 02:00',late.open_now===true&&late.closes_at==='02:00'&&late.opens_at===null,late);
  const shut=openNowInfo(hrs.map(h=>({...h,closed:1})),NOW);
  check('v1415 all days closed: no promised opening',shut.open_now===false&&shut.opens_at===null&&shut.hours_set===true,shut);
  check('v1415 no hours: hours_set false',openNowInfo([],NOW).hours_set===false);

  r=await anon.req('GET','/api/vendors');
  const sample=r.data.vendors.find(v=>v.is_sample), real=r.data.vendors.find(v=>v.slug==='real-karahi');
  check('sample labelled, no phone, ordering off, halal unverified',
    sample&&sample.is_sample&&sample.delivery_phone===''&&sample.ordering_enabled===false&&sample.halal_verified===false,sample);
  check('real vendor open_now overnight + phone shown',real&&real.open_now===true&&real.delivery_phone==='03001234567',real);
  check('v1415 vendor closes_at + hours_set exposed',real.closes_at==='02:00'&&real.hours_set===true&&real.opens_at===null,real);
  const noHours=r.data.vendors.find(v=>v.slug==='chapli-corner');
  check('v1415 no-hours vendor not promised an opening',noHours&&noHours.hours_set===false&&noHours.opens_at===null&&noHours.open_now===false,noHours);
  r=await anon.req('GET','/api/categories');
  check('v1415 category counts public only',r.data.counts.Desi===3&&r.data.counts.Karahi===1&&r.data.counts.BBQ===0&&r.data.total===4,r.data);
  r=await anon.req('GET','/api/categories?city=Lahore');
  check('v1415 category counts by city',r.data.counts.Karahi===1&&r.data.counts.Desi===0&&r.data.total===1,r.data);
  // v1.4.90 search/location honesty
  r=await anon.req('GET','/api/vendors?search=nihari');
  check('v1478 search alias honoured not ignored',r.data.count===1&&r.data.query==='nihari',r.data);
  r=await anon.req('GET','/api/vendors?category=desi');
  check('v1478 category case-insensitive like city',r.data.count===3,r.data.count);
  r=await anon.req('GET','/api/vendors?open_now=true');
  check('v1478 open_now=true honoured',r.data.vendors.length>0&&r.data.vendors.every(v=>v.open_now),r.data.vendors.map(v=>v.slug));
  r=await anon.req('GET','/api/vendors/');
  check('v1478 trailing-slash API path same route',r.status===200&&r.data.count>=1,r.status);
  r=await anon.req('GET','/api/locations');
  check('v1478 public location counts exclude test/hidden',r.data.locations.find(l=>l.name==='Lahore').vendor_count===1,r.data.locations);
  r=await anon.req('GET','/api/vendors');
  check('public API hides subscription internals',real&&!('subscription_plan' in real)&&!('subscription_expires_at' in real));
  check('sample sorts after real',r.data.vendors[0].slug==='real-karahi');
  r=await anon.req('GET','/api/vendors?q=karahi');
  check('dish search finds vendor + dish',r.data.vendors.some(v=>v.slug==='real-karahi'&&v.matched_dishes?.length),r.data);
  r=await anon.req('GET','/api/vendors?q=nihari');
  check('v1.4.9 search Nihari returns Nihari not Chapli + count',r.data.count===1&&r.data.vendors.length===1&&r.data.vendors[0].slug==='sample-nihari'&&r.data.query==='nihari',r.data);
  r=await anon.req('GET','/api/vendors');
  check('v1.4.9 test-named vendor hidden public, sample labelled',!r.data.vendors.some(v=>v.slug==='test-restaurant')&&r.data.vendors.filter(v=>v.is_sample).length===2,r.data.vendors.map(v=>v.slug));
  r=await anon.req('GET','/api/vendors/test-restaurant');
  check('v1.4.9 test vendor detail 404 public',r.status===404,r.data);
  r=await anon.req('GET','/api/plans');
  check('v1.4.9 public plans live prices anon',r.status===200&&r.data.plans.some(x=>x.name==='Basic'&&x.price_pkr===1500),r.data);
  r=await anon.req('POST','/api/reports',{});
  check('empty report is 400, not 500',r.status===400,r.data);
  r=await anon.req('GET','/api/vendors/real-karahi');
  check('detail menu + hours',r.status===200&&r.data.vendor.menu.length===2&&r.data.vendor.hours.length===7);

  // Order intents / directory honesty
  const orderBody={vendor_id:2,customer_name:'Ali',customer_phone:'03211234567',
    delivery_address:'House 1 Street 2 Lahore',payment_method:'Cash on Delivery',
    items:[{menu_item_id:2,qty:1}]};
  if(ORDERING){
    r=await anon.req('POST','/api/order-intents',{...orderBody,vendor_id:1,items:[{menu_item_id:1,qty:2}]});
    check('sample ordering blocked 409',r.status===409,r.data);
    r=await anon.req('POST','/api/order-intents',{...orderBody,items:[{menu_item_id:3,qty:10}]});
    check('unavailable item blocked',r.status===409,r.data);
    r=await anon.req('POST','/api/order-intents',{...orderBody,payment_method:'Easypaisa'});
    check('unoffered payment method blocked',r.status===400,r.data);
    r=await anon.req('POST','/api/order-intents',orderBody);
    check('order intent server totals + whatsapp',r.status===201&&r.data.items_total_pkr===1200
      &&r.data.grand_total_pkr===1350&&String(r.data.whatsapp_url).startsWith('https://wa.me/923001234567'),r.data);
    check('order intent recorded',store._data.order_intents.length===1);
    check('whatsapp message has name/address/total',/Ali/.test(r.data.message)&&/1350/.test(r.data.message));
  } else {
    r=await anon.req('POST','/api/order-intents',orderBody);
    check('directory-only ordering 410 honest',r.status===410&&/directory/i.test(r.data.error),r.data);
  }

  // Registration + OTP (dev codes local only)
  const cust=client(handler);
  r=await cust.req('POST','/api/auth/register-customer',{name:'Cust',email:'cust@example.com',password:'password123'});
  check('register needs verification + dev code local',r.status===201&&!!r.data.dev_code,r.data);
  const code=r.data.dev_code;
  const sentBefore=sent.length;
  r=await anon.req('POST','/api/auth/register-customer',{name:'Dup',email:'cust@example.com',password:'password123'});
  check('duplicate email 409 before any email sent',r.status===409&&sent.length===sentBefore,r.data);
  r=await cust.req('POST','/api/auth/register-customer',{name:'Ph',email:'ph@example.com',password:'password123',phone:'03001234567'});
  check('phone registration refused honestly',r.status===400,r.data);
  r=await cust.req('POST','/api/auth/verify',{email:'cust@example.com',code:'000000'});
  check('wrong code rejected',r.status===400);
  r=await cust.req('POST','/api/auth/verify',{email:'cust@example.com',code});
  check('verify creates session',r.status===200&&r.data.user.role==='customer',r.data);
  // v1.4.7 pro account settings: phone/theme/location/notifications/language
  const setc=client(handler);
  r=await setc.req('POST','/api/auth/register-customer',{name:'Set User',email:'set@example.com',password:'password123'});
  r=await setc.req('POST','/api/auth/verify',{email:'set@example.com',code:r.data.dev_code});
  check('v1.4.7 profile defaults system/location/notifications/en',r.status===200&&r.data.user.theme_preference==='system'&&r.data.user.location_enabled===true&&r.data.user.notifications_enabled===true&&r.data.user.language_preference==='en',r.data);
  r=await anon.req('PATCH','/api/auth/profile',{name:'Nope'});
  check('v1.4.7 profile guest 401',r.status===401,r.data);
  r=await setc.req('PATCH','/api/auth/profile',{name:'Set User Two',phone:'0300-1234567',theme_preference:'dark',location_enabled:false,notifications_enabled:false,language_preference:'ur'});
  check('v1.4.7 settings save phone+theme+location+notifs+language',r.status===200&&r.data.user.name==='Set User Two'&&r.data.user.phone==='03001234567'&&r.data.user.theme_preference==='dark'&&r.data.user.location_enabled===false&&r.data.user.notifications_enabled===false&&r.data.user.language_preference==='ur',r.data);
  r=await setc.req('GET','/api/auth/me');
  check('v1.4.7 settings persist in /me',r.data.user.phone==='03001234567'&&r.data.user.theme_preference==='dark'&&r.data.user.language_preference==='ur',r.data);
  r=await setc.req('PATCH','/api/auth/profile',{phone:'+44 20 7946 0958'});
  check('v1.4.7 international phone saved',r.status===200&&r.data.user.phone==='+442079460958',r.data);
  r=await setc.req('PATCH','/api/auth/profile',{phone:'12345'});
  check('v1.4.7 invalid phone 400',r.status===400,r.data);
  r=await setc.req('PATCH','/api/auth/profile',{theme_preference:'neon'});
  check('v1.4.7 invalid theme 400',r.status===400,r.data);
  r=await setc.req('POST','/api/auth/change-password',{current_password:'wrong-password',new_password:'newpassword123'});
  check('v1.4.7 change password wrong current 401',r.status===401,r.data);
  r=await setc.req('POST','/api/auth/change-password',{current_password:'password123',new_password:'newpassword123'});
  check('v1.4.7 change password right current ok + session kept',r.status===200&&!!r.data.csrf_token,r.data);
  r=await setc.req('GET','/api/auth/me');
  check('v1.4.7 still signed in after password change',r.data.user&&r.data.user.email==='set@example.com',r.data);
  r=await setc.req('POST','/api/auth/logout',{});
  check('v1.4.7 logout ok',r.status===200,r.data);
  r=await setc.req('GET','/api/auth/me');
  check('v1.4.7 me null after logout',r.data.user===null,r.data);
  // v1.2.4 password reset (dev token local only)
  r=await anon.req('POST','/api/auth/forgot-password',{email:'nobody@example.com'});
  check('forgot unknown email generic ok',r.status===200&&!r.data.dev_token,r.data);
  r=await anon.req('POST','/api/auth/forgot-password',{email:'cust@example.com'});
  check('forgot sends reset token dev',r.status===200&&!!r.data.dev_token&&/reset-password/.test(r.data.dev_link),r.data);
  const resetToken=r.data.dev_token;
  const storedUser=store._data.users.find(u=>u.email==='cust@example.com');
  check('reset token stored hashed only',storedUser.reset_token_hash&&storedUser.reset_token_hash!==resetToken&&!!storedUser.reset_expires_at);
  r=await anon.req('POST','/api/auth/reset-password',{email:'cust@example.com',token:'wrong-token',new_password:'newpassword456'});
  check('reset wrong token rejected',r.status===400,r.data);
  r=await anon.req('POST','/api/auth/reset-password',{email:'cust@example.com',token:resetToken,new_password:'newpassword456'});
  check('reset ok',r.status===200,r.data);
  r=await anon.req('POST','/api/auth/reset-password',{email:'cust@example.com',token:resetToken,new_password:'anotherpass789'});
  check('reset token single-use',r.status===400,r.data);
  r=await cust.req('GET','/api/auth/me');
  check('reset revokes old sessions',r.data.user===null,r.data);
  const cust2=client(handler);
  r=await cust2.req('POST','/api/auth/login',{email:'cust@example.com',password:'password123'});
  check('old password dead after reset',r.status===401,r.data);
  r=await cust2.req('POST','/api/auth/login',{email:'cust@example.com',password:'newpassword456'});
  check('new password works after reset',r.status===200&&r.data.needs_login_code===true,r.data);
  const custLoginCode=r.data.dev_code;
  // restore cust session for later tests: an immediate second login
  // is inside the resend cooldown, so the first emailed code stays
  // valid instead of being replaced (v1.4.48).
  r=await cust.req('POST','/api/auth/login',{email:'cust@example.com',password:'newpassword456'});
  check('v1448 login resend cooldown keeps first code',r.status===200&&r.data.needs_login_code===true&&r.data.resend_cooldown===true&&!r.data.dev_code,r.data);
  r=await cust.req('POST','/api/auth/login-verify',{email:'cust@example.com',code:custLoginCode});
  check('cust re-login after reset',r.status===200,r.data);
  r=await cust.req('POST','/api/reviews',{vendor_id:1,food:5,hygiene:5,value_rating:5,overall:5,comment:'x'});
  check('sample review blocked',r.status===409,r.data);
  r=await cust.req('POST','/api/reviews',{vendor_id:2,food:5,hygiene:4,value_rating:4,overall:5,comment:'Great karahi'});
  check('review without delivered order blocked',r.status===409,r.data);
  const custRow0=store._data.users.find(u=>u.email==='cust@example.com');
  const delOrd0=await store.insert('order_intents',{vendor_id:2,customer_id:custRow0.id,customer_name:'Cust',customer_phone:'03211234567',delivery_address:'House 1 Lahore',payment_method:'Cash on Delivery',items_json:'[]',items_total_pkr:1200,delivery_fee_pkr:150,grand_total_pkr:1350,status:'delivered'});
  r=await cust.req('POST','/api/reviews',{vendor_id:2,order_id:delOrd0.id,food:5,hygiene:4,value_rating:4,overall:5,comment:'Great karahi'});
  check('delivered-order review ok verified',r.status===201&&r.data.verified_order===true,r.data);
  r=await cust.req('POST','/api/saved/2');
  check('save vendor',r.status===200);
  r=await cust.req('POST','/api/saved',{vendor_id:2});
  check('save vendor depth-1 shape',r.status===200);
  // CSRF: mutation without token fails (fresh client with cookie only is
  // covered by handler logic; here check token present path worked above)

  // Owner login with OTP
  const owner=client(handler);
  r=await owner.req('POST','/api/auth/login',{email:'owner@example.com',password:'wrong-password'});
  check('owner wrong password 401',r.status===401);
  r=await owner.req('POST','/api/auth/login',{email:'owner@example.com',password:OWNER_PW});
  check('owner login needs OTP',r.status===200&&r.data.needs_login_code===true,r.data);
  r=await owner.req('POST','/api/auth/login-verify',{email:'owner@example.com',code:r.data.dev_code});
  check('owner OTP login ok',r.status===200&&r.data.user.role==='owner',r.data);

  // v1.4.8 easy secret role entry: owner routing + no admin self-register
  check('v1.4.40 owner lands Admin dashboard home',r.data.user.home==='#/admin'&&r.data.user.dashboard==='#/admin',r.data.user);
  // v1.4.26 admin-managed locations
  r=await anon.req('GET','/api/locations');
  check('v1426 guest locations seeded from vendor cities + Peshawar/Karachi',
    r.status===200&&r.data.all_pakistan===true
    &&['Peshawar','Karachi','Lahore'].every(n=>r.data.locations.some(l=>l.name===n&&l.published)),r.data);
  check('v1426 location vendor counts',r.data.locations.find(l=>l.name==='Peshawar').vendor_count>=2,r.data.locations);
  for(const [m,path,body] of [['GET','/api/admin/locations'],['POST','/api/admin/locations',{name:'Islamabad'}],
      ['PATCH','/api/admin/locations/1',{published:false}],['DELETE','/api/admin/locations/1',{}]]){
    const gr=await anon.req(m,path,body);
    check('v1426 guest blocked '+m+' '+path,gr.status===401,gr.status);
  }
  r=await owner.req('POST','/api/admin/locations',{name:'All Pakistan'});
  check('v1426 All Pakistan reserved',r.status===400,r.data);
  r=await owner.req('POST','/api/admin/locations',{name:'peshawar'});
  check('v1426 duplicate location 409',r.status===409,r.data);
  r=await owner.req('POST','/api/admin/locations',{name:'Islamabad',sort_order:5,published:true});
  check('v1426 admin adds location',r.status===201&&r.data.location.name==='Islamabad',r.data);
  const isbId=r.data.id;
  r=await anon.req('GET','/api/locations');
  check('v1426 new location first by sort_order',r.data.locations[0].name==='Islamabad',r.data.locations);
  r=await owner.req('PATCH','/api/admin/locations/'+isbId,{published:false});
  check('v1426 admin unpublishes location',r.status===200&&r.data.location.published===false,r.data);
  r=await anon.req('GET','/api/locations');
  check('v1426 unpublished hidden from guest',!r.data.locations.some(l=>l.name==='Islamabad'),r.data.locations);
  r=await owner.req('PATCH','/api/admin/locations/'+isbId,{name:'Rawalpindi',published:true});
  check('v1426 admin edits location',r.status===200&&r.data.location.name==='Rawalpindi',r.data);
  r=await owner.req('GET','/api/admin/locations');
  const pesh=r.data.locations.find(l=>l.name==='Peshawar');
  r=await owner.req('DELETE','/api/admin/locations/'+pesh.id,{});
  check('v1426 delete guard vendors use it',r.status===409&&/restaurant/.test(r.data.error),r.data);
  r=await owner.req('DELETE','/api/admin/locations/'+isbId,{});
  check('v1426 admin deletes unused location',r.status===200&&r.data.deleted==='Rawalpindi',r.data);
  check('v1426 location audit entries',store._data.audit_log.some(a=>a.action==='location_created')
    &&store._data.audit_log.some(a=>a.action==='location_updated')
    &&store._data.audit_log.some(a=>a.action==='location_deleted'));
  // v1.4.28 GPS coordinates: seeded centres, admin edit, validation
  check('v1428 coordPair valid/blank/invalid',coordPair({latitude:'34.0151',longitude:'71.5249'}).latitude===34.0151
    &&coordPair({latitude:'',longitude:''}).latitude===null
    &&coordPair({latitude:'34',longitude:''})===false
    &&coordPair({latitude:91,longitude:71})===false
    &&coordPair({})===null);
  r=await anon.req('GET','/api/locations');
  check('v1428 seeded city centres for nearest-city GPS',
    r.data.locations.find(l=>l.name==='Peshawar').latitude===34.0151
    &&r.data.locations.find(l=>l.name==='Karachi').longitude===67.0011,r.data.locations);
  r=await owner.req('POST','/api/admin/locations',{name:'Islamabad',latitude:33.7294,longitude:73.0931,published:true});
  check('v1428 admin adds location with GPS centre',r.status===201&&r.data.location.latitude===33.7294,r.data);
  const gpsIsbId=r.data.id;
  r=await owner.req('POST','/api/admin/locations',{name:'BadCoords',latitude:200,longitude:73});
  check('v1428 admin invalid coords rejected',r.status===400,r.data);
  r=await owner.req('PATCH','/api/admin/locations/'+gpsIsbId,{latitude:'',longitude:''});
  check('v1428 admin clears GPS centre',r.status===200&&r.data.location.latitude===null,r.data);
  r=await owner.req('PATCH','/api/admin/locations/'+gpsIsbId,{latitude:33.7});
  check('v1428 admin half pair rejected',r.status===400,r.data);
  await owner.req('DELETE','/api/admin/locations/'+gpsIsbId,{});

  r=await anon.req('POST','/api/auth/register-manager',{name:'Fake Admin',email:'owner@example.com',password:'password123',...CERT});
  check('v1.4.8 admin email cannot self-register as manager',r.status===409,r.data);
  r=await anon.req('POST','/api/auth/register-customer',{name:'Fake Admin',email:'owner@example.com',password:'password123'});
  check('v1.4.8 admin email cannot self-register as customer',r.status===409,r.data);
  r=await anon.req('POST','/api/auth/register-manager',{name:'No Cert',email:'nocert@example.com',password:'nocertpass123'});
  check('v1444 manager registration without certificate refused',r.status===400&&/certificate/i.test(r.data.error),r.data);
  check('v1444 no account created without certificate',!(await store.find('users',{email:'nocert@example.com'})));
  // Restaurant owner self-registers like a customer
  const own1=client(handler);
  r=await own1.req('POST','/api/auth/register-manager',{name:'Rest Owner',email:'restowner@example.com',password:'ownerpass123',...CERT});
  check('v1.4.8 manager self-register + OTP + steps note',r.status===201&&r.data.role==='manager'&&!!r.data.dev_code&&/Add restaurant/.test(r.data.note),r.data);
  r=await own1.req('POST','/api/auth/verify',{email:'restowner@example.com',code:r.data.dev_code});
  check('v1445 manager verify -> pending page only',r.status===200&&r.data.user.role==='manager'&&r.data.user.home==='#/manager-pending'&&r.data.user.certificate_approved===false&&r.data.user.certificate_status==='pending',r.data);
  r=await own1.req('GET','/api/manager/onboarding');
  check('v1445 onboarding pending, at most 2 working days',r.status===200&&r.data.next_step==='food_certificate'&&r.data.food_certificate.approval_time==='at most 2 working days'&&!!r.data.food_certificate.approval_due_date&&r.data.is_public===false&&r.data.steps.length===6,r.data);
  r=await cust.req('GET','/api/manager/onboarding');
  check('v1.4.8 customer cannot see manager onboarding (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);
  for(const [m,path,body] of [['GET','/api/vendors',undefined],['GET','/api/plans',undefined],['GET','/api/manager/vendors',undefined],['POST','/api/manager/vendors',{name:'Owner Place',category:'Desi',city:'Peshawar',delivery_phone:'03015556667'}],['POST','/api/manager/payments',{vendor_id:1,plan:'Basic',method:'JazzCash',reference_text:'OWN-REF-1'}],['GET','/api/account/orders',undefined]])
    { const rr=await own1.req(m,path,body); check('v1445 pending manager blocked '+m+' '+path,rr.status===403&&rr.data.code==='certificate_pending',rr.data); }
  r=await own1.req('GET','/api/notifications');
  check('v1445 pending manager notifications allowed',r.status===200,r.data);
  const ownCert=(await store.list('certificates',{manager_id:(await store.find('users',{email:'restowner@example.com'})).id}))[0];
  check('v1444 registration certificate pending with file',!!ownCert&&ownCert.certificate_number==='PFA-2026-12345'&&!!ownCert.file_path,ownCert);
  r=await owner.req('POST','/api/admin/certificates/'+ownCert.id+'/approve',{});
  check('v1444 admin verifies food certificate',r.status===200,r.data);
  r=await own1.req('GET','/api/auth/me');
  check('v1445 after approval dashboard unlocks',r.data.user.certificate_approved===true&&r.data.user.home==='#/manager',r.data);
  r=await own1.req('POST','/api/manager/vendors',{name:'Owner Place',category:'Desi',city:'Peshawar',delivery_phone:'03015556667',delivery_enabled:true});
  check('v1.4.8 manager adds restaurant pending',r.status===201&&r.data.status==='pending',r.data);
  const ownVid=r.data.id;
  check('v1444 registration certificate attached to restaurant',Number((await store.get('certificates',ownCert.id)).vendor_id)===Number(ownVid));
  r=await own1.req('GET','/api/manager/onboarding');
  check('v1.4.8 onboarding after add: approval waiting',r.data.steps.find(x=>x.key==='food_certificate').status==='done'&&r.data.steps.find(x=>x.key==='admin_approval').status==='waiting'&&r.data.is_public===false,r.data);
  r=await anon.req('GET','/api/vendors?q=Owner%20Place');
  check('v1.4.8 pending self-registered restaurant not public',!r.data.vendors.some(v=>v.id===ownVid),r.data);
  r=await own1.req('POST','/api/manager/vendors',{name:'Nowhere Place',category:'Desi',city:'Nowhere City',delivery_phone:'03015556668'});
  check('v1426 manager city must be published location',r.status===400,r.data);
  r=await own1.req('POST',`/api/admin/vendors/${ownVid}/approve`,{});
  check('v1.4.8 manager cannot approve own restaurant (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);
  r=await own1.req('POST','/api/manager/payments',{vendor_id:ownVid,plan:'Basic',method:'JazzCash',reference_text:'OWN-REF-1'});
  check('v1.4.8 manager chooses plan + pays admin (pending)',r.status===201&&r.data.status==='pending',r.data);
  const ownPay=r.data.id;
  r=await own1.req('POST',`/api/admin/payments/${ownPay}/approve`,{});
  check('v1.4.8 manager cannot approve own payment (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);
  r=await own1.req('GET','/api/manager/onboarding');
  check('v1.4.8 onboarding payment waiting, still not public',r.data.steps.find(x=>x.key==='pay_admin').status==='waiting'&&r.data.is_public===false,r.data);
  r=await owner.req('POST',`/api/admin/vendors/${ownVid}/approve`,{});
  check('v1.4.8 admin approves restaurant',r.status===200,r.data);
  r=await anon.req('GET','/api/vendors?q=Owner%20Place');
  check('v1.4.8 approved but unpaid plan still not public',!r.data.vendors.some(v=>v.id===ownVid),r.data);
  r=await owner.req('POST',`/api/admin/payments/${ownPay}/approve`,{});
  check('v1.4.8 admin verifies payment',r.status===200,r.data);
  r=await own1.req('GET','/api/manager/onboarding');
  check('v1.4.8 onboarding all done + public',r.data.is_public===true&&r.data.steps.every(x=>x.status==='done'),r.data);
  r=await anon.req('GET','/api/vendors?q=Owner%20Place');
  check('v1.4.8 restaurant public after approval + active plan',r.data.vendors.some(v=>v.id===ownVid),r.data);
  // Staff: invited by manager, setup code, normal login, Profile routing
  r=await own1.req('POST','/api/manager/staff',{vendor_id:ownVid,name:'Own Staff',email:'ownstaff@example.com'});
  check('v1.4.8 manager invites staff',r.status===201&&!!r.data.dev_code,r.data);
  const staff1=client(handler);
  r=await staff1.req('POST','/api/auth/manager-setup',{email:'ownstaff@example.com',code:r.data.dev_code,password:'staffpass123'});
  check('v1.4.8 staff activates with setup code',r.status===200,r.data);
  r=await staff1.req('POST','/api/auth/login',{email:'ownstaff@example.com',password:'staffpass123'});
  r=await staff1.req('POST','/api/auth/login-verify',{email:'ownstaff@example.com',code:r.data.dev_code});
  check('v1.4.40 staff login -> Staff dashboard home',r.status===200&&r.data.user.role==='staff'&&r.data.user.home==='#/manager'&&r.data.user.dashboard==='#/manager',r.data);
  r=await staff1.req('GET','/api/manager/onboarding');
  check('v1.4.8 staff cannot see manager onboarding (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);

  // Manager creation + setup + vendor + payment idempotency
  r=await owner.req('POST','/api/admin/managers',{name:'Mgr',email:'mgr@example.com'});
  check('admin creates manager with setup code',r.status===201&&!!r.data.dev_code,r.data);
  const mgr=client(handler);
  r=await mgr.req('POST','/api/auth/manager-setup',{email:'mgr@example.com',code:r.data.dev_code,password:'managerpass123'});
  check('manager setup sets password',r.status===200,r.data);
  r=await mgr.req('POST','/api/auth/login',{email:'mgr@example.com',password:'managerpass123'});
  check('manager login OTP',r.data.needs_login_code===true,r.data);
  r=await mgr.req('POST','/api/auth/login-verify',{email:'mgr@example.com',code:r.data.dev_code});
  check('manager signed in',r.status===200&&r.data.user.role==='manager',r.data);
  const mgrId=r.data.user.id;
  // assign existing real vendor to manager for payment flow
  await store.update('vendors',2,{manager_id:mgrId});
  r=await mgr.req('POST','/api/manager/vendors',{name:'Blocked Place',category:'BBQ',city:'Lahore',delivery_phone:'03019876543'});
  check('v1445 invited manager stuck pending, no restaurant page',r.status===403&&r.data.code==='certificate_pending',r.data);
  r=await mgr.req('POST','/api/manager/certificates',{cert_type:'Food Licence',certificate_number:'PFA-2026-999',issuing_authority:'Punjab Food Authority',certificate_expires_at:'2028-12-31',certificate_file_base64:CERT_PNG});
  check('v1445 pending page certificate upload allowed',r.status===201,r.data);
  r=await owner.req('POST','/api/admin/certificates/'+r.data.id+'/approve',{});
  check('v1445 invited manager certificate approved',r.status===200,r.data);
  await owner.req('POST','/api/admin/locations',{name:'Multan',published:true});
  r=await mgr.req('POST','/api/manager/vendors',{name:'New Place',category:'BBQ',city:'Multan',
    delivery_phone:'03019876543',google_maps_url:'javascript:alert(1)'});
  check('javascript: URL rejected',r.status===400,r.data);
  r=await mgr.req('POST','/api/manager/vendors',{name:'New Place',category:'BBQ',city:'Multan',delivery_phone:'03019876543',delivery_enabled:true});
  check('manager vendor pending',r.status===201&&r.data.status==='pending',r.data);
  const newVid=r.data.id;
  r=await anon.req('GET','/api/vendors?q=New%20Place');
  check('pending vendor not public',!r.data.vendors.some(v=>v.id===newVid));
  r=await mgr.req('PATCH','/api/manager/vendors/2',{delivery_phone:'03001112223'});
  check('sensitive change -> update request',r.status===200&&!!r.data.update_request_id,r.data);
  r=await mgr.req('POST','/api/manager/certificates',{vendor_id:2,cert_type:'Food Licence',certificate_number:'PFA-2026-1001',issuing_authority:'Punjab Food Authority',certificate_expires_at:'2028-12-31',certificate_file_base64:CERT_PNG});
  r=await owner.req('POST','/api/admin/certificates/'+r.data.id+'/approve',{});
  check('v1445 vendor2 certificate approved for plan',r.status===200,r.data);
  r=await mgr.req('POST','/api/manager/payments',{vendor_id:2,plan:'Basic',method:'JazzCash',reference_text:'REF-123'});
  check('payment submit pending, server amount',r.status===201&&r.data.amount_pkr===1500,r.data);
  const payId=r.data.id;
  r=await mgr.req('POST','/api/manager/payments',{vendor_id:2,plan:'Basic',method:'JazzCash',reference_text:'ref-123'});
  check('duplicate reference blocked',r.status===409,r.data);
  const expiryBefore=(await store.get('vendors',2)).subscription_expires_at;
  r=await owner.req('POST',`/api/admin/payments/${payId}/approve`,{});
  check('payment approve ok',r.status===200,r.data);
  const expiryAfter=(await store.get('vendors',2)).subscription_expires_at;
  check('subscription extended once',new Date(expiryAfter)>new Date(expiryBefore),{expiryBefore,expiryAfter});
  r=await owner.req('POST',`/api/admin/payments/${payId}/approve`,{});
  check('double approval 409 idempotent',r.status===409,r.data);
  check('expiry unchanged after double approve',(await store.get('vendors',2)).subscription_expires_at===expiryAfter);
  r=await owner.req('POST',`/api/admin/vendors/${newVid}/approve`,{});
  check('admin approves vendor',r.status===200);
  r=await owner.req('POST','/api/admin/vendors/1/mark-real',{});
  check('mark-real blocked without manager/phone',r.status===409,r.data);
  r=await owner.req('POST','/api/admin/vendors/1/verify-halal',{});
  check('sample halal verify blocked',r.status===409,r.data);

  // Uploads: private proof only owner/uploader
  const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]).toString('base64');
  r=await mgr.req('POST','/api/uploads',{kind:'proof',content_base64:png});
  check('proof upload private',r.status===201&&r.data.visibility==='private',r.data);
  const proofUrl=r.data.url;
  r=await anon.req('GET',proofUrl);
  check('anon cannot read private proof',r.status===403,r.data);
  r=await owner.req('GET',proofUrl);
  check('owner can read proof',r.status===200);
  r=await mgr.req('POST','/api/uploads',{kind:'proof',content_base64:Buffer.from('notanimage').toString('base64')});
  check('bad magic bytes rejected',r.status===400,r.data);

  // Export excludes secrets
  r=await owner.req('GET','/api/admin/export');
  check('export has vendors, no password hashes',r.status===200&&Array.isArray(r.data.vendors)
    &&!JSON.stringify(r.data).includes('password_hash'),Object.keys(r.data||{}));

  r=await mgr.req('POST','/api/manager/certificates',{vendor_id:2,cert_type:'Food Licence',certificate_number:'PFA-2026-1000',issuing_authority:'Punjab Food Authority',certificate_expires_at:'2028-12-31',certificate_file_base64:CERT_PNG});
  check('certificate submit pending',r.status===201&&r.data.status==='pending',r.data);
  const certId=r.data.id;
  r=await owner.req('POST',`/api/admin/certificates/${certId}/approve`,{});
  check('certificate approve',r.status===200,r.data);
  r=await owner.req('POST',`/api/admin/certificates/${certId}/approve`,{});
  check('certificate double decide 409',r.status===409,r.data);
  // Suspend kills session
  r=await owner.req('POST',`/api/admin/users/${mgrId}/suspend`,{});
  check('suspend manager',r.status===200);
  r=await mgr.req('GET','/api/auth/me');
  check('suspended session dead',r.data.user===null,r.data);

  // v1.3.4 delete-account (store requirement)
  r=await anon.req('POST','/api/auth/delete-account',{password:'x',confirm:'DELETE'});
  check('delete-account anon 401',r.status===401,r.data);
  r=await owner.req('POST','/api/auth/delete-account',{password:OWNER_PW,confirm:'DELETE'});
  check('owner self-delete refused 409',r.status===409,r.data);
  const del=client(handler);
  r=await del.req('POST','/api/auth/register-customer',{name:'Del',email:'del@example.com',password:'deletepass123'});
  r=await del.req('POST','/api/auth/verify',{email:'del@example.com',code:r.data.dev_code});
  check('delete-test customer signed in',r.status===200,r.data);
  const delId=r.data.user.id;
  await del.req('POST','/api/saved',{vendor_id:2});
  const delOrd=await store.insert('order_intents',{vendor_id:2,customer_id:delId,customer_name:'Del',customer_phone:'03211234567',delivery_address:'House 1 Lahore',payment_method:'Cash on Delivery',items_json:'[]',items_total_pkr:1,delivery_fee_pkr:0,grand_total_pkr:1,status:'delivered'});
  await del.req('POST','/api/reviews',{vendor_id:2,order_id:delOrd.id,food:4,hygiene:4,value_rating:4,overall:4,comment:'to be deleted'});
  await anon.req('POST','/api/contact',{name:'Del',email:'del@example.com',subject:'hi',message:'delete me please'});
  await anon.req('POST','/api/newsletter',{email:'del@example.com'});
  await del.req('POST','/api/reports',{vendor_id:2,type:'other',message:'report by del'});
  // Customers cannot upload (no customer upload UI); seed an upload row
  // directly to prove delete-account still removes rows + blobs.
  r=await del.req('POST','/api/uploads',{kind:'gallery',content_base64:Buffer.from([0x89,0x50,0x4e,0x47]).toString('base64')});
  check('customer upload refused 403',r.status===403,r.data);
  const delUpload=await store.insert('uploads',{key:'gallery/'+delId+'/deltest',owner_id:delId,kind:'gallery',mime:'image/png',visibility:'public',size_bytes:9});
  blobs.set(delUpload.key,Buffer.from([1,2,3]));
  const delUploadKey=delUpload.key;
  const ordersBefore=store._data.order_intents.length;
  r=await del.req('POST','/api/auth/delete-account',{password:'deletepass123',confirm:'delete'});
  check('delete needs typed DELETE',r.status===400,r.data);
  r=await del.req('POST','/api/auth/delete-account',{password:'wrong-password',confirm:'DELETE'});
  check('delete wrong password 401, account kept',r.status===401&&!!store._data.users.find(u=>u.id===delId),r.data);
  r=await del.req('POST','/api/auth/delete-account',{password:'deletepass123',confirm:'DELETE'});
  check('delete-account ok + honest order note',r.status===200&&r.data.deleted===true&&/not auto-deleted/.test(r.data.note),r.data);
  check('user+sessions+saved+reviews gone',
    !store._data.users.find(u=>u.id===delId)
    &&!store._data.sessions.some(x=>x.user_id===delId)
    &&!store._data.saved_vendors.some(x=>x.user_id===delId)
    &&!store._data.reviews.some(x=>x.customer_id===delId));
  check('contact+newsletter for email gone',
    !store._data.contact_messages.some(x=>x.email==='del@example.com')
    &&!store._data.newsletter_subscribers.some(x=>x.email==='del@example.com'));
  check('uploads rows + blob bytes deleted',
    !store._data.uploads.some(x=>x.owner_id===delId)&&!blobs.has(delUploadKey));
  check('report anonymised, order intents untouched (unlinked)',
    store._data.listing_reports.every(x=>x.reporter_id!==delId)
    &&store._data.order_intents.length===ordersBefore);
  r=await del.req('GET','/api/auth/me');
  check('deleted session dead',r.data.user===null,r.data);
  r=await client(handler).req('POST','/api/auth/login',{email:'del@example.com',password:'deletepass123'});
  check('deleted account cannot sign in',r.status===401,r.data);
  // Manager self-delete refused (listing/payments attached)
  const mgr2=client(handler);
  r=await owner.req('POST','/api/admin/managers',{name:'Mgr2',email:'mgr2@example.com'});
  await mgr2.req('POST','/api/auth/manager-setup',{email:'mgr2@example.com',code:r.data.dev_code,password:'managerpass456'});
  r=await mgr2.req('POST','/api/auth/login',{email:'mgr2@example.com',password:'managerpass456'});
  r=await mgr2.req('POST','/api/auth/login-verify',{email:'mgr2@example.com',code:r.data.dev_code});
  await store.insert('certificates',{manager_id:r.data.user.id,vendor_id:null,cert_type:'Food Licence',certificate_number:'PFA-2',issuing_authority:'Punjab Food Authority',expires_at:'2028-12-31',file_path:'certificate/'+r.data.user.id+'/seed',status:'approved'});
  // v1.4.2 manager self-delete: listings unassigned + offline, staff
  // access removed, payments/certificates deleted, account gone.
  const mgr3=client(handler);
  r=await owner.req('POST','/api/admin/managers',{name:'Mgr3',email:'mgr3@example.com'});
  await mgr3.req('POST','/api/auth/manager-setup',{email:'mgr3@example.com',code:r.data.dev_code,password:'managerpass789'});
  r=await mgr3.req('POST','/api/auth/login',{email:'mgr3@example.com',password:'managerpass789'});
  r=await mgr3.req('POST','/api/auth/login-verify',{email:'mgr3@example.com',code:r.data.dev_code});
  const mgr3Id=r.data.user.id;
  await store.insert('certificates',{manager_id:mgr3Id,vendor_id:null,cert_type:'Food Licence',certificate_number:'PFA-3',issuing_authority:'Punjab Food Authority',expires_at:'2028-12-31',file_path:'certificate/'+mgr3Id+'/seed',status:'approved'});
  r=await mgr3.req('POST','/api/manager/vendors',{name:'Mgr3 Place',category:'Desi',city:'Peshawar',delivery_phone:'03001230001'});
  check('mgr3 vendor created',r.status===201,r.data);
  const mgr3Vid=r.data.id;
  await store.update('vendors',mgr3Vid,{status:'approved',approved_at:new Date(NOW).toISOString(),
    subscription_plan:'Premium',subscription_expires_at:'2027-06-01T00:00:00.000Z',delivery_enabled:1});
  const staffRow=await store.insert('users',{name:'Mgr3 Staff',email:'mgr3-staff@example.com',role:'staff',
    password_hash:'x',salt:'y',verified:1,status:'active'});
  await store.insert('staff_assignments',{staff_id:staffRow.id,vendor_id:mgr3Vid});
  await store.insert('payments',{manager_id:mgr3Id,vendor_id:mgr3Vid,plan:'Premium',amount_pkr:4500,
    method:'Bank Transfer',reference_text:'MGR3-REF',status:'approved'});
  await store.insert('certificates',{manager_id:mgr3Id,vendor_id:mgr3Vid,cert_type:'Food licence',status:'approved'});
  r=await anon.req('GET','/api/vendors');
  check('mgr3 listing public before delete',r.data.vendors.some(v=>v.id===mgr3Vid),r.data.vendors.map(v=>v.id));
  r=await mgr3.req('POST','/api/auth/delete-account',{password:'wrong-password',confirm:'DELETE'});
  check('manager delete wrong password 401, account+listing kept',r.status===401
    &&!!store._data.users.find(u=>u.id===mgr3Id)
    &&store._data.vendors.find(v=>v.id===mgr3Vid).manager_id===mgr3Id,r.data);
  r=await mgr3.req('POST','/api/auth/delete-account',{password:'managerpass789',confirm:'DELETE'});
  check('manager self-delete ok + unassigned count + honest note',r.status===200&&r.data.deleted===true
    &&r.data.listings_unassigned===1&&r.data.listings_offline===1&&/unassigned and taken offline/.test(r.data.note),r.data);
  const mgr3Vendor=store._data.vendors.find(v=>v.id===mgr3Vid);
  check('listing kept, unassigned, offline, ordering off',!!mgr3Vendor&&mgr3Vendor.manager_id===null
    &&mgr3Vendor.status==='suspended'&&Number(mgr3Vendor.open)===0&&Number(mgr3Vendor.delivery_enabled)===0,mgr3Vendor);
  check('manager account/sessions/payments/certificates/staff-access gone',
    !store._data.users.find(u=>u.id===mgr3Id)
    &&!store._data.sessions.some(x=>x.user_id===mgr3Id)
    &&!store._data.payments.some(x=>x.manager_id===mgr3Id)
    &&!store._data.certificates.some(x=>x.manager_id===mgr3Id)
    &&!store._data.staff_assignments.some(x=>x.vendor_id===mgr3Vid));
  r=await anon.req('GET','/api/vendors');
  check('unassigned listing no longer public',!r.data.vendors.some(v=>v.id===mgr3Vid),r.data.vendors.map(v=>v.id));
  r=await mgr3.req('GET','/api/auth/me');
  check('deleted manager session dead',r.data.user===null,r.data);
  check('owner notified of unassigned listing',store._data.notifications.some(n=>n.audience==='admin'&&n.type==='manager_deleted'));

  // v1.3.4 small-bug sweep regressions
  r=await anon.req('POST','/api/order-intents',{...orderBody,items:[{menu_item_id:2,qty:1},{menu_item_id:2,qty:1}]});
  check('duplicate order lines merged, totals right',r.status===201&&r.data.items_total_pkr===2400&&r.data.grand_total_pkr===2550,r.data);
  r=await anon.req('POST','/api/order-intents',{...orderBody,items:[null]});
  check('null order item is 400 not 500',r.status===400,r.data);
  r=await anon.req('POST','/api/reports',{vendor_id:2,menu_item_id:1,type:'wrong_price',message:'price is wrong here'});
  check('report menu item must belong to vendor',r.status===400,r.data);
  r=await cust.req('POST','/api/saved',{vendor_id:newVid});
  check('cannot save non-public vendor',r.status===404,r.data);
  r=await cust.req('POST','/api/reviews',{vendor_id:2,food:5,hygiene:5,value_rating:5,overall:5,comment:'short'});
  check('review comment 10+ enforced',r.status===400,r.data);
  r=await cust.req('POST','/api/reviews',{vendor_id:2,food:5,hygiene:5,value_rating:5,overall:5,delivery:9,comment:'long enough comment'});
  check('review delivery score range enforced',r.status===400,r.data);
  const liveReview=store._data.reviews.find(x=>x.status==='active');
  r=await cust.req('POST','/api/reviews/'+liveReview.id+'/flag',{reason:'spam'});
  check('flag own review refused 409',r.status===409,r.data);
  r=await anon.req('POST','/api/contact',{name:'A',email:'a@example.com',subject:'hi',message:'short'});
  check('contact message 10+ enforced',r.status===400,r.data);
  r=await anon.req('POST','/api/newsletter',{email:'unsub@example.com'});
  check('newsletter pending until emailed token confirms',r.status===201&&r.data.pending_confirmation===true
    &&store._data.newsletter_subscribers.find(x=>x.email==='unsub@example.com')?.status==='pending',r.data);
  const nlTok=r.data.dev_token;
  r=await anon.req('POST','/api/newsletter/confirm',{email:'unsub@example.com',token:'wrong'});
  check('newsletter wrong confirm token refused',r.status===400,r.data);
  r=await anon.req('POST','/api/newsletter/confirm',{email:'unsub@example.com',token:nlTok});
  check('newsletter confirm token subscribes',r.status===200
    &&store._data.newsletter_subscribers.find(x=>x.email==='unsub@example.com')?.status==='confirmed',r.data);
  r=await anon.req('DELETE','/api/newsletter',{email:'unsub@example.com'});
  check('newsletter unsubscribe without token only emails a link',r.status===200&&r.data.unsubscribed===false
    &&store._data.newsletter_subscribers.some(x=>x.email==='unsub@example.com'),r.data);
  r=await anon.req('POST','/api/newsletter/unsubscribe',{email:'unsub@example.com',token:r.data.dev_token});
  check('newsletter unsubscribe token works',r.status===200&&r.data.unsubscribed===true
    &&!store._data.newsletter_subscribers.some(x=>x.email==='unsub@example.com'),r.data);
  r=await anon.req('GET','/api/newsletter/status');
  check('v1482 guest newsletter status reveals nothing',r.status===200&&r.data.subscribed===false&&r.data.email===null,r.data);
  r=await cust.req('GET','/api/newsletter/status');
  check('v1482 account newsletter status starts unsubscribed',r.status===200&&r.data.subscribed===false&&r.data.email==='cust@example.com',r.data);
  r=await cust.req('POST','/api/newsletter',{email:'cust@example.com'});
  check('v1482 own account subscribes direct, button flips',r.status===201&&r.data.subscribed===true,r.data);
  r=await cust.req('GET','/api/newsletter/status');
  check('v1482 subscribed account status shows unsubscribe state',r.status===200&&r.data.subscribed===true,r.data);
  r=await cust.req('DELETE','/api/newsletter',{email:'cust@example.com'});
  check('v1482 own account unsubscribes direct',r.status===200&&r.data.unsubscribed===true,r.data);
  r=await cust.req('GET','/api/newsletter/status');
  check('v1482 after unsubscribe status back to subscribe',r.status===200&&r.data.subscribed===false,r.data);
  r=await anon.req('POST','/api/auth/register-customer',{name:'Long',email:'long@example.com',password:'x'.repeat(200)});
  check('over-long password refused',r.status===400,r.data);
  check('invalid clock times rejected',openNowInfo([{day_of_week:2,open_time:'25:99',close_time:'26:00',closed:0}],NOW).open_now===false);
  r=await mgr2.req('POST','/api/manager/vendors',{name:'Mgr2 Place',category:'Desi',city:'Peshawar',delivery_phone:'03001230000'});
  check('mgr2 vendor created',r.status===201,r.data);
  const mgr2Vid=r.data.id;
  r=await mgr2.req('PUT','/api/manager/vendors/'+mgr2Vid+'/hours',{hours:Array.from({length:7},()=>({day_of_week:1,open_time:'11:00',close_time:'23:00',closed:0}))});
  check('hours duplicate days rejected',r.status===400,r.data);
  r=await mgr2.req('PUT','/api/manager/vendors/'+mgr2Vid+'/hours',{hours:Array.from({length:7},(_,d)=>({day_of_week:d,open_time:'11:00',close_time:'25:99',closed:0}))});
  check('hours invalid close time rejected',r.status===400,r.data);
  r=await mgr2.req('PATCH','/api/manager/vendors/'+mgr2Vid,{city:''});
  check('vendor city cannot be blanked',r.status===400,r.data);
  r=await mgr2.req('POST','/api/manager/vendors/'+mgr2Vid+'/menu',{name:'Dish',price_pkr:100});
  const mgr2Item=r.data.id;
  r=await mgr2.req('PATCH','/api/manager/vendors/'+mgr2Vid+'/menu',{menu_item_id:mgr2Item,name:'  '});
  check('menu name cannot be blanked',r.status===400,r.data);
  r=await mgr2.req('POST','/api/uploads',{kind:'proof',content_base64:'!!!not-base64!!!'});
  check('invalid base64 upload rejected',r.status===400,r.data);
  r=await owner.req('POST','/api/admin/vendors/'+mgr2Vid+'/reject',{});
  check('admin reject needs reason',r.status===400,r.data);
  await owner.req('POST',`/api/admin/users/${mgrId}/activate`,{});
  await store.update('vendors',1,{manager_id:mgrId,delivery_phone:'03001234567'});
  r=await owner.req('POST','/api/admin/vendors/1/mark-real',{});
  check('mark-real blocked while name says SAMPLE',r.status===409&&/SAMPLE/.test(r.data.error),r.data);
  await store.update('vendors',1,{manager_id:null,delivery_phone:''});
  // v1.4.11 guided Mark-as-real: seeded SAMPLE has no manager/phone and a
  // SAMPLE name; one call with real name+manager+phone+reason must flip it.
  r=await owner.req('POST','/api/admin/vendors/3/mark-real',{name:'Burns Road Nihari',manager_id:mgrId,delivery_phone:'03007654321'});
  check('v1411 mark-real needs verification reason',r.status===400,r.data);
  r=await owner.req('POST','/api/admin/vendors/3/mark-real',{name:'SAMPLE Nihari',manager_id:mgrId,delivery_phone:'03007654321',reason:'visited and verified'});
  check('v1411 mark-real rejects SAMPLE name clearly',r.status===409&&/real restaurant name/.test(r.data.error),r.data);
  r=await owner.req('POST','/api/admin/vendors/3/mark-real',{name:'Burns Road Nihari',manager_id:mgrId,delivery_phone:'03007654321',reason:'visited, phone and prices verified'});
  check('v1411 mark-real flips sample in one step',r.status===200&&r.data.is_sample===false&&r.data.is_demo===false&&r.data.slug==='burns-road-nihari'&&r.data.is_public===false&&/active plan/.test(r.data.next_step),r.data);
  check('v1411 mark-real stored real fields + menu de-sampled',
    (await store.get('vendors',3)).is_demo===0&&(await store.get('vendors',3)).manager_id===mgrId
    &&(await store.get('menu_items',4)).name==='Beef Nihari');
  r=await owner.req('GET','/api/admin/vendors');
  const admReal=r.data.vendors.find(v=>v.id===3);
  check('v1411 admin list shows real not sample',admReal&&admReal.is_sample===false&&admReal.is_demo===false&&admReal.delivery_phone==='03007654321',admReal);
  r=await anon.req('GET','/api/vendors?q=Burns%20Road%20Nihari');
  check('v1411 converted real hidden until active plan',!r.data.vendors.some(v=>v.id===3),r.data);

  // v1.3.4 admin bootstrap: token setup, DB hash first, disabled after,
  // admin creates/deletes dashboard accounts, no Brevo needed.
  {
    const st=seedStore();
    // pre-existing old test accounts + one real manager that must survive
    st._data.users.push(
      {id:50,name:'TEST Manager',email:'test-manager@example.com',role:'manager',password_hash:'x',salt:'y',verified:1,status:'active'},
      {id:51,name:'Old Staff',email:'staff@test.example.org',role:'staff',password_hash:'x',salt:'y',verified:1,status:'active'},
      {id:52,name:'Real Manager',email:'real@restaurant.pk',role:'manager',password_hash:'x',salt:'y',verified:1,status:'active'});
    const env4={ADMIN_EMAIL:'boss@zaiqa.pk',ADMIN_NAME:'Hashir',ADMIN_PASSWORD:'env-fallback-pass-123',
      ADMIN_SETUP_TOKEN:'t'.repeat(40),NODE_ENV:'production'};
    const h4=createHandler({store:st,env:env4,now:()=>NOW});
    const anon4=client(h4), boss=client(h4);
    r=await anon4.req('GET','/health');
    check('setup state not leaked in public health',r.data.ok===true&&!('admin_setup_available' in r.data)&&!('admin_configured' in r.data),r.data);
    r=await anon4.req('POST','/api/admin/accounts/delete-test',{confirm:'DELETE TEST ACCOUNTS'});
    check('delete-test admin-only (guest 401)',r.status===401&&r.data.code==='sign_in_required',r.data);
    r=await anon4.req('POST','/api/auth/admin-setup',{email:'boss@zaiqa.pk',token:'wrong',password:'chosen-admin-pass-1'});
    check('setup wrong token 401',r.status===401,r.data);
    r=await anon4.req('POST','/api/auth/admin-setup',{email:'boss@zaiqa.pk',token:'t'.repeat(40),password:'short12'});
    check('setup rejects under-8 password',r.status===400&&/8-128/.test(r.data.error),r.data);
    r=await boss.req('POST','/api/auth/admin-setup',{email:'boss@zaiqa.pk',token:'t'.repeat(40),password:'short123'});
    check('setup accepts 8-char chosen password + session',r.status===200&&r.data.user.role==='owner'&&!!r.data.csrf_token,r.data);
    r=await boss.req('GET','/health');
    check('owner health shows setup disabled after set',r.data.admin_setup_available===false&&r.data.admin_configured===true,r.data);
    r=await anon4.req('POST','/api/auth/admin-setup',{email:'boss@zaiqa.pk',token:'t'.repeat(40),password:'another-admin-pass-1'});
    check('setup second time 410 disabled',r.status===410,r.data);
    r=await client(h4).req('POST','/api/auth/login',{email:'boss@zaiqa.pk',password:'env-fallback-pass-123'});
    check('env password no longer works after setup (DB first)',r.status===401,r.data);
    r=await client(h4).req('POST','/api/auth/login',{email:'boss@zaiqa.pk',password:'short123'});
    check('chosen 8-char DB password logs in without Brevo OTP',r.status===200&&r.data.user.role==='owner',r.data);
    r=await boss.req('POST','/api/admin/accounts/delete-test',{confirm:'nope'});
    check('delete-test needs typed confirm',r.status===400,r.data);
    r=await boss.req('POST','/api/admin/accounts/delete-test',{confirm:'DELETE TEST ACCOUNTS'});
    check('delete old test manager+staff only',r.status===200&&r.data.deleted===2&&r.data.counts.manager===1&&r.data.counts.staff===1,r.data);
    check('real manager survives test cleanup',st._data.users.some(u=>u.email==='real@restaurant.pk'));
    for(const [role,email] of [['manager','new-manager@restaurant.pk'],['staff','new-staff@restaurant.pk'],['customer','new-customer@gmail.com']]){
      r=await boss.req('POST','/api/admin/accounts',{role,name:'New '+role,email,password:'dashboard-pass-123',vendor_id:role==='customer'?null:2});
      check('admin creates '+role+' verified',r.status===201&&r.data.user.role===role&&r.data.user.verified===true,r.data);
      r=await client(h4).req('POST','/api/auth/login',{email,password:'dashboard-pass-123'});
      check(role+' dashboard login works',r.status===200&&r.data.user.role===role,r.data);
    }
    check('staff assigned + manager assigned vendor',st._data.staff_assignments.length===1
      &&st._data.vendors.find(v=>v.id===2).manager_id!==10);
    const staffId=st._data.users.find(u=>u.email==='new-staff@restaurant.pk').id;
    r=await boss.req('POST','/api/admin/vendors/1/assign-staff',{staff_id:staffId});
    check('admin assigns existing staff to vendor',r.status===200&&st._data.staff_assignments.some(a=>Number(a.staff_id)===Number(staffId)&&Number(a.vendor_id)===1),r.data);
    r=await boss.req('POST','/api/admin/vendors/1/assign-staff',{staff_id:staffId});
    check('assign staff idempotent no duplicate',r.status===200&&st._data.staff_assignments.filter(a=>Number(a.staff_id)===Number(staffId)&&Number(a.vendor_id)===1).length===1,r.data);
    r=await boss.req('POST','/api/admin/vendors/1/assign-staff',{staff_id:52});
    check('assign staff rejects non-staff',r.status===400,r.data);
    r=await anon4.req('POST','/api/admin/vendors/1/assign-staff',{staff_id:staffId});
    check('assign staff admin-only (guest 401)',r.status===401&&r.data.code==='sign_in_required',r.data);
    r=await boss.req('POST','/api/admin/vendors/1/assign-staff',{staff_id:null});
    check('admin unassigns staff from vendor',r.status===200&&!st._data.staff_assignments.some(a=>Number(a.vendor_id)===1),r.data);
    const custId=st._data.users.find(u=>u.role==='customer').id;
    r=await boss.req('DELETE','/api/admin/users/'+custId,{confirm:'DELETE'});
    check('admin deletes single account',r.status===200&&!st._data.users.some(u=>u.id===custId),r.data);
    const ownerId=st._data.users.find(u=>u.role==='owner').id;
    r=await boss.req('DELETE','/api/admin/users/'+ownerId,{confirm:'DELETE'});
    check('owner cannot be deleted',r.status===409,r.data);
  }

  // ===== v1.4.4 full authentic chain =====
  {
    r=await owner.req('POST','/api/admin/plans',{name:'ChainPlan',days:30,price_pkr:2000,description:'chain',published:false});
    check('v144 admin creates draft plan',r.status===201,r.data);
    const chainPlanId=r.data.id;
    r=await anon.req('GET','/api/plans');
    check('v144 draft plan not public/buyable list',!r.data.plans.some(x=>x.name==='ChainPlan'),r.data);
    r=await owner.req('PATCH','/api/admin/plans/'+chainPlanId,{published:true,description:'chain live'});
    check('v144 admin publishes plan',r.status===200,r.data);
    // v1.4.31 admin creates manager with NO password: setup code emailed,
    // manager sets own password, then signs in.
    r=await owner.req('POST','/api/admin/accounts',{role:'manager',name:'Invite Mgr',email:'invite-mgr@restaurant.pk'});
    check('v1431 admin create manager no password setup code',r.status===201&&r.data.setup_pending===true&&!!r.data.dev_code,r.data);
    const inviteCode=r.data.dev_code; const im=client(handler);
    r=await im.req('POST','/api/auth/manager-setup',{email:'invite-mgr@restaurant.pk',code:inviteCode,password:'invite-manager-123'});
    check('v1431 invited manager sets own password',r.status===200,r.data);
    r=await im.req('POST','/api/auth/login',{email:'invite-mgr@restaurant.pk',password:'invite-manager-123'});
    r=await im.req('POST','/api/auth/login-verify',{email:'invite-mgr@restaurant.pk',code:r.data.dev_code});
    check('v1431 invited manager signs in',r.status===200&&r.data.user.role==='manager',r.data);
    const cm=client(handler);
    r=await owner.req('POST','/api/admin/accounts',{role:'manager',name:'Chain Mgr',email:'chain-mgr@restaurant.pk',password:'chainmanager123'});
    check('v144 admin hires manager',r.status===201,r.data); const cmId=r.data.id;
    r=await cm.req('POST','/api/auth/login',{email:'chain-mgr@restaurant.pk',password:'chainmanager123'});
    r=await cm.req('POST','/api/auth/login-verify',{email:'chain-mgr@restaurant.pk',code:r.data.dev_code});
    check('v144 chain manager signed in',r.status===200,r.data);
    await owner.req('POST','/api/admin/locations',{name:'Gujranwala',published:true});
    r=await cm.req('POST','/api/manager/certificates',{...CERT,cert_type:'Food Licence'});
    r=await owner.req('POST','/api/admin/certificates/'+r.data.id+'/approve',{});
    check('v1445 chain certificate approved before dashboard',r.status===200,r.data);
    r=await cm.req('POST','/api/manager/vendors',{name:'Chain Foods',category:'Desi',city:'Gujranwala',delivery_phone:'03001234568',delivery_enabled:true,delivery_fee_pkr:100});
    check('v144 manager submits restaurant pending',r.status===201&&r.data.status==='pending',r.data);
    const cvId=r.data.id;
    r=await cm.req('POST','/api/manager/vendors/'+cvId+'/menu',{name:'Chain Karahi',price_pkr:1000});
    const cmItem=r.data.id; check('v144 manager adds menu',r.status===201,r.data);
    r=await anon.req('GET','/api/vendors?q=Chain%20Foods');
    check('v144 pending+no plan not public',!r.data.vendors.some(v=>v.id===cvId));
    r=await cm.req('POST','/api/manager/payments',{vendor_id:cvId,plan:'ChainPlan',method:'JazzCash',reference_text:'CHAIN-REF-1',note:'sent from my JazzCash'});
    check('v144 manager pays manual ref snapshot days',r.status===201&&r.data.plan_days===30&&r.data.amount_pkr===2000,r.data);
    const cpay=r.data.id;
    r=await owner.req('POST','/api/admin/vendors/'+cvId+'/approve',{});
    check('v144 admin approves vendor',r.status===200,r.data);
    r=await anon.req('GET','/api/vendors?q=Chain%20Foods');
    check('v144 approved but unpaid plan still not public',!r.data.vendors.some(v=>v.id===cvId));
    r=await owner.req('POST','/api/admin/payments/'+cpay+'/reject',{});
    check('v144 payment reject needs reason',r.status===400,r.data);
    r=await owner.req('POST','/api/admin/payments/'+cpay+'/approve',{});
    check('v144 admin verifies payment',r.status===200,r.data);
    const cv=store._data.vendors.find(v=>v.id===cvId);
    check('v144 plan start+end dates set',!!cv.subscription_started_at&&new Date(cv.subscription_expires_at)>new Date(cv.subscription_started_at),cv);
    r=await anon.req('GET','/api/vendors?q=Chain%20Foods');
    check('v144 approved+active plan public',r.data.vendors.some(v=>v.id===cvId),r.data.vendors.map(v=>v.id));
    // staff for chain vendor
    r=await cm.req('POST','/api/manager/staff',{vendor_id:cvId,name:'Chain Staff',email:'chain-staff@restaurant.pk'});
    check('v144 manager adds staff',r.status===201,r.data);
    const cs=client(handler);
    r=await cs.req('POST','/api/auth/manager-setup',{email:'chain-staff@restaurant.pk',code:r.data.dev_code,password:'chainstaff123'});
    r=await cs.req('POST','/api/auth/login',{email:'chain-staff@restaurant.pk',password:'chainstaff123'});
    r=await cs.req('POST','/api/auth/login-verify',{email:'chain-staff@restaurant.pk',code:r.data.dev_code});
    check('v144 staff signed in',r.status===200&&r.data.user.role==='staff',r.data);
    r=await cs.req('PATCH','/api/manager/vendors/'+cvId,{city:'Hacked'});
    check('v144 staff cannot edit details',r.status===403,r.data);
    r=await cs.req('POST','/api/manager/vendors/'+cvId+'/menu',{name:'Hack',price_pkr:1});
    check('v144 staff cannot add menu',r.status===403,r.data);
    r=await cs.req('POST','/api/manager/payments',{vendor_id:cvId,plan:'ChainPlan',method:'JazzCash',reference_text:'STAFF-PAY'});
    check('v144 staff cannot pay plan (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);
    // customer order (cust signed in) - vendor open? hours default 11-23, NOW 20:00 PKT open
    r=await cust.req('POST','/api/order-intents',{vendor_id:cvId,customer_name:'Cust',customer_phone:'03211234567',delivery_address:'House 9 Street 1 Gujranwala',payment_method:'Cash on Delivery',items:[{menu_item_id:cmItem,qty:1}]});
    check('v144 customer order recorded + tracking code',r.status===201&&!!r.data.tracking_code&&r.data.reference==='ZQ-'+r.data.id,r.data);
    const coId=r.data.id, trackCode=r.data.tracking_code;
    r=await anon.req('POST','/api/order-track',{reference:'ZQ-'+coId,customer_phone:'03211234567',tracking_code:'WRONG'});
    check('v144 guest track wrong code 404',r.status===404,r.data);
    r=await anon.req('POST','/api/order-track',{reference:'ZQ-'+coId,tracking_code:trackCode});
    check('v1452 guest track code-only ok status, no personal details',
      r.status===200&&r.data.status==='sent_to_whatsapp'
      &&!('customer_name' in r.data)&&!('customer_phone' in r.data)&&!('delivery_address' in r.data)
      &&!('items' in r.data)&&!('grand_total_pkr' in r.data)&&!('payment_method' in r.data)
      &&Object.keys(r.data).sort().join(',')==='reference,status,status_label,status_updated_at,vendor_name',r.data);
    r=await anon.req('POST','/api/order-track',{reference:'ZQ-'+coId,customer_phone:'03211234567'});
    check('v1452 phone alone cannot track (code required)',r.status===404,r.data);
    r=await anon.req('GET','/api/account/orders');
    check('v1452 signed-in orders private: guest 401',r.status===401,r.data);
    r=await cust.req('POST','/api/reviews',{vendor_id:cvId,order_id:coId,food:5,hygiene:5,value_rating:5,overall:5,comment:'too early review'});
    check('v144 review before delivered blocked',r.status===409,r.data);
    r=await cm.req('PATCH','/api/manager/order-intents/'+coId,{status:'delivered'});
    check('v144 order cannot skip states',r.status===409,r.data);
    r=await mgr2.req('PATCH','/api/manager/order-intents/'+coId,{status:'confirmed'});
    check('v144 other manager cannot touch order',r.status===404||r.status===403,r.data);
    for(const st of ['confirmed','preparing','on_the_way']){
      r=await cs.req('PATCH','/api/manager/order-intents/'+coId,{status:st});
      check('v144 staff order -> '+st,r.status===200&&r.data.status===st,r.data);
    }
    r=await cust.req('GET','/api/account/orders');
    check('v144 customer sees status on_the_way',r.data.orders.some(o=>o.id===coId&&o.status==='on_the_way'),r.data.orders);
    r=await cm.req('PATCH','/api/manager/order-intents/'+coId,{status:'delivered'});
    check('v144 manager marks delivered',r.status===200,r.data);
    // feedback with photo
    const pngB=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]).toString('base64');
    r=await cust.req('POST','/api/uploads',{kind:'review',content_base64:pngB});
    check('v144 customer uploads food photo',r.status===201,r.data);
    const photoKey=r.data.key;
    r=await cust.req('POST','/api/reviews',{vendor_id:cvId,order_id:coId,food:5,hygiene:5,value_rating:4,overall:5,comment:'Delivered hot and tasty',photo_key:photoKey});
    check('v144 delivered review + photo pending',r.status===201&&r.data.photo_status==='pending',r.data);
    const crev=r.data.id;
    r=await anon.req('GET','/api/vendors/'+cvId);
    check('v144 photo hidden before moderation, review verified',r.data.vendor.reviews.some(x=>x.id===crev&&x.verified_order&&!x.photo_url),r.data.vendor.reviews);
    r=await cust.req('POST','/api/admin/reviews/'+crev+'/photo-approve',{});
    check('v144 customer cannot use admin (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);
    r=await owner.req('POST','/api/admin/reviews/'+crev+'/photo-approve',{});
    check('v144 admin approves food photo',r.status===200,r.data);
    r=await anon.req('GET','/api/vendors/'+cvId);
    check('v144 photo public after moderation',r.data.vendor.reviews.some(x=>x.id===crev&&!!x.photo_url),r.data.vendor.reviews);
    r=await anon.req('GET','/api/uploads?key='+encodeURIComponent(photoKey));
    check('review photo fetchable by anon after approve (visibility flipped)',r.status===200,r.status);
    r=await cust.req('POST','/api/reviews',{vendor_id:cvId,order_id:coId,food:5,hygiene:5,value_rating:5,overall:5,comment:'second review same order'});
    check('v144 one review per order',r.status===409,r.data);
    // expired plan not public / order blocked
    await store.update('vendors',cvId,{subscription_expires_at:'2026-01-01T00:00:00.000Z'});
    r=await anon.req('GET','/api/vendors?q=Chain%20Foods');
    check('v144 expired plan not public',!r.data.vendors.some(v=>v.id===cvId));
    r=await anon.req('POST','/api/order-intents',{vendor_id:cvId,customer_name:'A',customer_phone:'03211234567',delivery_address:'House 9 Street 1 Gujranwala',payment_method:'Cash on Delivery',items:[{menu_item_id:cmItem,qty:1}]});
    check('v144 expired plan order blocked',r.status===404,r.data);
    await store.update('vendors',cvId,{subscription_expires_at:'2027-06-01T00:00:00.000Z'});
    // ===== v1.4.5 admin Assign plan (Vendors) =====
    r=await cust.req('POST','/api/admin/vendors/'+cvId+'/assign-plan',{plan_id:chainPlanId,reason:'payment verified in bank'});
    check('v145 customer cannot assign plan (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);
    r=await owner.req('POST','/api/admin/vendors/'+cvId+'/assign-plan',{plan_id:chainPlanId});
    check('v145 assign plan needs audited reason',r.status===400,r.data);
    r=await owner.req('POST','/api/admin/vendors/1/assign-plan',{plan_id:chainPlanId,reason:'payment verified in bank'});
    check('v145 SAMPLE needs no plan (public exception)',r.status===409&&/SAMPLE/.test(r.data.error),r.data);
    const expBefore=store._data.vendors.find(v=>v.id===cvId).subscription_expires_at;
    r=await owner.req('POST','/api/admin/vendors/'+cvId+'/assign-plan',{plan_id:chainPlanId,reason:'payment verified in bank'});
    check('v145 admin assigns published plan, dates+public returned',r.status===200&&r.data.plan==='ChainPlan'&&r.data.days===30&&r.data.is_public===true&&new Date(r.data.subscription_expires_at)>new Date(expBefore),r.data);
    check('v145 assign plan audited with reason',store._data.audit_log.some(a=>a.action==='vendor_assign-plan'&&/ChainPlan/.test(a.details)&&/payment verified in bank/.test(a.details)));
    r=await owner.req('POST','/api/admin/plans',{name:'DraftOnly',days:10,price_pkr:100,published:false});
    const draftId=r.data.id;
    r=await owner.req('POST','/api/admin/vendors/'+cvId+'/assign-plan',{plan_id:draftId,reason:'payment verified in bank'});
    check('v145 unpublished plan cannot be assigned',r.status===409,r.data);
    r=await owner.req('GET','/api/admin/vendors');
    const admSample=r.data.vendors.find(v=>v.id===1), admChain=r.data.vendors.find(v=>v.id===cvId);
    check('v145 admin vendors sample public exception + real public',admSample.is_sample&&admSample.is_public===true&&admChain.is_public===true&&admChain.subscription_plan==='ChainPlan',{admSample,admChain});
    // sensitive change needs approval
    r=await cm.req('PATCH','/api/manager/vendors/'+cvId,{delivery_phone:'03009998887'});
    check('v144 sensitive phone -> approval request, not live',r.status===200&&!!r.data.update_request_id&&store._data.vendors.find(v=>v.id===cvId).delivery_phone==='03001234568',r.data);
    // remove manager authentically
    r=await owner.req('DELETE','/api/admin/users/'+cmId,{confirm:'nope'});
    check('v144 remove manager needs DELETE confirm',r.status===400,r.data);
    r=await owner.req('DELETE','/api/admin/users/'+cmId,{confirm:'DELETE',reason:'left the restaurant'});
    check('v144 admin removes manager, listing offline kept',r.status===200&&r.data.listings_unassigned===1,r.data);
    r=await cm.req('GET','/api/auth/me');
    check('v144 removed manager session dead',r.data.user===null,r.data);
    r=await client(handler).req('POST','/api/auth/login',{email:'chain-mgr@restaurant.pk',password:'chainmanager123'});
    check('v144 removed manager cannot sign in',r.status===401,r.data);
    check('v144 audit log has removal+order+payment',store._data.audit_log.some(a=>a.action==='account_deleted')&&store._data.audit_log.some(a=>a.action==='order_status'));
    r=await anon.req('GET','/api/vendors?q=Chain%20Foods');
    check('v144 listing offline after manager removal',!r.data.vendors.some(v=>v.id===cvId));
  }


  // Fail-closed: no Brevo + no dev codes -> registration paused, no account
  const store2=seedStore();
  const h2=createHandler({store:store2,env:{NODE_ENV:'production'},now:()=>NOW});
  const c2=client(h2);
  r=await c2.req('GET','/health');
  check('fail-closed public health minimal, email codes unavailable',r.data.ok===true&&r.data.email_codes_available===false&&!('admin_configured' in r.data)&&!('db_configured' in r.data)&&!('local_dev_codes' in r.data),r.data);
  const hDb=createHandler({store:{list:async()=>{const e=new Error('relation "vendors" does not exist');e.code='42P01';throw e;},
    find:async()=>null},env:{NODE_ENV:'production'},now:()=>NOW});
  r=await client(hDb).req('GET','/api/vendors');
  check('unmigrated DB is clean honest 503, not 500',r.status===503&&/temporarily unavailable/.test(r.data.error),r.data);
  r=await c2.req('POST','/api/auth/register-customer',{name:'X',email:'x@example.com',password:'password123'});
  check('no-email registration 503',r.status===503,r.data);
  r=await c2.req('POST','/api/auth/forgot-password',{email:'x@example.com'});
  check('no-email forgot-password clean honest 503',r.status===503&&/paused right now/.test(r.data.error),r.data);
  check('no account created fail-closed',store2._data.users.length===0);
  r=await c2.req('POST','/api/auth/login',{email:'owner@example.com',password:OWNER_PW});
  check('no env owner cannot sign in',r.status===401,r.data);
  // LOCAL_DEV_CODES ignored in production
  const h3=createHandler({store:seedStore(),env:{NODE_ENV:'production',LOCAL_DEV_CODES:'1'},now:()=>NOW});
  r=await client(h3).req('POST','/api/auth/register-customer',{name:'Y',email:'y@example.com',password:'password123'});
  check('dev codes ignored in production',r.status===503,r.data);
}


// ===== v1.4.19 P1 fixes =====
async function v1419Tests(){
  const store=seedStore();
  let clock=NOW;
  const env={ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'};
  const blobs=new Map();
  const handler=createHandler({store,env,now:()=>clock,
    sendEmail:async()=>{},
    blobStore:async()=>({set:async(k,v)=>blobs.set(k,v),get:async(k)=>blobs.get(k)||null,delete:async(k)=>blobs.delete(k)})});
  const anon=client(handler);
  const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]).toString('base64');
  const loginAs=async(c,email,pw)=>{
    let r=await c.req('POST','/api/auth/login',{email,password:pw});
    if(r.data&&r.data.needs_login_code) r=await c.req('POST','/api/auth/login-verify',{email,code:r.data.dev_code});
    return r;
  };
  let owner=client(handler);
  let r=await loginAs(owner,'owner@example.com',OWNER_PW);
  check('v1419 owner login',r.status===200,r.data);

  // --- null / array / scalar bodies are 400, never 500 ---
  for(const bad of ['null','[1,2]','"x"','42']){
    const res=await handler(new Request('https://example.test/api/contact',{method:'POST',
      headers:{'Content-Type':'application/json','x-nf-client-connection-ip':'10.9.0.1'},body:bad}));
    check('v1419 non-object body '+bad+' is 400',res.status===400,res.status);
  }
  r=await anon.req('POST','/api/order-intents',null);
  check('v1419 null order body 400 not 500',r.status===400,r.data);

  // --- plan clock pause until approved ---
  let mgr=client(handler);
  r=await mgr.req('POST','/api/auth/register-manager',{name:'Clock Mgr',email:'clock@example.com',password:'clockpass123',...CERT});
  r=await mgr.req('POST','/api/auth/verify',{email:'clock@example.com',code:r.data.dev_code});
  check('v1419 clock manager verified',r.status===200&&r.data.user.home==='#/manager-pending',r.data);
  const clockCert0=(await store.list('certificates',{manager_id:(await store.find('users',{email:'clock@example.com'})).id}))[0];
  r=await owner.req('POST','/api/admin/certificates/'+clockCert0.id+'/approve',{});
  check('v1445 clock certificate approved unlocks dashboard',r.status===200,r.data);
  r=await mgr.req('POST','/api/manager/vendors',{name:'Clock Karahi',category:'Karahi',city:'Lahore',
    delivery_phone:'03005556667',delivery_enabled:true});
  const cv=r.data.id;
  check('v1419 pending vendor created',r.status===201&&!!cv,r.data);
  r=await mgr.req('POST','/api/manager/payments',{vendor_id:cv,plan:'Basic',method:'JazzCash',reference_text:'CLOCK-REF-1'});
  const payId=r.data.id;
  check('v1419 payment note says clock starts on approval',r.status===201&&/clock starts only when/.test(r.data.note||''),r.data);
  r=await owner.req('POST','/api/admin/payments/'+payId+'/approve',{});
  check('v1419 payment approved but clock not started',r.status===200&&r.data.clock_started===false&&r.data.subscription_pending_days===30,r.data);
  let vrow=await store.get('vendors',cv);
  check('v1419 days banked, no expiry ticking',Number(vrow.subscription_pending_days)===30&&!vrow.subscription_expires_at,vrow);
  clock=NOW+10*86400_000; // 10 days waiting for approval (sessions expire: sign in again)
  owner=client(handler); await loginAs(owner,'owner@example.com',OWNER_PW);
  mgr=client(handler); await loginAs(mgr,'clock@example.com','clockpass123');
  r=await owner.req('POST','/api/admin/vendors/'+cv+'/approve',{});
  check('v1419 vendor approve ok',r.status===200,r.data);
  vrow=await store.get('vendors',cv);
  check('v1419 full 30 days from approval, none lost waiting',
    Number(vrow.subscription_pending_days)===0&&
    new Date(vrow.subscription_expires_at).getTime()===clock+30*86400_000&&
    new Date(vrow.subscription_started_at).getTime()===clock,vrow);
  r=await anon.req('GET','/api/vendors?q=Clock');
  check('v1419 approved+banked plan goes public',r.data.vendors.some(v=>v.id===cv),r.data);
  // assign-plan on pending vendor banks too
  r=await mgr.req('POST','/api/manager/vendors',{name:'Clock Two',category:'Desi',city:'Lahore',delivery_phone:'03005556668'});
  const cv2=r.data.id;
  r=await owner.req('POST','/api/admin/vendors/'+cv2+'/assign-plan',{plan:'Basic',reason:'payment verified in bank'});
  check('v1444 assign-plan blocked, second restaurant needs own certificate',r.status===409&&r.data.code==='food_certificate_required',r.data);
  r=await mgr.req('POST','/api/manager/certificates',{vendor_id:cv2,...CERT,cert_type:'Food Licence',certificate_number:'PFA-2026-3000'});
  r=await owner.req('POST','/api/admin/certificates/'+r.data.id+'/approve',{});
  check('v1444 second restaurant certificate approved',r.status===200,r.data);
  r=await owner.req('POST','/api/admin/vendors/'+cv2+'/assign-plan',{plan:'Basic',reason:'payment verified in bank'});
  check('v1419 assign-plan pending banks days',r.status===200&&r.data.clock_started===false&&r.data.subscription_pending_days===30&&!r.data.subscription_expires_at,r.data);
  // legacy: clock already ran before first approval -> shifted on approve
  await store.update('vendors',cv2,{subscription_started_at:new Date(clock-20*86400_000).toISOString(),
    subscription_expires_at:new Date(clock+10*86400_000).toISOString(),subscription_pending_days:0});
  r=await owner.req('POST','/api/admin/vendors/'+cv2+'/approve',{});
  vrow=await store.get('vendors',cv2);
  check('v1419 pre-approval clock shifted, full duration restored',
    new Date(vrow.subscription_expires_at).getTime()===clock+30*86400_000,vrow);

  // --- staff list / revoke ---
  r=await mgr.req('POST','/api/manager/staff',{vendor_id:cv,name:'Clock Staff',email:'clockstaff@example.com'});
  const staffCode=r.data.dev_code, staffId=r.data.id;
  check('v1419 staff invited',r.status===201&&!!staffCode,r.data);
  r=await mgr.req('GET','/api/manager/staff?vendor_id='+cv);
  check('v1419 staff list shows pending setup',r.status===200&&r.data.staff.length===1&&r.data.staff[0].setup_pending===true,r.data);
  // setup code protection: plain verify must not session an invited account
  const st=client(handler);
  r=await st.req('POST','/api/auth/verify',{email:'clockstaff@example.com',code:staffCode});
  check('v1419 invited staff verify refused, setup form required',r.status===403&&/setup form/.test(r.data.error),r.data);
  r=await st.req('POST','/api/auth/login',{email:'clockstaff@example.com',password:'whatever123'});
  check('v1419 invited staff wrong-password login leaks nothing',r.status===401&&/invalid email or password/.test(r.data.error),r.data);
  r=await st.req('POST','/api/auth/manager-setup',{email:'clockstaff@example.com',code:staffCode,password:'staffpass123'});
  check('v1419 staff setup still works after refused verify',r.status===200,r.data);
  r=await loginAs(st,'clockstaff@example.com','staffpass123');
  check('v1419 staff login after setup',r.status===200&&r.data.user.role==='staff',r.data);
  r=await st.req('GET','/api/manager/vendors');
  check('v1419 staff sees assigned vendor',r.status===200&&r.data.vendors.some(v=>v.id===cv),r.data);
  // a customer cannot list/revoke staff
  const cust0=client(handler);
  r=await cust0.req('POST','/api/auth/register-customer',{name:'Nosy',email:'nosy@example.com',password:'nosypass123'});
  r=await cust0.req('POST','/api/auth/verify',{email:'nosy@example.com',code:r.data.dev_code});
  r=await cust0.req('GET','/api/manager/staff?vendor_id='+cv);
  check('v1419 customer cannot list staff (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);
  r=await cust0.req('DELETE','/api/manager/staff',{vendor_id:cv,staff_id:staffId});
  check('v1419 customer cannot revoke staff (403 wrong_role)',r.status===403&&r.data.code==='wrong_role',r.data);
  r=await mgr.req('DELETE','/api/manager/staff',{vendor_id:cv,staff_id:staffId});
  check('v1419 manager revokes staff, account suspended',r.status===200&&r.data.revoked===true&&r.data.account_suspended===true,r.data);
  r=await st.req('GET','/api/auth/me');
  check('v1419 revoked staff session dead',r.data.user===null,r.data);
  r=await client(handler).req('POST','/api/auth/login',{email:'clockstaff@example.com',password:'staffpass123'});
  check('v1419 revoked staff cannot sign in',r.status===403,r.data);
  r=await mgr.req('GET','/api/manager/staff?vendor_id='+cv);
  check('v1419 staff list empty after revoke',r.status===200&&r.data.staff.length===0,r.data);
  r=await mgr.req('DELETE','/api/manager/staff',{vendor_id:cv,staff_id:staffId});
  check('v1419 double revoke 404',r.status===404,r.data);

  // --- unverified verify/resend + setup resend ---
  const un=client(handler);
  r=await un.req('POST','/api/auth/register-customer',{name:'Un Ver',email:'unver@example.com',password:'unverpass123'});
  const firstCode=r.data.dev_code;
  r=await un.req('POST','/api/auth/register-customer',{name:'Un Ver',email:'unver@example.com',password:'unverpass123'});
  check('v1419 re-register unverified guides to verify form',r.status===409&&/unverified account/.test(r.data.error),r.data);
  r=await un.req('POST','/api/auth/login',{email:'unver@example.com',password:'unverpass123'});
  check('v1419 unverified login guides to code',r.status===403&&/not verified/.test(r.data.error),r.data);
  r=await un.req('POST','/api/auth/request-code',{email:'unver@example.com'});
  check('v1419 resend inside cooldown sends no new code',r.status===200&&!r.data.dev_code,r.data);
  clock+=61_000;
  r=await un.req('POST','/api/auth/request-code',{email:'unver@example.com'});
  check('v1419 resend after cooldown issues code',r.status===200&&!!r.data.dev_code&&r.data.dev_code!==firstCode,r.data);
  const secondCode=r.data.dev_code;
  r=await un.req('POST','/api/auth/verify',{email:'unver@example.com',code:firstCode});
  check('v1419 old code invalid after resend',r.status===400,r.data);
  r=await un.req('POST','/api/auth/verify',{email:'unver@example.com',code:secondCode});
  check('v1419 resent code verifies + session',r.status===200&&r.data.user.role==='customer',r.data);
  r=await un.req('POST','/api/auth/request-code',{email:'ghost@example.com'});
  check('v1419 request-code unknown email generic',r.status===200&&/If an unverified account/.test(r.data.note||''),r.data);
  // invited manager: setup resend works, verify blocked
  r=await owner.req('POST','/api/admin/managers',{name:'Invited Mgr',email:'invited@example.com'});
  check('v1419 admin invites manager',r.status===201,r.data);
  clock+=61_000;
  r=await anon.req('POST','/api/auth/request-code',{email:'invited@example.com'});
  check('v1419 setup code resend issues code',r.status===200&&!!r.data.dev_code,r.data);
  const inv=client(handler);
  r=await inv.req('POST','/api/auth/manager-setup',{email:'invited@example.com',code:r.data.dev_code,password:'invitedpass123'});
  check('v1419 invited manager activates with resent setup code',r.status===200,r.data);
  r=await inv.req('POST','/api/auth/manager-setup',{email:'invited@example.com',code:'123456',password:'invitedpass123'});
  check('v1419 setup cannot be reused after activation',r.status===400,r.data);

  // --- order idempotency + status honesty ---
  clock=NOW; // 20:00 PKT, vendor 2 open (18:00-02:00)
  const orderBody={vendor_id:2,customer_name:'Idem Buyer',customer_phone:'03211234567',
    delivery_address:'House 1 Street 2 Lahore',payment_method:'Cash on Delivery',
    items:[{menu_item_id:2,qty:1}],client_request_id:'req-abcdef-123456'};
  r=await anon.req('POST','/api/order-intents',orderBody);
  const firstOrder=r.data;
  check('v1419 order recorded not confirmed wording',r.status===201&&/not confirmed yet/.test(r.data.note)&&/waiting for the restaurant to confirm/.test(r.data.status_label),r.data);
  r=await anon.req('POST','/api/order-intents',orderBody);
  check('v1419 duplicate order returns original, no second row',
    r.status===200&&r.data.duplicate===true&&r.data.id===firstOrder.id&&r.data.tracking_code===null&&
    store._data.order_intents.filter(o=>o.customer_phone==='03211234567').length===1,r.data);
  r=await anon.req('POST','/api/order-intents',{...orderBody,customer_phone:'03219998887'});
  check('v1419 same request id other phone is a new order',r.status===201&&r.data.id!==firstOrder.id,r.data);
  r=await anon.req('POST','/api/order-intents',{...orderBody,client_request_id:'bad id!'});
  check('v1419 invalid client_request_id 400',r.status===400,r.data);
  r=await anon.req('POST','/api/order-track',{reference:firstOrder.reference,customer_phone:'03211234567',tracking_code:firstOrder.tracking_code});
  check('v1419 track status label honest',r.status===200&&/waiting for the restaurant to confirm/.test(r.data.status_label),r.data);

  // --- upload throttle + private pending gallery/review ---
  r=await mgr.req('POST','/api/uploads',{kind:'gallery',content_base64:png});
  const galKey=r.data.key;
  check('v1419 gallery upload pending visibility',r.status===201&&r.data.visibility==='pending',r.data);
  r=await anon.req('GET','/api/uploads?key='+encodeURIComponent(galKey));
  check('v1419 pending gallery photo not public',r.status===403,r.data);
  r=await mgr.req('GET','/api/uploads?key='+encodeURIComponent(galKey));
  check('v1419 pending gallery photo owner can view',r.status===200,r.status);
  r=await mgr.req('POST','/api/manager/vendors/'+cv+'/gallery',{url:'/api/uploads?key='+encodeURIComponent(galKey),caption:'front'});
  const galId=r.data.id;
  check('v1419 gallery submit with pending upload ok',r.status===201,r.data);
  r=await owner.req('POST','/api/admin/gallery/'+galId+'/approve',{});
  check('v1419 gallery approve ok',r.status===200,r.data);
  r=await anon.req('GET','/api/uploads?key='+encodeURIComponent(galKey));
  check('v1419 approved gallery photo becomes public',r.status===200,r.status);
  // per-user upload cap (seed 30 recent uploads for manager)
  const mgrRow=await store.find('users',{email:'clock@example.com'});
  for(let i=0;i<30;i++) await store.insert('uploads',{key:'menu/'+mgrRow.id+'/seed'+i,owner_id:mgrRow.id,
    kind:'menu',mime:'image/png',visibility:'public',size_bytes:8});
  r=await mgr.req('POST','/api/uploads',{kind:'menu',content_base64:png});
  check('v1419 upload hourly cap 429',r.status===429,r.data);

  // --- certificates public badge + admin/manager views ---
  r=await mgr.req('POST','/api/manager/certificates',{vendor_id:cv,cert_type:'Food Licence',certificate_number:'PFA-2026-2000',issuing_authority:'Punjab Food Authority',certificate_expires_at:'2028-12-31',certificate_file_base64:CERT_PNG});
  const certId=r.data.id;
  check('v1419 certificate pending',r.status===201,r.data);
  r=await anon.req('GET','/api/vendors/'+cv);
  check('v1419 pending certificate not public (only earlier approved registration cert shows)',r.status===200&&(r.data.vendor.certificates||[]).length===1&&!r.data.vendor.certificates.some(c=>c.id===certId),r.data.vendor&&r.data.vendor.certificates);
  r=await owner.req('GET','/api/admin/certificates');
  const admCert=r.data.certificates.find(c=>c.id===certId);
  check('v1419 admin certificate view joined',!!admCert&&admCert.vendor_name==='Clock Karahi'&&admCert.manager_email==='clock@example.com',admCert);
  r=await owner.req('POST','/api/admin/certificates/'+certId+'/reject',{});
  check('v1419 certificate reject needs reason',r.status===400,r.data);
  r=await owner.req('POST','/api/admin/certificates/'+certId+'/approve',{});
  check('v1419 certificate approve',r.status===200,r.data);
  r=await anon.req('GET','/api/vendors/'+cv);
  check('v1419 approved certificate public badge, no file link',
    r.data.vendor.certificates.length===2&&r.data.vendor.certificates[0].cert_type==='Food Licence'&&
    !('file_path' in r.data.vendor.certificates[0])&&!('file_url' in r.data.vendor.certificates[0]),r.data.vendor.certificates);
  r=await mgr.req('GET','/api/manager/certificates');
  check('v1419 manager certificate view',r.data.certificates.some(c=>c.id===certId&&c.vendor_name==='Clock Karahi'),r.data);

  // --- review flag threshold + admin restore + rating null ---
  const mkCustomer=async(email)=>{
    const c=client(handler);
    let x=await c.req('POST','/api/auth/register-customer',{name:'Flagger',email,password:'flagpass123'});
    x=await c.req('POST','/api/auth/verify',{email,code:x.data.dev_code});
    return c;
  };
  const author=await mkCustomer('author@example.com');
  const delOrder=await store.insert('order_intents',{vendor_id:2,
    customer_id:(await store.find('users',{email:'author@example.com'})).id,
    customer_name:'Author',customer_phone:'03211234567',delivery_address:'House 1 Street 2 Lahore',
    instructions:'',payment_method:'Cash on Delivery',items_json:'[]',items_total_pkr:1200,
    delivery_fee_pkr:150,grand_total_pkr:1350,status:'delivered'});
  r=await author.req('POST','/api/reviews',{vendor_id:2,order_id:delOrder.id,food:5,hygiene:5,
    value_rating:5,overall:5,comment:'Excellent karahi, will order again'});
  const reviewId=r.data.id;
  check('v1419 review created',r.status===201,r.data);
  r=await author.req('POST','/api/reviews/'+reviewId+'/flag',{reason:'mine'});
  check('v1419 own review flag refused',r.status===409,r.data);
  const f1=await mkCustomer('flag1@example.com'), f2=await mkCustomer('flag2@example.com'), f3=await mkCustomer('flag3@example.com');
  r=await f1.req('POST','/api/reviews/'+reviewId+'/flag',{reason:'spam'});
  check('v1419 one flag keeps review visible',r.status===200&&r.data.hidden===false&&r.data.flag_count===1,r.data);
  r=await anon.req('GET','/api/vendors/2');
  check('v1419 review still public after 1 flag',r.data.vendor.reviews.some(x=>x.id===reviewId),r.data.vendor.reviews.length);
  r=await f1.req('POST','/api/reviews/'+reviewId+'/flag',{reason:'again'});
  check('v1419 same reporter cannot pile on',r.status===409,r.data);
  r=await f2.req('POST','/api/reviews/'+reviewId+'/flag',{reason:'spam'});
  check('v1419 two flags still visible',r.status===200&&r.data.hidden===false,r.data);
  r=await f3.req('POST','/api/reviews/'+reviewId+'/flag',{reason:'spam'});
  check('v1419 third flag hides review',r.status===200&&r.data.hidden===true&&r.data.flag_count===3,r.data);
  r=await anon.req('GET','/api/vendors/2');
  check('v1419 flagged review hidden publicly + rating drops it',
    !r.data.vendor.reviews.some(x=>x.id===reviewId),r.data.vendor.reviews.length);
  r=await owner.req('GET','/api/admin/reviews');
  const admRev=r.data.reviews.find(x=>x.id===reviewId);
  check('v1419 admin sees flagged review + count',!!admRev&&admRev.status==='flagged'&&admRev.flag_count===3,admRev);
  r=await owner.req('POST','/api/admin/reviews/'+reviewId+'/restore',{reason:'checked, genuine'});
  check('v1419 admin restore ok',r.status===200,r.data);
  r=await anon.req('GET','/api/vendors/2');
  check('v1419 restored review public again',r.data.vendor.reviews.some(x=>x.id===reviewId));
  r=await f1.req('POST','/api/reviews/'+reviewId+'/flag',{reason:'spam'});
  check('v1419 restore cleared flags, count restarts',r.status===200&&r.data.flag_count===1&&r.data.hidden===false,r.data);
  // rating null: legacy review with null scores must not crash or fake 0
  await store.insert('reviews',{vendor_id:2,customer_id:null,food:null,hygiene:null,value_rating:null,
    overall:null,delivery:null,comment:'legacy row without scores',status:'active',flag_score:0,
    order_id:null,verified_order:0,photo_url:'',photo_status:'none'});
  r=await anon.req('GET','/api/vendors/2');
  const nullRev=r.data.vendor.reviews.find(x=>x.comment==='legacy row without scores');
  check('v1419 null rating stays null, average from scored reviews',
    r.status===200&&!!nullRev&&nullRev.overall===null&&r.data.vendor.rating===5,
    {rating:r.data.vendor.rating,nullRev});
  await store.update('reviews',reviewId,{status:'deleted'});
  r=await anon.req('GET','/api/vendors/2');
  check('v1419 only null-scored reviews -> rating null not 0',
    r.data.vendor.rating===null&&r.data.vendor.review_count>=1,
    {rating:r.data.vendor.rating,count:r.data.vendor.review_count});
}


// ===== v1.4.20 Round-2 P2 fixes =====
async function v1420Tests(){
  const store=seedStore();
  const blobs=new Map();
  const handler=createHandler({store,env:{ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'},
    now:()=>NOW,sendEmail:async()=>{},
    blobStore:async()=>({set:async(k,v)=>blobs.set(k,v),get:async(k)=>blobs.get(k)||null,delete:async(k)=>blobs.delete(k)})});
  const anon=client(handler);
  // HEAD: headers, empty body, content-length present
  let res=await handler(new Request('https://example.test/health',{method:'HEAD'}));
  check('v1420 HEAD /health 200 empty body',res.status===200&&(await res.text())===''&&Number(res.headers.get('content-length'))>0,res.status);
  res=await handler(new Request('https://example.test/api/version',{method:'HEAD'}));
  check('v1420 HEAD /api/version no-store empty',res.status===200&&(await res.text())===''&&res.headers.get('cache-control')==='no-store',res.status);
  res=await handler(new Request('https://example.test/api/nope',{method:'HEAD'}));
  check('v1420 HEAD unknown 404 empty',res.status===404&&(await res.text())==='',res.status);
  // cache: public + auth payloads no-store
  let r=await anon.req('GET','/api/vendors');
  check('v1420 public API no-store',r.res.headers.get('cache-control')==='no-store');
  const mgr=client(handler);
  r=await mgr.req('POST','/api/auth/register-manager',{name:'Scale Mgr',email:'scale-mgr@example.com',password:'scale-pass-123',...CERT});
  r=await mgr.req('POST','/api/auth/verify',{email:'scale-mgr@example.com',code:r.data.dev_code});
  check('v1420 scale manager verified pending',r.status===200&&r.data.user.home==='#/manager-pending',r.data);
  for(const c of await store.list('certificates',{manager_id:r.data.user.id})) await store.update('certificates',c.id,{status:'approved'});
  r=await mgr.req('GET','/api/auth/me');
  check('v1420 auth me no-store + vary cookie',r.res.headers.get('cache-control')==='no-store'&&/Cookie/.test(r.res.headers.get('vary')||''),r.data);
  // manager orders scale: 250 newer orders at another vendor must not
  // push this manager's 3 older orders out of the result.
  const mgrId=r.data.user.id;
  store._data.vendors.push({id:90,manager_id:mgrId,name:'Scale Place',slug:'scale-place',category:'Desi',city:'Lahore',
    area:'',address:'',description:'',delivery_phone:'03001234567',status:'approved',open:1,delivery_enabled:1,
    delivery_fee_pkr:0,min_order_pkr:0,delivery_time:'',subscription_plan:'Basic',
    subscription_expires_at:'2027-06-01T00:00:00.000Z',approved_at:new Date(NOW).toISOString(),
    halal_declared:0,halal_verified:0,payment_methods:'Cash on Delivery',is_demo:0});
  for(let i=0;i<3;i++) store._data.order_intents.push({id:1000+i,vendor_id:90,customer_name:'Mine '+i,
    customer_phone:'03001112223',delivery_address:'x',payment_method:'Cash on Delivery',items_json:'[]',
    items_total_pkr:100,delivery_fee_pkr:0,grand_total_pkr:100,status:'sent_to_whatsapp'});
  for(let i=0;i<250;i++) store._data.order_intents.push({id:2000+i,vendor_id:2,customer_name:'Other '+i,
    customer_phone:'03001112223',delivery_address:'x',payment_method:'Cash on Delivery',items_json:'[]',
    items_total_pkr:100,delivery_fee_pkr:0,grand_total_pkr:100,status:'sent_to_whatsapp'});
  r=await mgr.req('GET','/api/manager/order-intents?vendor_id=90&limit=2');
  check('v1420 manager orders per-vendor query + pagination',r.status===200&&r.data.order_intents.length===2
    &&r.data.order_intents.every(o=>o.vendor_id===90)&&r.data.next_before_id===1001,r.data);
  r=await mgr.req('GET','/api/manager/order-intents?vendor_id=90&limit=2&before_id='+r.data.next_before_id);
  check('v1420 manager orders page 2',r.data.order_intents.length===1&&r.data.order_intents[0].id===1000,r.data);
  r=await mgr.req('GET','/api/manager/order-intents?vendor_id=2');
  check('v1420 manager orders other vendor 404',r.status===404,r.data);
  // upload orphan: delete unattached, refuse referenced, prune old
  const png=Buffer.from([0x89,0x50,0x4e,0x47,1,2,3]).toString('base64');
  r=await mgr.req('POST','/api/uploads',{kind:'menu',content_base64:png});
  const orphanKey=r.data.key;
  check('v1420 upload created',r.status===201&&blobs.has(orphanKey),r.data);
  r=await mgr.req('DELETE','/api/uploads',{key:orphanKey});
  check('v1420 unattached upload deleted + blob gone',r.status===200&&!blobs.has(orphanKey)
    &&!store._data.uploads.some(u=>u.key===orphanKey),r.data);
  r=await mgr.req('POST','/api/uploads',{kind:'menu',content_base64:png});
  const usedKey=r.data.key, usedUrl=r.data.url;
  r=await mgr.req('POST','/api/manager/vendors/90/menu',{name:'Scale Dish',price_pkr:300,image_url:usedUrl});
  const dishId=r.data.id;
  check('v1420 dish with photo created',r.status===201&&!!dishId,r.data);
  r=await mgr.req('DELETE','/api/uploads',{key:usedKey});
  check('v1420 referenced upload delete refused 409',r.status===409&&blobs.has(usedKey),r.data);
  r=await mgr.req('DELETE','/api/manager/vendors/90/menu',{menu_item_id:dishId});
  check('v1420 dish delete cleans its orphan photo',r.status===200&&!blobs.has(usedKey)
    &&!store._data.uploads.some(u=>u.key===usedKey),r.data);
  // old unattached upload pruned on next upload; referenced old kept
  store._data.uploads.push({id:9001,key:'menu/'+mgrId+'/oldorphan',owner_id:mgrId,kind:'menu',mime:'image/png',
    visibility:'public',size_bytes:10,created_at:new Date(NOW-8*86400_000).toISOString()});
  blobs.set('menu/'+mgrId+'/oldorphan',new Uint8Array([1]));
  r=await mgr.req('POST','/api/uploads',{kind:'menu',content_base64:png});
  check('v1420 old orphan pruned on upload',r.status===201&&!blobs.has('menu/'+mgrId+'/oldorphan')
    &&!store._data.uploads.some(u=>u.key==='menu/'+mgrId+'/oldorphan'),r.data);
  // static UI checks
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const privacy=fs.readFileSync(path.join(DIR,'public/privacy.html'),'utf8');
  const genPng=fs.readFileSync(path.join(DIR,'scripts/gen-png-assets.mjs'),'utf8');
  check('v1420 menu edit UI',appJs.includes('mgrEdit')&&appJs.includes('Edit dish')&&appJs.includes('Save dish'));
  check('v1420 live search + URL state',appJs.includes('liveSearchTimer')&&appJs.includes('searchQueryString')
    &&appJs.includes('applySearchParams')&&appJs.includes('syncSearchUrl')&&indexHtml.includes('id="searchClear"'));
  check('v1420 map no Google iframe (self-hosted tiles v1471)',appJs.includes('/api/map-tile')
    &&!appJs.includes('google.com/maps')&&!appJs.includes('export/embed.html'));
  check('v1420 og png meta + generated asset',indexHtml.includes('og-image.png')&&indexHtml.includes('og:image:width')
    &&genPng.includes("'og-image.png'")&&!indexHtml.includes('og-image.svg'));
  check('v1420 privacy maps + retention disclosure',privacy.includes('OpenStreetMap')&&privacy.includes('served by Zaiqa itself')
    &&privacy.includes('double opt-in')&&privacy.includes('7 days')&&appJs.includes('OpenStreetMap'));
  check('v1420 newsletter confirm pages',appJs.includes('newsletter-confirm')&&appJs.includes('renderNewsletterToken'));
  check('v1420 manager orders UI per-vendor',appJs.includes("order-intents?vendor_id='+sv.id")&&appJs.includes("order-intents?vendor_id='+mv.id"));
}

async function pgTests(){
  let pgMem;
  try{ pgMem=await import('pg-mem'); }catch{ check('pg-mem available (npm install)',false); return; }
  const db=pgMem.newDb();
  const {Pool}=db.adapters.createPg();
  const pool=new Pool();
  const migration=fs.readFileSync(path.join(DIR,'db/migrations/20261211210000_init.sql'),'utf8');
  await pool.query(migration);
  await pool.query(fs.readFileSync(path.join(DIR,'db/migrations/20261229170000_admin_setup.sql'),'utf8'));
  await pool.query(fs.readFileSync(path.join(DIR,'db/migrations/20261229180000_customer_orders.sql'),'utf8'));
  await pool.query(fs.readFileSync(path.join(DIR,'db/migrations/20261229210000_role_workflows.sql'),'utf8'));
  await pool.query(fs.readFileSync(path.join(DIR,'db/migrations/20261230110000_v1419_p1.sql'),'utf8'));
  await pool.query(fs.readFileSync(path.join(DIR,'db/migrations/20261230120000_v1420_p2.sql'),'utf8'));
  const col20=await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='newsletter_subscribers' AND column_name IN ('status','token_hash','unsubscribe_token_hash','token_expires_at','confirmed_at')");
  check('pg v1.4.20 newsletter token columns exist',col20.rows.length===5,col20.rows);
  const col19=await pool.query("SELECT table_name,column_name FROM information_schema.columns WHERE (table_name='vendors' AND column_name='subscription_pending_days') OR (table_name='users' AND column_name='setup_pending') OR (table_name='order_intents' AND column_name='client_request_id') ORDER BY column_name");
  check('pg v1.4.19 columns exist',col19.rows.length===3,col19.rows);
  const col2=await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='reviews' AND column_name IN ('order_id','photo_status') ORDER BY column_name");
  check('pg v1.4.4 review order/photo columns',col2.rows.length===2,col2.rows);
  const col=await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='order_intents' AND column_name='customer_id'");
  check('pg old DB DDL adds customer_id before index',col.rows.length===1);
  const store=createPgStore((t,p)=>pool.query(t,p));
  await store.insert('app_settings',{key:'admin_setup_done',value:'2026-12-29'});
  check('pg app_settings setup marker',!!(await store.find('app_settings',{key:'admin_setup_done'})));
  const vendors=await store.list('vendors');
  check('pg migration seeds 2 SAMPLE vendors',vendors.length===2&&vendors.every(v=>Number(v.is_demo)===1),vendors.length);
  const plans=await store.list('plans');
  check('pg plans seeded',plans.length===3);
  const hours=await store.list('vendor_hours');
  check('pg sample hours seeded',hours.length===14,hours.length);
  const v=await store.insert('vendors',{name:'PG Vendor',slug:'pg-vendor',category:'Desi',city:'Lahore',status:'pending'});
  check('pg insert returns row',!!v.id);
  const upd=await store.updateWhere('vendors',v.id,{status:'approved'},{status:'pending'});
  check('pg conditional update ok',upd&&upd.status==='approved');
  const upd2=await store.updateWhere('vendors',v.id,{status:'suspended'},{status:'pending'});
  check('pg conditional update guard blocks',upd2===null);
  check('pg get NaN id is null, not a throw',await store.get('vendors',NaN)===null);

  // ---- DB hardening (v1.4.43): full migration chain + idempotent DDL ----
  const migFiles=fs.readdirSync(path.join(DIR,'db/migrations')).filter(f=>f.endsWith('.sql')).sort();
  const db2=pgMem.newDb(); const pool2=new (db2.adapters.createPg().Pool)();
  for(const f of migFiles)
    await pool2.query(fs.readFileSync(path.join(DIR,'db/migrations',f),'utf8'));
  check('pg full migration chain applies in order',migFiles.length>=13,migFiles);
  // Generated cold-start DDL applies cleanly to a fresh DB (ALTERs sort
  // before the indexes that use their columns), and the hardening
  // migration itself re-runs safely. (pg-mem cannot re-run CREATE TABLE
  // IF NOT EXISTS on existing tables; real Postgres can — every CREATE
  // in the generated DDL is asserted IF NOT EXISTS below instead.)
  const db3=pgMem.newDb(); const pool3=new (db3.adapters.createPg().Pool)();
  await pool3.query(DDL_SQL);
  check('pg generated DDL applies to fresh DB in order',true);
  const hardSql=fs.readFileSync(path.join(DIR,'db/migrations/20261230235930_db_hardening.sql'),'utf8');
  await pool2.query(hardSql); await pool2.query(hardSql);
  check('pg hardening migration re-runs idempotently',true);
  check('pg every generated CREATE is IF NOT EXISTS (cold-start safe)',
    !/^CREATE (TABLE|INDEX|UNIQUE INDEX|SEQUENCE) (?!IF NOT EXISTS)/m.test(DDL_SQL));
  for(const name of ['idx_vendors_status_city_cat','idx_menu_vendor_available',
    'idx_orders_vendor_status','idx_orders_customer_created','idx_reviews_vendor_status_id',
    'idx_sessions_expires','idx_ai_events_user_type','idx_throttle_created'])
    check('pg hot-path index in DDL: '+name,DDL_SQL.includes(name));
  await pool3.end();
  // pg-mem pool clients do not isolate BEGIN/ROLLBACK (verified: a
  // rolled-back insert stays visible), so the test runner snapshots via
  // pg-mem backup/restore. Production uses lib/db.mjs withTransaction:
  // one real pooled client, BEGIN/COMMIT/ROLLBACK on Postgres itself.
  const txRunner=async(fn)=>{ const snap=db2.backup();
    try{ return await fn((t,pp)=>pool2.query(t,pp)); }
    catch(e){ snap.restore(); throw e; } };
  const st2=createPgStore((t,pp)=>pool2.query(t,pp),txRunner);
  // list cap: seed 12 menu rows, default/explicit/all behaviour
  const mv=await st2.insert('vendors',{name:'Cap Vendor',slug:'cap-vendor',category:'Desi',city:'Lahore',status:'approved'});
  for(let i=0;i<12;i++) await st2.insert('menu_items',{vendor_id:mv.id,name:'Dish '+i,price_pkr:100+i,available:1});
  check('pg list explicit limit honoured',(await st2.list('menu_items',{vendor_id:mv.id},{limit:5})).length===5);
  check('pg list offset paginates',(await st2.list('menu_items',{vendor_id:mv.id},{limit:5,offset:10})).length===2);
  check('pg list all:true returns every row',(await st2.list('menu_items',{vendor_id:mv.id},{all:true})).length===12);
  check('pg count exact',await st2.count('menu_items',{vendor_id:mv.id})===12);
  check('pg listIn batches ids',(await st2.listIn('menu_items','vendor_id',[mv.id],{limit:100})).length===12);
  check('pg listIn empty input no query',(await st2.listIn('menu_items','vendor_id',[])).length===0);
  const mgr=await st2.insert('users',{name:'Cap Mgr',email:'capmgr@example.com',role:'manager',status:'active',password_hash:'x',salt:'y'});
  await st2.insert('payments',{manager_id:mgr.id,vendor_id:mv.id,plan:'Basic',amount_pkr:100,method:'JazzCash',reference_text:'REF-ABC-1',status:'pending'});
  check('pg listLower finds reference case-insensitively',
    (await st2.listLower('payments','reference_text','ref-abc-1')).length===1);
  await st2.insert('notifications',{audience:'manager',user_id:mgr.id,type:'t',title:'a',is_read:0});
  await st2.insert('notifications',{audience:'manager',user_id:mgr.id,type:'t',title:'b',is_read:0});
  check('pg updateAll bulk mark-read',await st2.updateAll('notifications',{user_id:mgr.id,is_read:0},{is_read:1})===2);
  // v1.4.59: null where-value = IS NULL in pg store (admin notifications
  // have user_id NULL; `user_id=$n` with null never matched before).
  await st2.insert('notifications',{audience:'admin',user_id:null,type:'t',title:'adm1',is_read:0});
  await st2.insert('notifications',{audience:'admin',user_id:null,type:'t',title:'adm2',is_read:0});
  await st2.insert('notifications',{audience:'admin',user_id:mgr.id,type:'t',title:'not-admin-row',is_read:0});
  check('pg count IS NULL exact',await st2.count('notifications',{audience:'admin',user_id:null,is_read:0})===2);
  check('pg list IS NULL exact',(await st2.list('notifications',{audience:'admin',user_id:null})).length===2);
  check('pg updateAll IS NULL marks only admin rows',
    await st2.updateAll('notifications',{audience:'admin',user_id:null,is_read:0},{is_read:1})===2
    &&await st2.count('notifications',{audience:'admin',is_read:0})===1);
  let guardThrew=false; try{ await st2.removeWhere('menu_items',{}); }catch{ guardThrew=true; }
  check('pg removeWhere empty filter refused (no table wipe)',guardThrew
    &&await st2.count('menu_items',{vendor_id:mv.id})===12);
  // transaction rollback: insert then throw leaves nothing behind
  let rolledBack=false;
  try{ await st2.transaction(async(st)=>{
    await st.insert('menu_items',{vendor_id:mv.id,name:'Ghost Dish',price_pkr:1,available:1});
    throw new Error('boom');
  }); }catch{ rolledBack=true; }
  check('pg transaction rolls back multi-write on error',rolledBack
    &&await st2.count('menu_items',{vendor_id:mv.id})===12);
  await st2.transaction(async(st)=>{
    const row=await st.getForUpdate('vendors',mv.id);
    await st.update('vendors',row.id,{status:'approved'});
    await st.insert('menu_items',{vendor_id:mv.id,name:'Committed Dish',price_pkr:200,available:1});
  });
  check('pg transaction commits multi-write',await st2.count('menu_items',{vendor_id:mv.id})===13);
  // pool sizing guards for serverless
  const pc=poolConfig({DATABASE_URL:'postgres'+'://u:p@host-pooler/db',PG_POOL_MAX:'99'});
  check('pool max clamped for serverless',pc.max===5&&pc.statement_timeout===15000&&pc.connectionTimeoutMillis===5000,pc.max);
  check('pool default max is 2',poolConfig({DATABASE_URL:'postgres'+'://u:p@h/db'}).max===2);
  await pool2.end();
  await pool.end();
}

async function scriptTests(){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'zaiqa-test-'));
  try{
    const {DatabaseSync}=await import('node:sqlite');
    const dbPath=path.join(tmp,'fixture.sqlite');
    const db=new DatabaseSync(dbPath);
    db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY,name TEXT,email TEXT,role TEXT,password_hash TEXT,salt TEXT,verified INTEGER,status TEXT);
      CREATE TABLE vendors (id INTEGER PRIMARY KEY,manager_id INTEGER,name TEXT,slug TEXT,category TEXT,city TEXT,status TEXT,is_demo INTEGER);
      CREATE TABLE menu_items (id INTEGER PRIMARY KEY,vendor_id INTEGER,name TEXT,price_pkr INTEGER,available INTEGER);
      CREATE TABLE vendor_hours (id INTEGER PRIMARY KEY,vendor_id INTEGER,day_of_week INTEGER,open_time TEXT,close_time TEXT,closed INTEGER);
      INSERT INTO users VALUES (1,'Owner','o@example.com','owner','HASHVALUE','SALTVALUE',1,'active');
      INSERT INTO vendors VALUES (1,NULL,'SAMPLE X','sample-x','Desi','Lahore','approved',1);
      INSERT INTO menu_items VALUES (1,1,'Dish',500,1);
      INSERT INTO vendor_hours VALUES (1,1,0,'11:00','23:00',0);`);
    db.close();
    const exportPath=path.join(tmp,'export.json');
    execFileSync(process.execPath,[path.join(DIR,'scripts/export-sqlite.mjs'),dbPath,exportPath]);
    const exported=fs.readFileSync(exportPath,'utf8');
    check('sqlite export excludes password hash/salt',!exported.includes('HASHVALUE')&&!exported.includes('SALTVALUE'));
    check('sqlite export has vendors',JSON.parse(exported).vendors.length===1);
    const sqlPath=path.join(tmp,'import.sql');
    execFileSync(process.execPath,[path.join(DIR,'scripts/import-export.mjs'),exportPath,sqlPath]);
    const sql=fs.readFileSync(sqlPath,'utf8');
    check('import SQL has inserts + transaction',sql.includes('INSERT INTO vendors')&&sql.includes('BEGIN;')&&sql.includes('COMMIT;'));
    check('import SQL no secret values',!sql.includes('HASHVALUE'));
    if(ORDERING){
      const manifest=path.join(tmp,'manifest.json');
      execFileSync(process.execPath,[path.join(DIR,'scripts/backup-validate.mjs'),exportPath,manifest]);
      const m=JSON.parse(fs.readFileSync(manifest,'utf8'));
      check('backup validate manifest counts + env names',m.row_counts.vendors===1
        &&m.env_vars_to_recreate.some(x=>x.includes('BREVO_API_KEY')),m);
    }
  }finally{ fs.rmSync(tmp,{recursive:true,force:true}); }
}

// v1.2.0 frontend flow regression checks (static, no browser needed)
{
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const version=JSON.parse(fs.readFileSync(path.join(DIR,'public/version.json'),'utf8'));
  const pkg=JSON.parse(fs.readFileSync(path.join(DIR,'package.json'),'utf8'));
  check('halal badge always shown (verified/declared/not verified)',appJs.includes('Halal status not verified')&&appJs.includes('halalBadge(v)'));
  check('vendor centred map, sample area labelled',appJs.includes('map-center')&&appJs.includes('sample city area only'));
  check('cart panel qty + remove controls',appJs.includes('cartRemove')&&appJs.includes('cart-line'));
  check('sample copy honest, ordering off, no COD instruction',appJs.includes('Ordering is off for sample listings')&&appJs.includes('Sample — not a real restaurant'));
  check('home has no dev stats/activity clutter',!appJs.includes('stat-chips')&&!appJs.includes('Activity: reviews'));
  check('register email-only clean + verify staged',appJs.includes('type="email"')&&!appJs.includes('value="phone"')&&appJs.includes('id="verifyPanel" hidden'));
  check('review form gated for logged-out',appJs.includes('Sign in as a customer to write a review'));
  check('search count + clear filters',appJs.includes('resultCount')&&appJs.includes('clearFilters'));
  check('city persisted',appJs.includes("localStorage.setItem('zaiqa-city'"));
  check('staff route exists, hidden from public shell',appJs.includes("route==='staff'")&&!indexHtml.includes('#/staff'));
  check('no Gmail copy',!appJs.includes('Gmail'));
  check('version in sync 1.4.96',version.version==='1.4.96'&&pkg.version==='1.4.96');
  // v1.2.1 real-user fixes
  const stylesCss=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const updateJs=fs.readFileSync(path.join(DIR,'public/update.js'),'utf8');
  check('single header Update control, no footer version chip',!updateJs.includes('footer.appendChild')&&updateJs.includes('APP_VERSION="1.4.96"'));
  check('R2 bottom-nav scroll clearance',stylesCss.includes('scroll-padding-bottom:calc(120px'));
  check('v1.4.90 phone footer compact newsletter row + neat links',stylesCss.includes('.home-footer .newsletter-row{flex-direction:row')&&stylesCss.includes('.home-footer-links{display:grid;grid-template-columns:repeat(3')&&stylesCss.includes('.home-footer-copy{margin-top:6px;padding-bottom:10px'));
  check('v1.4.96 PC hero old design + sample badge pill guard',!stylesCss.includes('v1.4.92 PC home')&&!stylesCss.includes('.grid-single .vendor>span{display:block;height:100%}')&&!stylesCss.includes('.hero-text{background:rgba(3,28,15,.62)')&&stylesCss.includes('.vendor .off-badge{height:auto;width:auto')&&stylesCss.includes('.hero{width:100%;min-height:clamp(420px,58vh,600px)}'));
  check('v1.4.96 PC budget button same row height as inputs',stylesCss.includes('.budget-form .btn{height:52px;min-height:52px')&&stylesCss.includes('.budget-form input{height:52px;min-height:52px')&&stylesCss.includes('.budget-form label{margin:0;align-self:end;min-width:0'));
  check('v1.4.90 phone polish auth-links no register dot + density',appJs.includes('class="auth-links"')&&!appJs.includes('Register here</a>.')&&stylesCss.includes('.auth-links{display:flex')&&stylesCss.includes('.panel p{margin:0 0 12px;line-height:1.55}'));
  check('R3 contact clears + duplicate guard',appJs.includes("el(n); if(c) c.value=''")&&appJs.includes('btn.disabled=true'));
  check('manager/admin gate guidance clean',appJs.includes('I own a restaurant')&&appJs.includes('This area is for the Zaiqa team only'));
  check('R5 hero fallback reduced',stylesCss.includes('.vendor-placeholder.detail-hero{height:140px}'));
  check('city list admin-managed locations',appJs.includes("/api/locations")&&appJs.includes('Choose location')&&appJs.includes('cityOptionsHtml'));
  check('update check timeout+retry+feedback',updateJs.includes('AbortController')&&updateJs.includes('fetchVersion(attempt + 1)')&&updateJs.includes('tap Update to retry')&&updateJs.includes('headerBtn.disabled = true'));
  // v1.4.16 header/status/toast/reviews/categories
  check('v1415 header height + compact desktop nav no overlap',stylesCss.includes('--header-h:156px')&&stylesCss.includes('max-width:1140px')&&stylesCss.includes('.city-menu{top:calc(100% + 10px)'));
  check('v1415 closed dot red still, open green pulse',stylesCss.includes('.status-closed .status-dot{background:#d32f2f')&&appJs.includes('map-live status-${vendorStatus(v).kind}')&&!appJs.includes('<span class="live-dot"></span>${v.open_now'));
  check('v1415 share toast not alert',appJs.includes("showToast('Link copied")&&!appJs.includes("alert('Link copied"));
  check('v1415 save login message clear',appJs.includes('Log in to save this restaurant')&&appJs.includes('saving places is for customer accounts. Sign out and log in as a customer'));
  check('v1415 reviews copy accurate',appJs.includes('reviewCountText')&&appJs.includes('Sample listing — reviews off')&&appJs.includes('Reviews come from customers after a delivered order')&&!appJs.includes('be the first')&&!appJs.includes('${v.ratings.count} reviews'));
  check('v1415 empty categories hidden + counts shown',appJs.includes('catCountOf(c)>0')&&appJs.includes('cat-count')&&appJs.includes("/api/categories'+(state.city"));

  // v1.2.3 SEO
  const robots=fs.readFileSync(path.join(DIR,'public/robots.txt'),'utf8');
  const sitemap=fs.readFileSync(path.join(DIR,'public/sitemap.xml'),'utf8');
  check('google site verification meta',indexHtml.includes('<meta name="google-site-verification" content="wO_msJLVsEcwlN_uCqPjb9r2vpn1-Zbv8vP-Bq9Wn5c">'));
  check('SEO title+description+canonical',indexHtml.includes('<title>Zaiqa Pakistan — Food Ordering')&&indexHtml.includes('Muhammad Hashir')&&indexHtml.includes('name="description"')&&indexHtml.includes('rel="canonical" href="https://zaiqa-vercel.vercel.app/"'));
  check('download/install + Urdu offers',appJs.includes('Install Zaiqa app')&&appJs.includes('ریسٹورنٹس کے لیے')&&indexHtml.includes('#/download'));
  check('SEO OG+Twitter+theme+lang+viewport',indexHtml.includes('property="og:title"')&&indexHtml.includes('property="og:image"')&&indexHtml.includes('name="twitter:card" content="summary_large_image"')&&indexHtml.includes('name="theme-color" content="#2e7d32"')&&indexHtml.includes('<html lang="en">')&&indexHtml.includes('viewport-fit=cover'));
  check('SEO JSON-LD WebSite+Organization, no fake rating',indexHtml.includes('application/ld+json')&&indexHtml.includes('"@type":"WebSite"')&&indexHtml.includes('"@type":"Organization"')&&!indexHtml.includes('aggregateRating')&&!indexHtml.includes('"@type":"Review"'));
  check('SEO robots+sitemap+manifest+og image',robots.includes('Sitemap: https://zaiqa-vercel.vercel.app/sitemap.xml')&&robots.includes('Disallow: /api/')&&sitemap.includes('<loc>https://zaiqa-vercel.vercel.app/</loc>')&&fs.existsSync(path.join(DIR,'public/site.webmanifest'))&&fs.existsSync(path.join(DIR,'public/og-image.svg')));
  check('v1.2.4 reset UI routes',appJs.includes("route==='forgot-password'")&&appJs.includes("route==='reset-password'")&&appJs.includes('Forgot your password?'));
  check('branded SVG assets exist + PNG apple icon (build-generated)',fs.existsSync(path.join(DIR,'public/favicon.svg'))&&fs.existsSync(path.join(DIR,'public/bg.svg'))&&fs.existsSync(path.join(DIR,'public/icon.svg'))&&fs.existsSync(path.join(DIR,'public/placeholder.svg'))&&indexHtml.includes('/favicon.svg')&&indexHtml.includes('/apple-touch-icon.png')&&!indexHtml.includes('favicon.ico'));
  // v1.3.0 real-app update system
  const swJs=fs.readFileSync(path.join(DIR,'public/sw.js'),'utf8');
  check('SW cache-first shell network-first API',swJs.includes("zaiqa-v")&&swJs.includes('Promise.allSettled')&&swJs.includes("url.pathname.indexOf('/api/')")&&swJs.includes('SKIP_WAITING')&&swJs.includes('clients.claim'));
  check('update backend check + fallback',updateJs.includes('/api/version')&&updateJs.includes('/version.json')&&updateJs.includes('fetchVersion(attempt + 1)'));
  check('update grouped inside account menu (one control)',indexHtml.includes('id="updateBtn"')&&indexHtml.indexOf('id="accountMenu"')<indexHtml.indexOf('id="updateBtn"')&&indexHtml.includes('update-label')&&updateJs.includes("getElementById('updateBtn')")&&stylesCss.includes('.update-btn.update-available'));
  check('update restart preserves hash+cart toast',updateJs.includes('zaiqa-updated-to')&&updateJs.includes('location.hash')&&updateJs.includes('Zaiqa is updated')&&updateJs.includes('Updating Zaiqa'));
  check('SW registered + waiting worker apply',updateJs.includes("serviceWorker.register('/sw.js')")&&updateJs.includes('reg.update()')&&updateJs.includes("postMessage({ type: 'SKIP_WAITING' })")&&updateJs.includes('controllerchange'));
  check('cart persists localStorage across restart',appJs.includes("localStorage.setItem('zaiqa-cart'")&&appJs.includes("localStorage.getItem('zaiqa-cart')")&&appJs.includes('saveCart()'));
  check('SEO dynamic titles + img alt/lazy',appJs.includes('function setSeo')&&appJs.includes('SEO_TITLES')&&appJs.includes('loading="lazy"')&&appJs.includes('gallery photo'));

  // v1.3.1 pro polish (version since bumped): no dev/extra details shown to users
  const coreJs=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
  check('no dev wording in UI',!appJs.includes('Portal Admin')&&!appJs.includes('Local development')&&!appJs.includes('PBKDF2')&&!appJs.includes('Vercel API yet')&&!indexHtml.includes('#/staff'));
  check('no config/dev errors to users',!coreJs.includes('not configured yet')&&!coreJs.includes('CSRF token')&&coreJs.includes('temporarily unavailable'));
  check('broken review photo field removed',!appJs.includes('name="photo_url"'));
  check('reset token hidden when link carries it',appJs.includes('name="token" type="hidden"'));
  // v1.3.4 store readiness: manifest, legal pages, delete UI, permissions
  const manifest=JSON.parse(fs.readFileSync(path.join(DIR,'public/site.webmanifest'),'utf8'));
  check('manifest identity/display/lang/dir',manifest.name.includes('Zaiqa')&&manifest.short_name==='Zaiqa'
    &&manifest.lang==='en-PK'&&manifest.dir==='ltr'&&manifest.start_url==='/'&&manifest.scope==='/'
    &&manifest.display==='standalone'&&!!manifest.theme_color&&!!manifest.background_color&&!!manifest.description);
  check('manifest categories+related false',Array.isArray(manifest.categories)&&manifest.categories.includes('food')
    &&manifest.prefer_related_applications===false&&Array.isArray(manifest.related_applications));
  check('manifest icons 192/512/maskable svg files exist',
    manifest.icons.some(i=>i.sizes==='192x192')&&manifest.icons.some(i=>i.sizes==='512x512')
    &&manifest.icons.some(i=>i.purpose==='maskable')
    &&manifest.icons.every(i=>fs.existsSync(path.join(DIR,'public',i.src))));
  check('manifest screenshots narrow+wide illustrative labelled',
    manifest.screenshots.some(x=>x.form_factor==='narrow')&&manifest.screenshots.some(x=>x.form_factor==='wide')
    &&manifest.screenshots.every(x=>/Illustrative preview/.test(x.label)&&fs.existsSync(path.join(DIR,'public',x.src))));
  check('manifest shortcuts saved/account',manifest.shortcuts.some(x=>x.url.includes('#/saved'))
    &&manifest.shortcuts.some(x=>x.url.includes('#/account')));
  for(const f of ['privacy.html','terms.html','delete-account.html']){
    const html=fs.readFileSync(path.join(DIR,'public',f),'utf8');
    check(f+' dated + operator/support filled, no placeholder',
      /Last updated: (29|30) December 2026/.test(html)&&html.includes('Muhammad Hashir')
      &&html.includes('mhkh3200@gmail.com')&&html.includes('Pakistan')
      &&!html.includes('[OWNER TO FILL'));
  }
  const termsHtml=fs.readFileSync(path.join(DIR,'public/terms.html'),'utf8');
  const deleteHtml=fs.readFileSync(path.join(DIR,'public/delete-account.html'),'utf8');
  check('terms governing law + refunds filled',
    /laws of Pakistan/.test(termsHtml)&&/Refunds/.test(termsHtml)
    &&/not approved/.test(termsHtml)&&/pro-rata/.test(termsHtml));
  const privacyFilled=fs.readFileSync(path.join(DIR,'public/privacy.html'),'utf8');
  check('privacy retention periods filled',
    /12 months/.test(privacyFilled)&&/2 years/.test(privacyFilled)
    &&/24 months/.test(privacyFilled)&&/30 days/.test(privacyFilled));
  check('delete page covers manager self-delete offline route',
    /Managers can self-delete/.test(deleteHtml)&&/unassigned and taken offline/.test(deleteHtml));
  check('in-app legal filled, no placeholder, manager delete UI',
    !appJs.includes('[OWNER TO FILL')&&appJs.includes('mhkh3200@gmail.com')
    &&appJs.includes("me.role==='manager'")&&appJs.includes('listings will be unassigned and taken offline')
    &&!appJs.includes('cannot self-delete'));
  // assetlinks is optional until the signed Android app exists: the
  // REPLACE_WITH_ template is held out of pushes, so absence is a pass;
  // when present it must keep the standard TWA shape.
  const assetlinksPath=path.join(DIR,'public/.well-known/assetlinks.json');
  if(fs.existsSync(assetlinksPath)){
    const assetlinks=JSON.parse(fs.readFileSync(assetlinksPath,'utf8'));
    check('assetlinks template shape + explicit placeholders',
      assetlinks[0].relation.includes('delegate_permission/common.handle_all_urls')
      &&assetlinks[0].target.namespace==='android_app'
      &&assetlinks[0].target.package_name.startsWith('REPLACE_WITH_')
      &&assetlinks[0].target.sha256_cert_fingerprints[0].startsWith('REPLACE_WITH_'));
  }else{
    check('assetlinks optional when absent (template held until signing)',true);
  }
  const verifyJs=fs.readFileSync(path.join(DIR,'scripts/verify.mjs'),'utf8');
  check('v1.4.4 verify treats assetlinks as optional, parses it when present',
    verifyJs.includes('assetlinks.json optional')
    &&verifyJs.includes('existsSync(assetlinksPath)')
    &&verifyJs.includes("JSON.parse(fs.readFileSync(assetlinksPath, 'utf8'))"));
  const storeListing=fs.readFileSync(path.join(DIR,'docs/STORE-LISTING.md'),'utf8');
  check('store listing doc title/short/full/data-safety/support',
    storeListing.includes('Zaiqa — Taste Pakistan')&&storeListing.includes('Short description')
    &&storeListing.includes('Full description')&&storeListing.includes('Data safety')
    &&storeListing.includes('mhkh3200@gmail.com')&&storeListing.includes('Illustrative'));
  for(const f of ['screenshot-home.svg','screenshot-vendor.svg','screenshot-wide.svg']){
    const svg=fs.readFileSync(path.join(DIR,'public',f),'utf8');
    check(f+' labelled illustrative sample, not real',/Illustrative preview/.test(svg)&&/not a real restaurant|not real restaurants/.test(svg));
  }
  const privacyHtml=fs.readFileSync(path.join(DIR,'public/privacy.html'),'utf8');
  check('privacy covers data/third-parties/deletion',
    /Brevo/.test(privacyHtml)&&/WhatsApp/.test(privacyHtml)&&/Unsplash/.test(privacyHtml)
    &&/localStorage/.test(privacyHtml)&&/HMAC hash of your IP/.test(privacyHtml)
    &&/Delete my account/.test(privacyHtml)&&/not linked to your account/.test(privacyHtml));
  check('delete-account UI + endpoint wired, CSRF not exempt',
    appJs.includes('doDeleteAccount')&&appJs.includes('/api/auth/delete-account')
    &&appJs.includes('Delete my account')&&coreJs.includes("path==='/api/auth/delete-account'")
    &&!/authExempt[^;]*delete-account/.test(coreJs));
  check('no camera/mic/notification permission APIs; GPS tap-only',
    !/getUserMedia|Notification\.requestPermission/.test(appJs+indexHtml)
    &&appJs.includes('navigator.geolocation.getCurrentPosition')
    &&!appJs.includes('watchPosition'));
  check('apple-touch-icon + viewport + theme present',
    indexHtml.includes('apple-touch-icon')&&indexHtml.includes('viewport-fit=cover')
    &&indexHtml.includes('name="theme-color"'));
}

// v1.4.14 grand deep-test regressions
async function grandTests(){
  const store=seedStore();
  store._data.menu_items.find(m=>m.id===2).image_url='/api/uploads?key=menu%2F10%2Fxyz';
  store._data.vendors.find(v=>v.id===2).primary_image_url='/api/uploads?key=vendor%2F10%2Fabc';
  const handler=createHandler({store,env:{ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'},
    now:()=>NOW,sendEmail:async()=>{},
    blobStore:async()=>({set:async()=>{},get:async()=>new Uint8Array([1]),delete:async()=>{}})});
  const anon=client(handler);
  let r=await anon.req('GET','/api/vendors/real-karahi');
  check('v1412 uploaded menu+primary photos survive public API',
    r.data.vendor.menu.find(m=>m.id===2).image_url==='/api/uploads?key=menu%2F10%2Fxyz'
    &&r.data.vendor.primary_image_url==='/api/uploads?key=vendor%2F10%2Fabc',r.data.vendor);
  const raw=await handler(new Request('https://example.test/api/order-intents',{method:'POST',
    headers:{'Content-Type':'text/plain','x-nf-client-connection-ip':'10.7.0.9'},
    body:JSON.stringify({vendor_id:2,customer_name:'Evil',customer_phone:'03001112223',
      delivery_address:'123 Some Street Lahore',items:[{menu_item_id:2,qty:1}]})}));
  check('v1412 cross-site text/plain order refused 415, nothing recorded',
    raw.status===415&&store._data.order_intents.length===0,raw.status);
  r=await anon.req('DELETE','/health');
  check('v1412 health is GET-only',r.status===404,r.data);
  // manager session for settings/listing validation
  const mgr=client(handler);
  r=await mgr.req('POST','/api/auth/register-manager',{name:'Grand Mgr',email:'grand-mgr@example.com',password:'grand-pass-123',...CERT});
  r=await mgr.req('POST','/api/auth/verify',{email:'grand-mgr@example.com',code:r.data.dev_code});
  check('v1412 grand manager verified pending',r.status===200&&r.data.user.home==='#/manager-pending',r.data);
  for(const c of await store.list('certificates',{manager_id:r.data.user.id})) await store.update('certificates',c.id,{status:'approved'});
  r=await mgr.req('PATCH','/api/auth/profile',{location_enabled:'false',notifications_enabled:'false'});
  check('v1412 settings string false is 400, not saved as true',r.status===400,r.data);
  r=await mgr.req('PATCH','/api/auth/profile',{location_enabled:false,notifications_enabled:false});
  check('v1412 settings real false saves off',r.status===200&&r.data.user.location_enabled===false&&r.data.user.notifications_enabled===false,r.data);
  r=await mgr.req('POST','/api/manager/vendors',{name:'Grand Place',category:'Desi',city:'Lahore',
    delivery_phone:'03009998877',delivery_fee_pkr:-50,min_order_pkr:1.5});
  check('v1412 invalid delivery fee/min order 400, not silently 0',r.status===400,r.data);
  r=await mgr.req('POST','/api/manager/vendors',{name:'Grand Place',category:'Desi',city:'Lahore',
    delivery_phone:'03009998877',delivery_fee_pkr:200,min_order_pkr:500});
  const gv=r.data.id;
  check('v1412 valid vendor created for sensitive tests',r.status===201&&!!gv,r.data);
  r=await mgr.req('PATCH','/api/manager/vendors/'+gv,{name:'',delivery_phone:''});
  check('v1412 sensitive blank name/phone refused',r.status===400,r.data);
  r=await mgr.req('PATCH','/api/manager/vendors/'+gv,{open:'false'});
  check('v1412 vendor open string false is 400',r.status===400,r.data);
  const v=await store.get('vendors',gv);
  check('v1412 vendor name/phone intact after refused edits',
    v.name==='Grand Place'&&v.delivery_phone==='03009998877',v);
}


async function aiTests(){
  // Unit: intent parsing Urdu/Roman/English
  let intent=parseIntent('sasta halal chicken karahi 1500 se kam qareeb open',{categories:['Karahi','Desi'],cities:['Lahore']});
  check('v1431 intent roman urdu price/halal/cheap/near/open',intent.max_price_pkr===1500&&intent.halal_only&&intent.cheap&&intent.near&&intent.open_now&&intent.category==='Karahi',intent);
  intent=parseIntent('سبزی 500 سے کم',{categories:[],cities:[]});
  check('v1431 intent urdu script veg+price',intent.diet==='vegetarian'&&intent.max_price_pkr===500,intent);
  check('v1431 sentiment positive/negative',sentimentOf('mazedar tasty fresh').label==='positive'&&sentimentOf('cold late bad').label==='negative');
  const desc=menuDescription({name:'Chicken Karahi',category:'Karahi',price_pkr:1200,ingredients:'chicken, tomato'});
  check('v1431 menu description no invented halal',desc.description.includes('Chicken Karahi')&&!/halal/i.test(desc.description),desc);
  const eta=estimateEta({vendor:{delivery_time:'45 min',delivery_enabled:1},items:[{qty:2}],orders:[],distanceKm:3,now:NOW});
  check('v1431 eta honest range',eta.eta_min<eta.eta_max&&eta.confidence&&eta.note.includes('WhatsApp'),eta);

  const store=seedStore();
  const env={ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'};
  const handler=createHandler({store,env,now:()=>NOW,sendEmail:async()=>{},
    blobStore:async()=>({set:async()=>{},get:async()=>null,delete:async()=>{}})});
  const anon=client(handler);
  let r=await anon.req('GET','/api/ai/home?city=Lahore&hour=20');
  check('v1431 guest ai home generic cold start',r.status===200&&r.data.personal===false&&r.data.cold_start===true&&r.data.recommendations.length>0&&r.data.reorder===null,r.data);
  check('v1431 ai why explained + model honest',r.data.recommendations.every(v=>v.ai&&Array.isArray(v.ai.why))&&/not used for ranking/.test(r.data.model.llm)&&/opted-in/.test(r.data.model.trained_on),r.data.model);
  r=await anon.req('POST','/api/ai/search',{query:'halal chicken karahi under 1500',city:'Lahore'});
  check('v1431 smart search exact halal price',r.status===200&&r.data.exact_match===true&&r.data.vendors.some(v=>v.slug==='real-karahi')&&r.data.intent.max_price_pkr===1500,r.data);
  check('v1431 guest search records nothing',(await store.list('ai_events')).length===0);
  // v1.4.32 regression: "sasta karahi" (cheap => under PKR 600, no
  // karahi that cheap) must fall back to closest places, never 0 with
  // a "closest shown" note. Sample-only catalogue = live bug shape.
  r=await anon.req('POST','/api/ai/search',{query:'sasta karahi',city:''});
  check('v1432 sasta karahi closest fallback not zero',r.status===200&&r.data.exact_match===false&&r.data.closest_match===true&&r.data.count>0&&r.data.vendors.length===r.data.count&&/closest/.test(r.data.note),r.data);
  r=await anon.req('POST','/api/ai/search',{query:'sasta karahi',city:'Peshawar'});
  check('v1432 sasta karahi in city closest first',r.status===200&&r.data.count>0&&r.data.vendors[0].city==='Peshawar',r.data);
  r=await anon.req('POST','/api/ai/search',{query:'sasta karahi',city:'Quetta'});
  check('v1432 sasta karahi empty city falls back everywhere',r.status===200&&r.data.count>0&&r.data.closest_match===true,r.data);
  // v1.4.70 QA: halal hard filter, nonsense no-results, Popular city
  r=await anon.req('POST','/api/ai/search',{query:'halal nihari',city:''});
  check('v1470 halal search never shows unverified closest',r.status===200&&r.data.vendors.every(v=>v.halal_verified||v.halal_declared),r.data);
  r=await anon.req('POST','/api/ai/search',{query:'xyzabc qwerty',city:''});
  check('v1470 nonsense search honest no results',r.status===200&&r.data.count===0&&r.data.vendors.length===0&&r.data.closest_match===false&&/No restaurants match/.test(r.data.note),r.data);
  r=await anon.req('GET','/api/ai/home?city=Peshawar&hour=20');
  check('v1470 popular respects chosen city',r.status===200&&r.data.recommendations.length>0&&r.data.recommendations.every(v=>v.city==='Peshawar')&&/Peshawar/.test(r.data.heading),r.data);
  r=await anon.req('POST','/api/ai/event',{event_type:'view',vendor_id:2});
  check('v1431 guest event not recorded',r.status===200&&r.data.recorded===false&&(await store.list('ai_events')).length===0,r.data);
  for(const p of ['/api/manager/ai?vendor_id=2','/api/admin/ai','/api/ai/settings']){
    const gr=await anon.req('GET',p);
    check('v1431 guest blocked '+p,gr.status===401,gr.status);
  }
  r=await anon.req('POST','/api/ai/cart',{vendor_id:2,items:[{menu_item_id:2,qty:1}],distance_km:2.5});
  check('v1431 cart eta, no sample addons leak',r.status===200&&r.data.eta&&r.data.eta.eta_max>r.data.eta.eta_min,r.data);
  r=await anon.req('POST','/api/ai/cart',{vendor_id:1,items:[{menu_item_id:1,qty:1}]});
  check('v1431 sample cart ai off ordering',r.status===200&&r.data.eta===null&&r.data.add_ons.length===0,r.data);

  const mkCustomer=async(email)=>{
    const c=client(handler);
    let x=await c.req('POST','/api/auth/register-customer',{name:'AI Cust',email,password:'password123'});
    x=await c.req('POST','/api/auth/verify',{email,code:x.data.dev_code});
    return {c,id:x.data.user.id,user:x.data.user};
  };
  const a=await mkCustomer('ai-a@example.com');
  const b=await mkCustomer('ai-b@example.com');
  check('v1431 ai default on in profile',a.user.ai_enabled===true,a.user);
  await store.insert('order_intents',{vendor_id:2,customer_id:a.id,customer_name:'A',customer_phone:'03001234567',
    delivery_address:'x',items_json:JSON.stringify([{menu_item_id:2,name:'Chicken Karahi',price_pkr:1200,qty:1}]),
    subtotal_pkr:1200,delivery_fee_pkr:150,grand_total_pkr:1350,payment_method:'Cash on Delivery',status:'delivered'});
  await store.insert('saved_vendors',{user_id:a.id,vendor_id:2});
  r=await a.c.req('GET','/api/ai/home?city=Lahore&hour=20');
  check('v1431 personal picks + reorder own data',r.status===200&&r.data.personal===true&&r.data.reorder&&r.data.reorder.vendor_id===2&&r.data.recommendations[0].id===2,r.data);
  r=await b.c.req('GET','/api/ai/home?city=Lahore&hour=20');
  check('v1431 isolation other customer no reorder/personal',r.status===200&&r.data.personal===false&&r.data.reorder===null,r.data);
  r=await a.c.req('POST','/api/ai/search',{query:'karahi',city:'Lahore'});
  check('v1431 opted-in search recorded own only',r.status===200&&(await store.list('ai_events',{user_id:a.id})).length===1&&(await store.list('ai_events',{user_id:b.id})).length===0);
  r=await a.c.req('GET','/api/manager/ai?vendor_id=2');
  check('v1431 customer blocked manager ai (403 wrong_role)',r.status===403,r.status);
  r=await a.c.req('GET','/api/admin/ai');
  check('v1431 customer blocked admin ai (403 wrong_role)',r.status===403,r.status);
  // opt-out
  r=await a.c.req('POST','/api/ai/settings',{ai_enabled:false});
  check('v1431 opt-out saved',r.status===200&&r.data.ai_enabled===false,r.data);
  r=await a.c.req('GET','/api/ai/home?city=Lahore&hour=20');
  check('v1431 opt-out generic no reorder',r.data.personal===false&&r.data.reorder===null,r.data);
  const evBefore=(await store.list('ai_events',{user_id:a.id})).length;
  r=await a.c.req('POST','/api/ai/search',{query:'karahi',city:'Lahore'});
  check('v1431 opt-out search not recorded',(await store.list('ai_events',{user_id:a.id})).length===evBefore);
  // delete AI data
  r=await a.c.req('DELETE','/api/ai/data');
  check('v1431 delete ai data + off',r.status===200&&r.data.ai_enabled===false&&(await store.list('ai_events',{user_id:a.id})).length===0,r.data);
  // manager insights: register manager, assign vendor 2 manager_id update
  const mgr=client(handler);
  r=await mgr.req('POST','/api/auth/register-manager',{name:'AI Mgr',email:'ai-mgr@example.com',password:'managerpass123',...CERT});
  r=await mgr.req('POST','/api/auth/verify',{email:'ai-mgr@example.com',code:r.data.dev_code});
  const mgrId=r.data.user.id;
  for(const c of await store.list('certificates',{manager_id:mgrId})) await store.update('certificates',c.id,{status:'approved'});
  await store.update('vendors',2,{manager_id:mgrId});
  r=await mgr.req('GET','/api/manager/ai?vendor_id=2');
  check('v1431 manager insights own restaurant',r.status===200&&r.data.insights.demand.orders_total>=1&&r.data.insights.top_dishes.some(d=>d.name==='chicken karahi'),r.data);
  check('v1431 manager ai no customer pii',!JSON.stringify(r.data).includes('03001234567'));
  r=await mgr.req('GET','/api/manager/ai?vendor_id=4');
  check('v1431 manager ai other vendor blocked',r.status===404,r.status);
  r=await mgr.req('POST','/api/manager/ai-description',{vendor_id:2,name:'Chicken Karahi',category:'Karahi',price_pkr:1200,ingredients:'chicken, tomato'});
  check('v1431 manager description draft',r.status===200&&r.data.description.includes('Chicken Karahi'),r.data);
  // admin risk
  const owner=client(handler);
  r=await owner.req('POST','/api/auth/login',{email:'owner@example.com',password:OWNER_PW});
  r=await owner.req('POST','/api/auth/login-verify',{email:'owner@example.com',code:r.data.dev_code});
  await store.insert('reviews',{vendor_id:2,customer_id:a.id,order_id:1,overall:5,comment:'best best best',status:'active',verified_order:1});
  await store.insert('reviews',{vendor_id:2,customer_id:b.id,order_id:2,overall:5,comment:'best best best',status:'active',verified_order:1});
  r=await owner.req('GET','/api/admin/ai');
  check('v1431 admin risk duplicate review signal',r.status===200&&r.data.risks.some(x=>x.kind==='duplicate_reviews')&&/never auto/.test(r.data.note),r.data);
  // static UI
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const css=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const vc=JSON.parse(fs.readFileSync(path.join(DIR,'vercel.json'),'utf8'));
  check('v1431 ui for-you/smart/reorder/profile/manager/admin',appJs.includes('For you')&&appJs.includes('aiExampleSearch')&&appJs.includes('aiReorder')&&appJs.includes('Delete my AI data')&&appJs.includes("['ai','AI insights']")&&appJs.includes("['ai','AI risk']")&&css.includes('.ai-panel'));
  check('v1431 ai rewrite within function cap',JSON.stringify(vc.rewrites).includes('/api/ai/:b'));
  check('v1432 friendly closest/empty/error copy',appJs.includes('shown.length?')&&appJs.includes('No places to show for this yet')&&appJs.includes('Sorry — that did not load')&&appJs.includes('your cart and account are safe'));
  const apiFiles=[]; const walk=(d)=>{ for(const e of fs.readdirSync(d,{withFileTypes:true})){ const f=path.join(d,e.name); if(e.isDirectory())walk(f); else if(e.name.endsWith('.mjs'))apiFiles.push(f); } };
  walk(path.join(DIR,'api'));
  check('v1431 api function files <=11',apiFiles.length<=11,apiFiles.length);
}

await aiTests();
await handlerTests();
await grandTests();
await v1419Tests();
await v1420Tests();
await pgTests();
await scriptTests();
check('admin setup page password fields + route',fs.readFileSync(path.join(DIR,'public/app.js'),'utf8').includes("route==='admin-setup'")
    &&fs.readFileSync(path.join(DIR,'public/app.js'),'utf8').includes('autocomplete="new-password"')
    &&!fs.readFileSync(path.join(DIR,'public/app.js'),'utf8').includes('First-time admin setup')
    &&fs.readFileSync(path.join(DIR,'public/app.js'),'utf8').includes('New admin password (8+ characters)')
    &&fs.readFileSync(path.join(DIR,'public/app.js'),'utf8').includes('minlength="8"'));
  check('admin accounts UI create/delete-test',fs.readFileSync(path.join(DIR,'public/app.js'),'utf8').includes('adminCreateAccount')
    &&fs.readFileSync(path.join(DIR,'public/app.js'),'utf8').includes('Delete old test accounts'));
  check('home no undefined realAll crash', !fs.readFileSync(path.join(DIR,'public/app.js'),'utf8').includes('realAll'));
{
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const stylesCss=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const coreJs=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
  check('v1.3.8 plans single source no hardcoded fallback',!appJs.includes('Basic 30 days PKR 1,500')&&appJs.includes('No plans are published right now')&&appJs.includes('fetchPlans()'));
  check('v1.3.8 reviews+audit visible',appJs.includes('/api/admin/audit-log')&&appJs.includes('Audit log (${auditLog.log.length})')&&appJs.includes('Reviews — moderation (${reviews.reviews.length})')&&appJs.includes("['reviews','Reviews'"));
  check('v1.3.8 audit entries written',coreJs.includes("'plan_created'")&&coreJs.includes("'review_'+adminReview[2]")&&coreJs.includes("'payment_submitted'"));
  check('v1.3.8 saved nav customer only',appJs.includes("querySelectorAll('[data-bnav=\"saved\"]')"));
  check('v1.3.8 customer orders/settings',appJs.includes('My orders')&&appJs.includes('/api/account/orders')&&appJs.includes('/api/auth/profile')&&coreJs.includes("path==='/api/account/orders'"));
  check('v1.3.8 bottom nav clearance + loading spinner',stylesCss.includes('132px + env(safe-area-inset-bottom')&&stylesCss.includes('.spinner')&&appJs.includes('loading-box'));
  check('v1.3.8 login code copy conditional',appJs.includes('health.email_codes_available')&&appJs.includes('Sign in with your email and password.'));
  const schemaSql=fs.readFileSync(path.join(DIR,'lib/schema-sql.mjs'),'utf8');
  check('v1.3.8 customer_id column before its index (old DB heal)',schemaSql.indexOf('ADD COLUMN IF NOT EXISTS customer_id')>-1&&schemaSql.indexOf('ADD COLUMN IF NOT EXISTS customer_id')<schemaSql.indexOf('idx_order_intents_customer'));
  check('v1.4.0 sample add-to-cart disabled',appJs.includes('WhatsApp order off — sample')&&appJs.includes('dishes cannot be added to the cart')&&appJs.includes('cartElsewhere'));
  check('v1.4.0 review copy role-aware',appJs.includes('Reviews are off for sample listings')&&appJs.includes('Sign in as a customer to write a review')&&appJs.includes('reviews are for customer accounts only'));
  const updateJs2=fs.readFileSync(path.join(DIR,'public/update.js'),'utf8');
  check('v1.4.0 update indicator no false badge',updateJs2.includes('latest = null; hideBanner()')&&updateJs2.includes('if (remote && !isNewer(remote, APP_VERSION)) latest = null'));
  check('v1.4.0 admin assign staff UI/API',appJs.includes('adminAssignStaff')&&appJs.includes('Assign staff')&&coreJs.includes('assign-staff'));
  check('v1.4.0 reviews customer-only + flag signed-in',coreJs.includes('Reviews are for customer accounts only')&&coreJs.includes('sign in to report a review'));
  check('v1.4.0 notifications UI + mark read',appJs.includes('myNotifs')&&appJs.includes('markNotifsRead')&&appJs.includes('/api/notifications/read'));
  check('v1.4.0 manager real update-requests/reports/gallery',coreJs.includes("path==='/api/manager/update-requests'")&&coreJs.includes("path==='/api/manager/reports'")&&coreJs.includes('gallery_all'));
  check('v1.4.0 admin reports resolve + orders + export UI',appJs.includes('adminReport')&&appJs.includes('adminExport'));
  check('v1.4.0 rating subscores + approved-not-public warning',coreJs.includes('rating_food')&&appJs.includes('NOT public yet'));
  check('v1.4.0 email-paused register/forgot copy',appJs.includes('New registration is paused')&&appJs.includes('Password reset by email is paused'));
  check('v1.4.2 admin/staff nav highlight + aria-current',appJs.includes("'admin':'manager'")&&appJs.includes("setAttribute('aria-current','page')")&&stylesCss.includes('.bottomnav a.active{background:var(--mint)'));
  check('v1.4.2 desktop nav replaces bottom nav overlap',fs.readFileSync(path.join(DIR,'public/index.html'),'utf8').includes('desktop-nav')&&stylesCss.includes('@media(min-width:901px)')&&stylesCss.includes('.bottomnav{display:none}'));
  check('v1.4.2 tab overflow + active scroll',appJs.includes("scrollIntoView({block:'nearest',inline:'center'")&&stylesCss.includes('scroll-snap-type:x proximity')&&appJs.includes('aria-selected'));
  check('v1.4.5 Assign plan button+modal wired to backend',appJs.includes('adminAssignPlan')&&appJs.includes('>Assign plan</button>')&&appJs.includes('/assign-plan')&&coreJs.includes('assign-plan'));
  check('v1.4.5 SAMPLE public exception labelled, real no-plan not public',appJs.includes('No plan needed')&&appJs.includes('Public exception · ordering off')&&appJs.includes('Not public')&&appJs.includes('Assign plan'));
  check('v1.4.6 cart route + page (empty/items/checkout)',appJs.includes("route==='cart'")&&appJs.includes('renderCartPage')&&appJs.includes('Your cart is empty')&&appJs.includes('<h3>Checkout</h3>')&&appJs.includes('placeWhatsAppOrder()'));
  const indexHtml146=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  check('v1.4.6 Cart + Track order links in header and bottom nav',indexHtml146.split('#/cart').length===3&&indexHtml146.split('#/track').length===3&&indexHtml146.includes('data-bnav="cart"')&&indexHtml146.includes('data-bnav="track"')&&indexHtml146.includes('>Orders</span>'));
  check('v1.4.6 cart/track nav public+customer, active state',appJs.includes('[data-bnav="cart"],[data-bnav="track"]')&&appJs.includes("'cart':'cart'")&&appJs.includes("'track':'track'")&&appJs.includes('updateCartNav'));
  check('v1.4.2 state-aware buttons',appJs.includes('aria-pressed')&&appJs.includes("v.status==='pending'")&&appJs.includes('Make unavailable'));
  check('v1.4.2 sticky header offset + title first',appJs.includes('syncHeaderHeight')&&stylesCss.includes('top:calc(var(--header-h)')&&appJs.slice(appJs.indexOf('async function render()')).indexOf('Title first')<appJs.slice(appJs.indexOf('async function render()')).indexOf('await refreshMe()'));

  const indexHtml147=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const styles147=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  check('v1.4.7 guest nav simple Login/Register, no dashboard links in index',indexHtml147.includes('data-guest-only')&&indexHtml147.includes('>Login</span>')&&!indexHtml147.includes('href="#/register"')&&!indexHtml147.includes('#/manager')&&!indexHtml147.includes('#/admin')&&indexHtml147.includes('#/offers')&&indexHtml147.includes('For restaurants'));
  check('v1.4.40 dashboard link inside Profile by role',appJs.includes("me.role==='owner'?'<a class=\"btn\" href=\"#/admin\">Admin dashboard</a>'")&&appJs.includes("me.role==='manager'?'<a class=\"btn\" href=\"#/manager\">Manager dashboard</a>'")&&appJs.includes('data-guest-only')&&appJs.includes('data-user-only'));
  check('v1.4.7 settings UI phone/theme/location/notifications/language',appJs.includes('Contact number')&&appJs.includes('name="theme_preference"')&&appJs.includes('System (match device)')&&appJs.includes('name="location_enabled"')&&appJs.includes('used only when you tap')&&appJs.includes('name="notifications_enabled"')&&appJs.includes('name="language_preference"'));
  check('v1.4.7 theme persist + system scheme + dark css',appJs.includes("localStorage.getItem('zaiqa-theme')")&&appJs.includes("prefers-color-scheme: dark")&&styles147.includes('[data-theme="dark"]')&&indexHtml147.includes('zaiqa-theme'));
  check('v1.4.7 location off clears city, language ur rtl',appJs.includes("localStorage.getItem('zaiqa-location')")&&appJs.includes('Location is off')&&appJs.includes("document.documentElement.dir=ur?'rtl':'ltr'")&&appJs.includes('NAV_UR'));
  check('v1.4.38 danger zone after logout, delete truly last',appJs.indexOf('${deleteBox}`;')>appJs.indexOf('<h3>Log out</h3>')&&appJs.indexOf('onclick="logout()"')>appJs.indexOf('<h3>Log out</h3>'));
  check('v1.4.7 backend settings columns + migration',coreJs.includes('normalizeContactPhone')&&coreJs.includes('theme_preference')&&fs.existsSync(path.join(DIR,'db/migrations/20261229213000_account_settings.sql'))&&fs.readFileSync(path.join(DIR,'lib/schema-sql.mjs'),'utf8').includes('ADD COLUMN IF NOT EXISTS theme_preference'));
  check('v1.4.8 register choice Order food / I own a restaurant, no admin option',appJs.includes('>Order food</button>')&&appJs.includes('>I own a restaurant</button>')&&appJs.includes("'/api/auth/register-manager'")&&!appJs.includes('Register as admin')&&!appJs.includes('>Admin</button>'));
  check('v1.4.40 one Login routes each role to its home',appJs.includes('location.hash=roleHomeHash(j.user); // one simple Login for all')&&appJs.includes("r==='owner'?'#/admin'")&&appJs.includes("r==='manager'||r==='staff')?'#/manager':'#/account'"));
  check('v1.4.8 manager onboarding checklist EN+Urdu in Profile',appJs.includes('Your restaurant — next steps')&&appJs.includes('loadOnboarding')&&appJs.includes('/api/manager/onboarding')&&appJs.includes('ریسٹورنٹ شامل کریں'));
  check('v1431 register manager deep-link + health fail-open + admin no-password UI',appJs.includes('#/register?role=manager')&&appJs.includes('health.email_codes_available===false')&&appJs.includes('no password needed')&&!appJs.includes('Create manager, staff or customer accounts directly with a password'));
  check('v1.4.8 staff invite-only copy + manager self-register backend',appJs.includes('Invited by Zaiqa or your manager?')&&coreJs.includes('MANAGER_SELF_REGISTER = true')&&coreJs.includes('manager_registered'));
  check('v1.4.9 public Plans page + links home/register',appJs.includes('Plans &amp; pricing')&&appJs.includes('Live prices for restaurants')&&!appJs.includes('Plans are only for restaurant managers')&&indexHtml147.includes('#/offers')&&appJs.includes('Own a restaurant?')&&appJs.includes('no account needed'));
  check('v1.4.9 admin/dialog contrast both themes',styles147.includes('.dash-main .panel,.dash-main .card{background:var(--card);color:var(--ink)')&&styles147.includes('#zqModal>div,.zq-modal-card{background:var(--card) !important;color:var(--ink) !important}')&&appJs.includes("background:var(--card);color:var(--ink);border-radius:16px"));
  check('v1.4.9 search relevance + test hide backend',coreJs.includes('relevance[v.id]>=90')&&coreJs.includes('isTestVendor')&&appJs.includes('resultCount'));
  check('v1.3.6 responsive kept',stylesCss.includes('v1.3.6 responsive audit')&&stylesCss.includes('overflow-x:clip'));
}
// v1.4.10 written-options order audit (static sequence checks)
{
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const seq=(hay,needles)=>{ let pos=-1; for(const n of needles){ const i=hay.indexOf(n,pos+1); if(i<0) return false; pos=i; } return true; };
  const navKeys=(cls)=>{ const a=indexHtml.indexOf(cls); const slice=indexHtml.slice(a,indexHtml.indexOf('</nav>',a));
    return [...slice.matchAll(/data-bnav="([^"]+)"/g)].map(m=>m[1]).join(','); };
  check('v1.4.10 desktop nav order',navKeys('desktop-nav')==='home,saved,offers',navKeys('desktop-nav'));
  check('v1.4.52 bottom nav order Home/Saved/Cart/Orders/Login-Profile',navKeys('bottomnav')==='home,saved,cart,track,login,profile',navKeys('bottomnav'));
  const aboutHub=appJs.slice(appJs.indexOf('function renderAbout()'),appJs.indexOf('function renderContact()'));
  check('v1450 no global footer in shell, About hub order, Account deletion last legal link',
    !indexHtml.includes('<footer')&&seq(aboutHub,['#/contact','#/privacy','#/terms','/delete-account.html'])&&!aboutHub.includes('#/offers')&&!aboutHub.includes('#/download')&&!aboutHub.includes('subscribe(event)'));
  const profile=appJs.slice(appJs.indexOf('function renderAccount()'),appJs.indexOf('async function loadOnboarding()'));
  check('v1.4.38 profile order, Danger zone delete truly last panel',
    seq(profile,['<h3>My orders</h3>','<h3>Notifications</h3>','<h3>Settings</h3>','<h3>Change password</h3>','<h3>Privacy &amp; terms</h3>','<h3>Log out</h3>','${deleteBox}`;']));
  const login=appJs.slice(appJs.indexOf('async function renderLogin(my)'),appJs.indexOf('window.doLogin='));
  check('v1.4.10 login note before fields, forgot/register after',
    seq(login,['${codeCopy}','<label>Email</label>','<label>Password</label>','Forgot your password?','Register here']));
  const register=appJs.slice(appJs.indexOf('async function renderRegister(my)'),appJs.indexOf('window.regChoice='));
  check('v1.4.10 register note+fields order, verify before staff',
    seq(register,['New registration is paused','<label for="regName">Name</label>','<label for="regEmail">Email</label>','<label for="regPassword">Password (8+ characters)</label>','id="verifyPanel"','Invited by Zaiqa or your manager?']));
  check('v1.4.10 vendor call primary, share/contact/report grouped in More in sequence',
    seq(appJs,['class="call"',"menuButton('More'"])&&seq(appJs,['shareVendor(${v.id})','Contact Zaiqa</a>','reportListing(${v.id}']));
  check('v1.4.10 review rating order matches rating cards',
    seq(appJs,['<label>Overall (1-5)</label>','<label>Food (1-5)</label>','<label>Hygiene (1-5)</label>','<label>Value (1-5)</label>','<label>Delivery (1-5)</label>']));
  const payIdx=[...appJs.matchAll(/id="ordPay"/g)].map(m=>m.index);
  const noteIdx=[...appJs.matchAll(/id="ordNotes"/g)].map(m=>m.index);
  check('v1.4.10 checkout payment before optional instructions (vendor + cart page)',
    payIdx.length===2&&noteIdx.length===2&&payIdx[0]<noteIdx[0]&&payIdx[1]<noteIdx[1]
    && seq(appJs,['<input id="ordName"','<input id="ordPhone"','<input id="ordAddress"','<select id="ordPay"','<input id="ordNotes"']));
  check('v1.4.10 cart actions continue/track visible, clear grouped in More after',
    seq(appJs,['Browse more restaurants</a>','Track order</a>',"menuButton('More'",'Clear cart</button>']));
  const tabKeys=(fn)=>{ const a=appJs.indexOf('const items=[',appJs.indexOf(fn)); const line=appJs.slice(a,appJs.indexOf('];',a));
    return [...line.matchAll(/\['([a-z]+)','[A-Z]/g)].map(m=>m[1]).join(','); };
  check('v1.4.40 manager tab order status-orders-menu-plan-ai',
    tabKeys('function paintManager()')==='overview,orders,menu,certificates,payments,ai,details,hours,gallery,requests,reviews,reports,staff',
    tabKeys('function paintManager()'));
  check('v1.4.40 admin tab order overview-approvals-restaurants-accounts',
    tabKeys('function paintAdmin()')==='overview,approvals,vendors,managers,plans,payments,locations,ai,reports,orders,reviews,messages,audit',
    tabKeys('function paintAdmin()'));
  check('v1.4.10 staff tabs orders before menu',
    seq(appJs,["['orders','Orders'","['menu','Menu availability'"]));
  check('v1.4.40 role badge + name + logout last in dash shell',
    appJs.includes('roleBadgeHtml()')&&appJs.includes('dash-side-foot')&&appJs.includes('Profile &amp; settings')
    &&seq(appJs,['Profile &amp; settings','View as customer','dash-logout']));
  check('v1.4.40 team nav hides customer clutter, account names role',
    appJs.includes('[data-bnav="offers"]')&&appJs.includes('teamRole')&&appJs.includes('roleHomeLabel(me)'));
  check('v1.4.40 wrong-role panel + cart/track guards',
    appJs.includes('wrongRolePanel')&&appJs.includes("wrongRolePanel('Admin dashboard')")
    &&appJs.includes("wrongRolePanel('Manager dashboard')")&&appJs.includes("wrongRolePanel('Your cart')"));
  check('v1.4.40 customer quick sequence + manager/admin quick sequence',
    seq(appJs,['Browse restaurants','Saved places','Track order'])
    &&appJs.includes('#/manager?tab=payments')&&appJs.includes('#/admin?tab=approvals'));
  check('v1.4.40 server home per role in core',
    fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8').includes("const roleHome=(role)=>role==='owner'?'#/admin'"));
  check('v1.4.10 admin users before clean-test, audit log before backup',
    seq(appJs,['<h3>Users</h3>','<h3>Clean old test accounts</h3>'])
    && seq(appJs,['<h3>Audit log','<h3>Backup export</h3>']));
  check('v1.4.10 admin vendor decision before assign, emergency last',
    seq(appJs,['>Approve</button>','>Assign manager</button>','>Rename (emergency)</button>']));
  check('v1411 mark-real guided modal + cleanup guidance',
    appJs.includes('Real restaurant name (no SAMPLE/TEST)')&&appJs.includes('Manager account ID (see Accounts)')
    &&appJs.includes('Not marked real: ')&&appJs.includes('Test-residue cleanup order'));
}
// v1.3.4 attraction images + frontend bug sweep (static)
{
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const stylesCss=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const coreJs=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
  check('hero real food photo labelled illustrative + eager',indexHtml.includes('images.unsplash.com/photo-1589302168068')&&indexHtml.includes('Illustrative food photo')&&indexHtml.includes('fetchpriority="high"'));
  check('sample cards labelled sample photo, not fake restaurant photo',appJs.includes('Sample photo')&&appJs.includes('not a real restaurant')&&appJs.includes('CAT_HERO'));
  check('images safe-src + lazy + alt + dimensions',appJs.includes('function safeImgSrc')&&appJs.includes('width="800" height="520"')&&appJs.includes('referrerpolicy="no-referrer"'));
  check('menu dish photos shown with fallback thumb',appJs.includes('menu-thumb')&&appJs.includes('m.image_url'));
  check('gallery upload in manager UI + caption figures',appJs.includes("uploadFile('gallery'")&&appJs.includes('gallery-fig'));
  check('home no per-vendor detail fetch storm',!appJs.includes('detailsCache.clear()')&&appJs.includes('matched_dishes'));
  check('cart cleared after recorded order + WhatsApp fallback link',appJs.includes('Order recorded')&&appJs.includes('Open WhatsApp to send it'));
  check('no undefined success messages',!appJs.includes("' ✓ '+j.message"));
  check('no window.prompt anywhere',!appJs.includes('window.prompt(')&&appJs.includes('beforeinstallprompt')&&appJs.includes('downloadPanel'));
  check('plans page no invented fallback prices',!appJs.includes('Featured:{days:90,price:9000}'));
  check('signed-in CSRF also for contact/order/report',coreJs.includes('no cross-site posts as you')&&appJs.includes("'X-CSRF-Token':csrfToken"));
  check('sample ribbon + hero photo styles',stylesCss.includes('.sample-ribbon')&&stylesCss.includes('.hero-art img'));
  // v1.4.18 live-bug fixes
  check('v1.4.18 clear search preserves city',appJs.includes('window.clearSearch')&&appJs.includes('Clear search')&&!/clearFilters=\(\)=>\{[^}]*state\.city=''/.test(appJs));
  check('v1.4.18 vendor 404 friendly + support email',appJs.includes('Restaurant not found')&&appJs.includes('mailto:mhkh3200@gmail.com')&&appJs.includes('Support email:'));
  check('v1.4.18 toast dismiss + route dismiss',appJs.includes('dismissToast')&&appJs.includes('toast-close')&&appJs.includes("addEventListener('hashchange'"));
  check('v1.4.18 password show/hide + hints',appJs.includes('enhancePasswordFields')&&appJs.includes('pw-toggle')&&appJs.includes('Passwords match'));
  check('v1.4.18 plans yearly totals',appJs.includes('per year if renewed all year')&&appJs.includes('*365/'));
  check('v1.4.18 single card + map pill cap',appJs.includes('grid-single')&&stylesCss.includes('.grid-single')&&stylesCss.includes('.map-pill{max-width'));
  const mf17=JSON.parse(fs.readFileSync(path.join(DIR,'public/site.webmanifest'),'utf8')); check('v1.4.18 PNG icons/screenshots in manifest',mf17.icons.some(i=>i.src==='/icon-512.png'&&i.type==='image/png')&&mf17.screenshots.some(i=>i.src.endsWith('.png')));
  const vc=JSON.parse(fs.readFileSync(path.join(DIR,'vercel.json'),'utf8'));
  check('v1.4.20 no SPA catch-all rewrite (real 404, no soft-404)',!vc.rewrites.some(r=>String(r.source).includes('index.html'))&&vc.rewrites.length>=1&&fs.existsSync(path.join(DIR,'public/404.html')));
  const updateJs18=fs.readFileSync(path.join(DIR,'public/update.js'),'utf8');
  check('v1.4.18 stale update auto-applies once, banner below header',updateJs18.includes('maybeAutoApply')&&updateJs18.includes('zaiqa-auto-update-attempted')&&updateJs18.includes('var(--header-h')&&updateJs18.includes('userBusy'));
  check('v1.4.18 search loading no stale + cross-city suggestion',appJs.includes('homeSeq')&&appJs.includes('Searching for')&&appJs.includes('cross-city')&&appJs.includes('Search all Pakistan')&&appJs.includes('loadVendors({city:'));
  check('v1.4.18 clear semantics keep city separate',appJs.includes('Remove only the search text')&&appJs.includes('your city stays')&&appJs.includes('const hasFilters=!!(state.cat'));
  check('v1.4.18 wordmark + header Cart/Track + header observer',indexHtml.includes('class="wordmark">Zaiqa')&&indexHtml.includes('header-action')&&indexHtml.split('data-bnav="cart"').length===3&&appJs.includes('ResizeObserver'));
  check('v1.4.18 closed dot + no-phone not link + map loading',stylesCss.includes('.map-live.status-closed .status-dot')&&appJs.includes('no-phone')&&!appJs.includes('href="#/contact">No phone listed')&&appJs.includes('map-loading')&&appJs.includes('map-loaded'));
  check('v1.4.18 signed-in auth notice + plans contrast',appJs.includes('signedInNotice')&&appJs.includes('already signed in as')&&stylesCss.includes('.deal-card .muted{color:#fff'));
  // v1.4.19 P1 fixes (static UI)
  check('v1.4.19 cart vendor switch warns, never silent clear',appJs.includes('cartElsewhere')&&appJs.includes('Clear old cart and add')&&appJs.includes('Your cart is from')&&appJs.includes('cartSwitchClear')&&!appJs.includes("if(cartVendorId!==v.id||v.is_sample){ for(const k of Object.keys(cart)) delete cart[k]"));
  check('v1.4.19 staff list + revoke UI',appJs.includes('/api/manager/staff?vendor_id=')&&appJs.includes('revokeStaff')&&appJs.includes('Your staff')&&appJs.includes('setup code pending'));
  check('v1.4.19 unverified verify/resend UI',appJs.includes('Already registered but not verified yet?')&&appJs.includes('doLoginVerifyEmail')&&appJs.includes('doResendCode')&&appJs.includes('Send a new setup code')&&appJs.includes('Verify your email'));
  check('v1.4.19 order idempotency + status honesty UI',appJs.includes('client_request_id:reqId')&&appJs.includes('zaiqa-order-req')&&appJs.includes('not confirmed yet')&&appJs.includes('statusLabel')&&appJs.includes('already recorded — no second order'));
  check('v1.4.19 certificates badge + admin view UI',appJs.includes('certificate approved by Zaiqa')&&appJs.includes('View certificate file')&&appJs.includes('File stays private'));
  check('v1.4.19 plan banked UI',appJs.includes('day(s) banked — clock starts on Zaiqa approval')&&appJs.includes('days banked until approval'));
  check('v1.4.19 review restore clears reports UI',appJs.includes('Restore (clears reports)')&&appJs.includes('report(s)'));
  check('v1.4.19 update preserves forms',updateJs18.includes('formDirty')&&updateJs18.includes('snapshotForms')&&updateJs18.includes('restoreForms')&&updateJs18.includes('zaiqa-form-snapshot')&&updateJs18.includes('Your typed details stay'));
  const core19=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
  check('v1.4.19 core P1 guards',core19.includes('subscription_pending_days')&&core19.includes('REVIEW_FLAG_THRESHOLD=3')&&core19.includes('setup_pending')&&core19.includes('client_request_id')&&core19.includes("visibility")&&core19.includes("'pending'")&&core19.includes('JSON object body required'));

  // v1.4.20 offline requirements (guest vs permanent user)
  const swJs=fs.readFileSync(path.join(DIR,'public/sw.js'),'utf8');
  check('v1.4.20 offline guest cached home/menus/plans/search',appJs.includes('offCachedVendors')&&appJs.includes('vendorDetails')&&appJs.includes("path==='/api/plans'")&&appJs.includes('Guest — showing saved restaurants, menus, plans and help'));
  check('v1.4.20 offline permanent profile/saved/orders/track snapshot',appJs.includes('offStorePrivate')&&appJs.includes("path==='/api/account/orders'")&&appJs.includes('Last saved order status')&&appJs.includes('restore their own saved profile offline'));
  check('v1.4.20 offline dashboard snapshot read-only decisions',appJs.includes("path.indexOf('/api/manager/')===0||path.indexOf('/api/admin/')===0")&&appJs.includes('applyOfflineGuards')&&appJs.includes('approvals, payments and status changes cannot be done offline'));
  check('v1.4.20 offline queue drafts sync, order never fake placed',appJs.includes('OFF_QUEUE_KEY')&&appJs.includes('syncOfflineQueue')&&appJs.includes('NOT placed yet')&&appJs.includes('Save order draft — send when online')&&appJs.includes('client_request_id'));
  check('v1.4.20 offline blocked auth/payment/status/delete',appJs.includes('offBlockedReason')&&appJs.includes('Order status changes need internet')&&appJs.includes('nothing was deleted offline')&&appJs.includes('Login, register and password changes need internet'));
  check('v1.4.20 offline banner stamps + stale warning',appJs.includes('offlineBanner')&&appJs.includes('Last updated:')&&appJs.includes('over a day old')&&stylesCss.includes('#offlineBanner'));
  check('v1.4.20 SW public cache only, private never cached',swJs.includes('PUBLIC_CACHE')&&swJs.includes('Private API + version: network only, never cached')&&swJs.includes('X-Zaiqa-Offline'));
  check('v1.4.20 offline snapshot cleared on logout/delete',appJs.includes('offClearPrivate')&&appJs.includes("path==='/api/auth/logout'||path==='/api/auth/delete-account'"));

  // v1.4.23 market cleanup: customers see food first; internal details hidden.
  check('v1422 dead routes via rewrites within function cap',JSON.stringify(vc.rewrites).includes('/api/newsletter/:b')&&JSON.stringify(vc.rewrites).includes('/api/account/:b')&&fs.readFileSync(path.join(DIR,'lib/adapter.mjs'),'utf8').includes('__zq'));
  check('v1421 offline panel hidden online',appJs.includes('if(offOnline && !offQueue().length) return')&&!appJs.includes('Offline copy ready'));
  check('v1421 home clean no download/newsletter panels',!appJs.includes('Stay in the loop')&&!appJs.includes('market-cta')&&indexHtml.includes('For restaurants'));
  check('v1421 private snapshot stripped+expiry',appJs.includes('offStripPrivate')&&appJs.includes('24*3600*1000')&&appJs.includes('tracking_token_hash'));
  check('v1421 inline args quote-safe + login creds not global',appJs.includes('function encArg')&&!appJs.includes('window.__loginCreds'));
  check('v1421 SW shell only from home',swJs.includes("url.pathname === '/' || url.pathname === '/index.html'"));
  check('v1421 hero/nav market polish',stylesCss.includes('.hero h1{color:#14532d')&&stylesCss.includes('scroll-margin-top')&&stylesCss.includes('padding-bottom:calc(76px'));

  check('v1422 professional market UI system+phone',stylesCss.includes('v1.4.22 professional market interface')&&stylesCss.includes('.hero .hero-accent{color:#ffb703}')&&stylesCss.includes('border-radius:18px 18px 0 0')&&stylesCss.includes('@media(max-width:640px)')&&stylesCss.includes('prefers-reduced-motion'));
  check('v1423 calm theme weights',stylesCss.includes('v1.4.23 calm professional theme')&&stylesCss.includes('h1,h2,h3,h4,.hero h1,.hero-text h1{font-weight:600}')&&!stylesCss.includes('font-weight:800')&&!stylesCss.includes('font-weight:900'));
  // v1.4.24 security: privileged dashboard never from saved copy
  check('v1424 privileged snapshot purge + customer-only restore',appJs.includes('offPurgePrivileged')&&appJs.includes("priv.me.role==='customer'")&&appJs.includes("me.role!=='customer') return; // privileged data never cached")&&!appJs.includes('priv.dashboard')&&!appJs.includes('dashboard snapshot'));
  check('v1424 dashboard requires live verified session',appJs.includes('meServerVerified')&&appJs.includes('!me || !meServerVerified || !offOnline')&&appJs.includes('dashboards are never shown from a saved copy'));
  check('v1424 401 wipes private + login redirect',appJs.includes('r.status===401')&&appJs.includes("location.hash='#/login'")&&appJs.includes('session expired/logged out server-side: wipe private copy'));
  // v1.4.25 single-position nav (v1.4.49: footer removed entirely)
  { const idx=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
    const bnav=idx.split('class="bottomnav"')[1].split('</nav>')[0];
    const dnav=idx.split('class="desktop-nav"')[1].split('</nav>')[0];
    check('v1449 shell has no footer/legal block repeating on every page',!idx.includes('<footer')&&!idx.includes('#/privacy')&&!idx.includes('#/terms')&&!idx.includes('/delete-account.html')&&!idx.includes('onsubmit="subscribe(event)"'));
    check('v1452 bottom nav Home/Saved/Cart/Orders/Profile only',bnav.includes('data-bnav="home"')&&bnav.includes('href="#/saved"')&&bnav.includes('>Saved<')&&bnav.includes('data-bnav="cart"')&&bnav.includes('>Orders<')&&bnav.includes('data-bnav="profile"')&&!bnav.includes('bnavSearch')&&!bnav.includes('register'));
    check('v1425 desktop nav Home/Saved/restaurants, header single cart/orders/account',dnav.includes('data-bnav="home"')&&dnav.includes('data-bnav="saved"')&&!/#\/(cart|track|login|register|account)/.test(dnav)&&(idx.match(/href="#\/cart"/g)||[]).length===2&&(idx.match(/href="#\/login"/g)||[]).length===1&&!idx.includes('href="#/register"')&&idx.includes('id="accountLabel"'));
  }
  check('v1426 professional location selector system+phone',indexHtml.includes('aria-haspopup="listbox"')&&indexHtml.includes('loc-pin')&&stylesCss.includes('v1.4.26 professional location selector')&&stylesCss.includes('.city-row.selected')&&stylesCss.includes('@media(max-width:640px)')&&appJs.includes('aria-expanded'));
  check('v1427 dashboard action sequence badges+manage menu',appJs.includes('statusBadge')&&appJs.includes('manage-menu')&&appJs.includes('Assign manager')&&!appJs.includes('SAMPLE public exception</span>')&&stylesCss.includes('v1.4.27 dashboard action sequence')&&stylesCss.includes('.status-badge')&&stylesCss.includes('.manage-list'));
  check('v1426 admin locations tab + manager dropdown',appJs.includes("['locations','Locations']")&&appJs.includes('adminCreateLocation')&&appJs.includes('adminLocationDelete')&&appJs.includes('<select name="city" required>${cityOptionsHtml'));
  check('v1428 GPS tap-only nearest city + distance sort',appJs.includes('Use my location')&&appJs.includes('navigator.geolocation.getCurrentPosition')&&appJs.includes('nearestPublishedCity')&&appJs.includes('value="distance"')&&appJs.includes('haversineKm')&&!appJs.includes("localStorage.setItem('zaiqa-gps'"));
  check('v1428 GPS checkout pin + route + profile + privacy',appJs.includes('gpsDeliveryPin')&&appJs.includes('Show route from my location')&&appJs.includes('gpsProfile')&&appJs.includes('exact position stays on this device')&&appJs.includes('Location permission was denied'));
  check('v1430 hero words over true full-cover photo',stylesCss.includes('v1.4.30 hero words restored')&&stylesCss.includes('.hero-text{position:relative;z-index:3')&&stylesCss.includes('object-position:68% 55%')&&indexHtml.indexOf('class="hero-art"')<indexHtml.indexOf('class="hero-inner"')&&indexHtml.includes('GOOD FOOD,')&&indexHtml.includes('Browse restaurants')&&indexHtml.includes('hero-photo-label'));
  check('v1428 admin/manager GPS pin fields',appJs.includes('City centre latitude')&&appJs.includes('Restaurant latitude')&&appJs.includes('gpsFillPin')&&stylesCss.includes('v1.4.28 GPS'));
  check('v1423 offline compact subtle',stylesCss.includes('.offline-panel{border:1px solid var(--line)')&&!stylesCss.includes('.offline-panel{border:2px solid #ffca28;background:#fffdf5}\\nbody')&&appJs.includes('saved copy'));
  check('v1433 smart search chips label own line + swipe row no wrap',appJs.includes('ai-chips-label')&&appJs.includes('ai-chips-row')&&appJs.includes('ai-example-chip')&&!appJs.includes('<span class="muted">Try smart search:</span>')&&stylesCss.includes('.ai-chips-label{display:block')&&stylesCss.includes('.ai-chips-row{display:flex;flex-wrap:nowrap')&&stylesCss.includes('overflow-x:auto')&&stylesCss.includes('.ai-example-chip{flex:0 0 auto;white-space:nowrap'));
  check('v1434 map panel dark-green readable pills pin only loaded',stylesCss.includes('.map-consent{background:linear-gradient(150deg,#0b3d22')&&stylesCss.includes('.map-pill{justify-self:center;background:rgba(6,31,18,.85);color:#f2f7f2')&&stylesCss.includes('.map-back{background:rgba(6,31,18,.85);color:#fff')&&stylesCss.includes('.map-center-pin{display:none}')&&stylesCss.includes('.map-wrap.map-loaded .map-center-pin{display:block}')&&stylesCss.includes('.map-live.status-open{color:#9fe8b1}'));
  check('v1435 phone filter 2col grid equal gaps result wrap',appJs.includes('vendors-title-row')&&appJs.includes('filter-bar')&&appJs.includes('filter-btn filter-select')&&!appJs.includes('<span style="display:flex;gap:8px;align-items:center"><button class="small${state.openOnly')&&stylesCss.includes('.filter-bar{display:grid;grid-template-columns:1fr 1fr;gap:10px}')&&stylesCss.includes('.filter-bar .filter-btn{flex:1 1 150px;width:100%;min-height:48px;height:48px')&&stylesCss.includes('#resultCount{flex:1 1 170px;min-width:0;margin-left:auto;text-align:right;overflow-wrap:break-word'));
  check('v1437 delete guest explanation only, signed-in danger last',appJs.includes('>Account deletion</a>')&&!indexHtml.includes('>Account deletion</a>')&&!indexHtml.includes('>Delete account</a>')&&fs.readFileSync(path.join(DIR,'public/delete-account.html'),'utf8').includes('This page only explains account deletion')&&fs.readFileSync(path.join(DIR,'public/delete-account.html'),'utf8').includes('guests cannot delete an account')&&appJs.includes('Danger zone — Delete my account')&&appJs.indexOf('<h3>Log out</h3>')<appJs.indexOf('${deleteBox}`;')&&appJs.includes('Guests cannot delete an account'));
  check('v1436 header theme button Light/Dark/System persist',indexHtml.includes('id="themeBtn"')&&indexHtml.includes('id="themeMenu"')&&indexHtml.includes('data-theme-choice="light"')&&indexHtml.includes('data-theme-choice="dark"')&&indexHtml.includes('data-theme-choice="system"')&&indexHtml.indexOf('id="themeBtn"')<indexHtml.indexOf('id="bellBtn"')&&(indexHtml.match(/id="themeBtn"/g)||[]).length===1&&appJs.includes('window.setTheme')&&appJs.includes("localStorage.setItem('zaiqa-theme',prefs.theme)")&&appJs.includes("{theme_preference:value}")&&appJs.includes('paintThemeBtn')&&appJs.includes("aria-checked")&&stylesCss.includes('v1.4.36 header theme button')&&stylesCss.includes('.theme-menu{position:absolute')&&stylesCss.includes('html[data-theme-pref="dark"] .theme-ico-dark'));
  check('v1438 legal spacing sequence readable',appJs.includes('legal-page')&&appJs.includes('legal-panel')&&stylesCss.includes('.legal-panel p{margin:0 0 14px;line-height:1.7')&&stylesCss.includes('.legal-panel h3{margin:28px 0 10px')&&fs.readFileSync(path.join(DIR,'public/privacy.html'),'utf8').includes('.panel li{margin:0 0 9px'));
  { const idx=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
    check('v1439 restaurants highlighted main + download proper, no footer duplicates',
      idx.includes('class="nav-restaurants" href="#/offers"')&&idx.includes('class="header-action header-download" href="#/download"')&&
      idx.includes('class="hero-key-actions"')&&idx.includes('hero-action-restaurants')&&idx.includes('hero-action-download')&&
      (idx.match(/href="#\/offers"/g)||[]).length===2&&(idx.match(/href="#\/download"/g)||[]).length===2&&
      !idx.includes('<footer')&&!appJs.includes('market-cta')&&
      stylesCss.includes('.desktop-nav .nav-restaurants{display:inline-flex')&&stylesCss.includes('background:#ffb703;color:#231600')&&
      stylesCss.includes('.hero-key-actions{display:grid;grid-template-columns:1fr 1fr')&&stylesCss.includes('min-height:50px;padding:12px 14px;border-radius:14px')&&
      appJs.includes("offers:'For restaurants'")&&appJs.includes("'download':'download'"));
  }
}
// v1.4.41 installed-app detection: Download hides once installed,
// shows on the website, returns after uninstall (logic + wiring)
{
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const stylesCss=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const manifest=JSON.parse(fs.readFileSync(path.join(DIR,'public/site.webmanifest'),'utf8'));
  // Run the real pure decision function shipped in app.js.
  const fnSrc=appJs.slice(appJs.indexOf('function decideInstalled'),appJs.indexOf('function displayModeInstalled'));
  const decideInstalled=new Function(fnSrc+'; return decideInstalled;')();
  check('v1441 standalone/minimal-ui/fullscreen display hides download',
    decideInstalled({displayModeInstalled:true})===true
    &&appJs.includes("['standalone','minimal-ui','fullscreen']"));
  check('v1441 iOS navigator.standalone hides download',
    decideInstalled({iosStandalone:true})===true&&appJs.includes('navigator.standalone===true'));
  check('v1441 related-apps installed hides download',
    decideInstalled({relatedAppsInstalled:true})===true
    &&appJs.includes('navigator.getInstalledRelatedApps()')
    &&appJs.includes('relatedAppsInstalled=Array.isArray(apps)&&apps.length>0'));
  check('v1441 appinstalled event hides download',
    decideInstalled({appInstalledEvent:true})===true
    &&appJs.includes("addEventListener('appinstalled'")&&appJs.includes('appInstalledThisSession=true'));
  check('v1441 normal browser tab shows download',
    decideInstalled({displayModeInstalled:false,iosStandalone:false,appInstalledEvent:false,relatedAppsInstalled:false})===false
    &&decideInstalled({})===false&&decideInstalled(null)===false);
  check('v1441 prompt absence alone still shows download (honest limit)',
    decideInstalled({beforeInstallPromptAvailable:false})===false
    &&appJs.includes('a missing beforeinstallprompt is NOT')
    &&appJs.includes("location.hash='#/download'"));
  check('v1441 uninstall shows download again on return to tab',
    decideInstalled({relatedAppsInstalled:false,displayModeInstalled:false})===false
    &&appJs.includes("reason==='focus'||reason==='pageshow'||reason==='visibilitychange'")
    &&appJs.includes('appInstalledThisSession=false')
    &&appJs.includes("addEventListener('focus'")&&appJs.includes("addEventListener('pageshow'")
    &&appJs.includes("addEventListener('visibilitychange'"));
  check('v1441 all download CTAs tagged + hidden when installed',
    (indexHtml.match(/data-download-cta/g)||[]).length===2
    &&indexHtml.includes('header-download')&&indexHtml.includes('hero-action-download')
    &&appJs.includes('data-install-btn data-download-cta')
    &&appJs.includes('data-download-panel')
    &&stylesCss.includes('html[data-zaiqa-installed="1"] [data-download-cta]')
    &&stylesCss.includes('html[data-zaiqa-installed="1"] [data-download-panel]{display:none !important}'));
  check('v1441 hero remaining button full row, no hole; restaurants/theme intact',
    stylesCss.includes('html[data-zaiqa-installed="1"] .hero-key-actions{grid-template-columns:1fr}')
    &&stylesCss.includes('.hero-key-actions{display:grid;grid-template-columns:1fr 1fr')
    &&indexHtml.includes('hero-action-restaurants')&&indexHtml.includes('id="themeBtn"')
    &&appJs.includes('heroNav.style.display=anyVisible'));
  check('v1441 download page installed panel replaces prompts',
    appJs.includes('data-installed-panel')&&appJs.includes('Zaiqa is already installed')
    &&stylesCss.includes('[data-installed-panel]{display:none}')
    &&stylesCss.includes('html[data-zaiqa-installed="1"] [data-installed-panel]{display:block}'));
  check('v1441 pre-paint flag + render re-check, no flash/clutter',
    indexHtml.includes('dataset.zaiqaInstalled')&&indexHtml.includes("'(display-mode: '+m+')'")
    &&appJs.includes("applyInstalledState(); refreshInstalledState('render');")
    &&appJs.includes("refreshInstalledState('load')"));
  check('v1441 manifest self webapp related app, prefer false',
    manifest.prefer_related_applications===false
    &&manifest.related_applications.length===1
    &&manifest.related_applications[0].platform==='webapp'
    &&manifest.related_applications[0].url.endsWith('/site.webmanifest'));
}
// v1.4.42 light-mode button colours: token contrast + no white-on-white
{
  const stylesCss=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const section=stylesCss.slice(stylesCss.indexOf('v1.4.42 light-mode'));
  const tokens=(sel)=>{
    const m=section.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\{([^}]*)\\}'));
    const out={}; if(!m) return out;
    for(const part of m[1].split(';')){ const i=part.indexOf(':');
      if(i>0) out[part.slice(0,i).trim()]=part.slice(i+1).trim(); }
    return out;
  };
  const light=tokens(':root'), dark=tokens(':root[data-theme="dark"]');
  const lum=(h)=>{ h=h.replace('#',''); if(h.length===3) h=h.split('').map(c=>c+c).join('');
    const f=(c)=>{ c=parseInt(c,16)/255; return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4); };
    return 0.2126*f(h.slice(0,2))+0.7152*f(h.slice(2,4))+0.0722*f(h.slice(4,6)); };
  const cr=(a,b)=>{ const x=lum(a),y=lum(b); return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
  const pairs=(t,label)=>[
    [label+' primary white-on-green',t['--btn-primary-text'],t['--btn-primary-bg'],4.5],
    [label+' primary hover',t['--btn-primary-text'],t['--btn-primary-hover'],4.5],
    [label+' secondary dark-on-tint',t['--btn-secondary-text'],t['--btn-secondary-bg'],4.5],
    [label+' secondary hover',t['--btn-secondary-text'],t['--btn-secondary-hover'],4.5],
    [label+' danger white-on-red','#ffffff',t['--danger-bg'],4.5],
    [label+' danger hover','#ffffff',t['--danger-hover'],4.5],
    [label+' danger ghost text',t['--danger-text'],t['--danger-soft-bg'],4.5],
    [label+' warn badge',t['--warn-text'],t['--warn-bg'],4.5],
    [label+' count pill',t['--count-text'],t['--count-bg'],4.5],
    [label+' disabled readable',t['--disabled-text'],t['--disabled-bg'],4.5],
    [label+' nav active',t['--nav-active-text'],t['--nav-active-bg'],4.5],
  ];
  for(const [name,fg,bg,min] of [...pairs(light,'light'),...pairs(dark,'dark')])
    check('v1442 contrast '+name,!!fg&&!!bg&&cr(fg,bg)>=min,{fg,bg,ratio:fg&&bg?+cr(fg,bg).toFixed(2):null});
  check('v1442 light button border visible on white and page bg',
    cr(light['--btn-border'],'#ffffff')>=3&&cr(light['--btn-border'],'#f7f8f6')>=3
    &&cr(light['--control-border'],'#ffffff')>=3,
    {border:light['--btn-border'],vsWhite:+cr(light['--btn-border'],'#ffffff').toFixed(2)});
  check('v1442 amber CTA dark text on amber',cr('#231600','#ffb703')>=4.5
    &&section.includes('.cta-orange{background:#ffb703;color:#231600'));
  check('v1442 secondary buttons tinted not plain white',
    section.includes('.small,.ghost,.small.ghost,.qty-btn,.heart-btn,.filter-btn')
    &&section.includes('background:var(--btn-secondary-bg);color:var(--btn-secondary-text)')
    &&light['--btn-secondary-bg']!=='#fff'&&light['--btn-secondary-bg']!=='#ffffff');
  check('v1442 selected filter + nav + dash states filled',
    section.includes('.filter-bar .filter-btn[aria-pressed="true"]')
    &&section.includes('.bottomnav a.active,.bottomnav .bnav-btn.active')
    &&section.includes('.dash-side button.active{background:var(--btn-primary-bg);color:#fff}')
    &&section.includes('.theme-row.selected,.city-menu .city-row.selected'));
  check('v1442 btn.danger white on red not red on green',
    section.includes('.btn.danger{background:var(--danger-bg);color:#fff'));
  check('v1442 disabled + focus readable both themes',
    section.includes('background:var(--disabled-bg);color:var(--disabled-text)')
    &&section.includes(':focus-visible{outline:3px solid var(--focus-ring)'));
  check('v1442 no hard-coded white ghost buttons left in app.js',
    !appJs.includes('background:#fff;color:var(--green-dark)')
    &&!appJs.includes('background:var(--card);color:var(--green-dark);border:2px solid var(--green)')
    &&appJs.includes('background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)')
    &&appJs.includes('background:var(--btn-primary-bg);color:#fff;border:2px solid var(--btn-primary-bg)'));
  check('v1442 settings inputs explicit surface text border',
    section.includes('input,select,textarea{background:var(--control-bg);color:var(--ink)'));
}
{
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  check('v1444 registration certificate fields + sequence',
    appJs.includes('Authentic food certificate — required for restaurant owners')
    &&appJs.includes('name="certificate_number"')&&appJs.includes('name="issuing_authority"')
    &&appJs.includes('certificate_file_base64')&&appJs.includes('Admin verifies certificate'));
  check('v1444 manager locked plan + certificate tab before payments',
    appJs.includes('Plan purchase locked')&&appJs.includes('Food certificate — required before buying a plan')
    &&appJs.indexOf("['certificates','Food certificate'")<appJs.indexOf("['payments','Plan & payments'"));
  check('v1444 admin verify certificate before plan UI',
    appJs.includes('Food certificates — verify before plan')&&appJs.includes('Verify &amp; approve')
    &&appJs.includes('cannot be approved until the manager'));
}
{
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const css=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  check('v1445 pending page only + 2 working days + bell top right specific page',
    appJs.includes("route!=='manager-pending'")&&appJs.includes('Approval time: at most 2 working days')
    &&appJs.includes('id="pendingBellBtn"')&&appJs.includes('pending-top-actions')
    &&appJs.includes('This is your only page until admin approves')
    &&css.includes('body.manager-pending-lock header')&&css.includes('.pending-bell{'));
  check('v1447 signed-in bell in header, pending bell only on pending page',
    !indexHtml.includes('pendingBellBtn')&&indexHtml.includes('id="notifBtn"')
    &&indexHtml.indexOf('id="notifBtn"')<indexHtml.indexOf('id="bellBtn"')
    &&appJs.includes('managerPending(me)')&&css.includes('body.manager-pending-lock header'));
}
{
  // v1.4.46 every-button workflow audit: statically enumerate EVERY
  // clickable in app.js/index.html/update.js and assert each one is
  // wired — inline handler defined, hash route exists in the router,
  // no href="#"/javascript: dead links, and every button without an
  // inline handler is a form submit, disabled-with-reason, or wired
  // by id/data attribute. Catches future dead buttons automatically.
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const updateJs=fs.readFileSync(path.join(DIR,'public/update.js'),'utf8');
  const css=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const all=appJs+'\n'+indexHtml;
  const clickables=(all.match(/<button\b/g)||[]).length+(all.match(/<a\s/g)||[]).length;
  check('v1446 button inventory enumerated (>=260 clickables)',clickables>=260,{clickables});
  const defined=new Set();
  for(const m of appJs.matchAll(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)) defined.add(m[1]);
  for(const m of appJs.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=/g)) defined.add(m[1]);
  const builtins=new Set(['decodeURIComponent','encodeURIComponent','Number','String','document','location','sessionStorage','localStorage','event','return','if']);
  const unwired=[];
  for(const m of all.matchAll(/on(?:click|submit|change|input)="([^"]*)"/g))
    for(const c of m[1].matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g))
      if(!defined.has(c[1])&&!builtins.has(c[1])) unwired.push(c[1]);
  check('v1446 every inline handler is defined',unwired.length===0,{unwired:[...new Set(unwired)]});
  const routes=new Set(['']);
  for(const m of appJs.matchAll(/route==='([a-z-]+)'/g)) routes.add(m[1]);
  const badRoutes=[];
  for(const m of all.matchAll(/href="#\/([a-z-]*)/g)) if(!routes.has(m[1])) badRoutes.push(m[1]);
  check('v1446 every hash link targets a real route',badRoutes.length===0,{badRoutes});
  check('v1446 no dead href="#" or javascript: links',
    !all.includes('href="#"')&&!all.includes('href="javascript:'));
  const deadButtons=[];
  for(const src of [appJs,indexHtml]){
    let depth=0;
    for(const m of src.matchAll(/<form\b[^>]*>|<\/form>|<button\b[^>]*>/g)){
      const t=m[0];
      if(t.startsWith('<form')) depth++;
      else if(t==='</form>') depth=Math.max(0,depth-1);
      else if(!t.includes('onclick')&&!t.includes('disabled')&&depth===0){
        const id=(t.match(/id="([^"]+)"/)||[])[1];
        const wiredById=id&&(appJs.includes("getElementById('"+id+"')")||updateJs.includes("getElementById('"+id+"')"));
        const wiredByData=(t.includes('data-theme-choice')&&appJs.includes('[data-theme-choice]'))||(t.includes('data-menu-btn')&&appJs.includes("[data-menu-btn]"));
        if(!wiredById&&!wiredByData) deadButtons.push(t.slice(0,100));
      }
    }
  }
  check('v1446 every button is submit/disabled/id-wired/handled',deadButtons.length===0,{deadButtons});
  check('v1446 offers plan CTA goes to manager registration',
    appJs.includes("{href:'#/register?role=manager',label:'Register restaurant'}")
    &&!appJs.includes("{href:'#/register',label:'Register restaurant'}"));
  check('v1446 single GPS route button on vendor page',
    (appJs.match(/gpsRouteMap\(this\)/g)||[]).length===1
    &&appJs.includes('gps-route-note'));
  check('v1446 no duplicate See All / empty-state clear buttons',
    !appJs.includes('class="see-all"')&&appJs.includes('filter bar above to widen'));
  check('v1446 download page has no How-to-install self-link',
    appJs.includes('downloadPanel(true)')&&appJs.includes('onDownloadPage'));
  check('v1446 order button cannot re-fire after recording',
    appJs.includes("btn.textContent='Order recorded ✓'")
    &&appJs.includes('your cart is empty, so there is nothing to order yet')
    &&appJs.includes('window.directWhatsAppOrder=async'));
  check('v1446 hero Browse waits for restaurants grid',
    appJs.includes('Restaurants are still loading'));
  check('v1447 bell badge opens notifications, mark-read only when unread',
    appJs.includes('notifUnread')&&appJs.includes('id="markReadRow" hidden')
    &&appJs.includes('paintNotifBadge'));
  check('v1483 whole vendor card clickable incl sample',appJs.includes('vendor-card-link')&&css.includes('.vendor-card-link::after'));
  check('v1482 newsletter one changing button, Home only',
    (appJs.match(/onsubmit="toggleNewsletter\(event\)"/g)||[]).length===1
    &&appJs.includes('id="nlBtn"')&&appJs.includes("btn.textContent=on?'Unsubscribe':'Subscribe'")
    &&appJs.includes('/api/newsletter/status')&&!appJs.includes('class="small ghost newsletter-unsub"')
    &&appJs.includes('id="nlMsg"')&&css.includes('.newsletter-form')
    &&!indexHtml.includes('subscribe(event)')&&!indexHtml.includes('id="nlMsg"'));
  check('v1446 resend-code actions are real buttons',
    (appJs.match(/class="link-btn"/g)||[]).length>=6&&css.includes('.link-btn{'));
  check('v1446 manager overview plan button, cart browse-more route',
    appJs.includes("dashMgrGo(\\'payments\\')")&&appJs.includes('Browse more restaurants'));
}

{
  // v1.4.47 notifications flow: order/comment/saved-offer -> bell ->
  // exact item, for customer + manager + admin.
  const store=seedStore();
  const handler=createHandler({store,env:{ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'},
    now:()=>NOW,sendEmail:async()=>{},
    blobStore:async()=>({set:async()=>{},get:async()=>null,delete:async()=>{}})});
  const owner=client(handler), mgr=client(handler), cust=client(handler), other=client(handler);
  let r=await owner.req('POST','/api/auth/login',{email:'owner@example.com',password:OWNER_PW});
  r=await owner.req('POST','/api/auth/login-verify',{email:'owner@example.com',code:r.data.dev_code});
  r=await mgr.req('POST','/api/auth/register-manager',{name:'Notif Mgr',email:'notifmgr@example.com',password:'notifpass123',...CERT});
  r=await mgr.req('POST','/api/auth/verify',{email:'notifmgr@example.com',code:r.data.dev_code});
  const mgrUser=await store.find('users',{email:'notifmgr@example.com'});
  const cert=(await store.list('certificates',{manager_id:mgrUser.id}))[0];
  await owner.req('POST','/api/admin/certificates/'+cert.id+'/approve',{});
  r=await owner.req('POST','/api/admin/vendors/2/assign-manager',{manager_id:mgrUser.id});
  check('v1447 setup manager assigned vendor',r.status===200,r.data);
  r=await cust.req('POST','/api/auth/register-customer',{name:'Notif Cust',email:'notifcust@example.com',password:'notifpass123'});
  r=await cust.req('POST','/api/auth/verify',{email:'notifcust@example.com',code:r.data.dev_code});
  r=await other.req('POST','/api/auth/register-customer',{name:'Other',email:'notifother@example.com',password:'notifpass123'});
  r=await other.req('POST','/api/auth/verify',{email:'notifother@example.com',code:r.data.dev_code});
  const notifsOf=async(c)=>(await c.req('GET','/api/notifications')).data;
  // Saved-restaurant offers: new dish + price drop notify the saver only.
  await cust.req('POST','/api/saved/2',{});
  r=await mgr.req('POST','/api/manager/vendors/2/menu',{name:'Notif Special',price_pkr:900,category:'Karahi',available:true});
  check('v1447 manager adds dish',r.status===201,r.data);
  const dishId=r.data.id;
  let cn=await notifsOf(cust);
  check('v1447 saved offer new dish exact link',cn.notifications.some(n=>n.type==='saved_offer'&&n.link==='#/vendor/2?dish='+dishId)&&cn.unread>=1,cn);
  check('v1447 non-saver gets no saved offer',!(await notifsOf(other)).notifications.some(n=>n.type==='saved_offer'));
  r=await mgr.req('PATCH','/api/manager/vendors/2/menu',{menu_item_id:dishId,price_pkr:700});
  cn=await notifsOf(cust);
  check('v1447 saved offer price drop',cn.notifications.some(n=>n.type==='saved_offer'&&/Price drop/.test(n.title)&&/700/.test(n.body)),cn.notifications.map(n=>n.title));
  // Order: customer + manager + admin notified with exact links.
  r=await cust.req('POST','/api/order-intents',{vendor_id:2,customer_name:'Notif Cust',customer_phone:'03001234567',
    delivery_address:'Street 1 Lahore',payment_method:'Cash on Delivery',items:[{menu_item_id:dishId,qty:1}]});
  check('v1447 order placed',r.status===201,r.data);
  const oid=r.data.id;
  cn=await notifsOf(cust);
  check('v1447 customer order recorded exact link',cn.notifications.some(n=>n.type==='order_placed'&&n.link==='#/account?order='+oid),cn.notifications.map(n=>[n.type,n.link]));
  const mn=await notifsOf(mgr);
  check('v1447 manager new order exact link',mn.notifications.some(n=>n.type==='order_intent'&&n.link==='#/manager?tab=orders&order='+oid),mn.notifications.map(n=>[n.type,n.link]));
  const an=await notifsOf(owner);
  check('v1447 admin new order exact link',an.notifications.some(n=>n.type==='order_intent'&&n.link==='#/admin?tab=orders&order='+oid),an.notifications.map(n=>[n.type,n.link]));
  // Status flow to delivered notifies customer each step.
  for(const st of ['confirmed','preparing','on_the_way','delivered']){
    r=await mgr.req('PATCH','/api/manager/order-intents/'+oid,{status:st});
    check('v1447 order status '+st,r.status===200,r.data);
  }
  cn=await notifsOf(cust);
  check('v1447 customer status notifications',cn.notifications.filter(n=>n.type==='order_status'&&n.link==='#/account?order='+oid).length===4,cn.notifications.map(n=>n.type));
  // Comment: manager notified, customer confirmation, replies notify.
  r=await cust.req('POST','/api/reviews',{vendor_id:2,order_id:oid,food:5,hygiene:5,value_rating:4,overall:5,comment:'Great karahi, fresh and hot.'});
  check('v1447 review posted',r.status===201,r.data);
  const rid=r.data.id;
  check('v1447 manager review exact link',(await notifsOf(mgr)).notifications.some(n=>n.type==='review'&&n.link==='#/manager?tab=reviews&review='+rid));
  check('v1447 customer review confirmation exact link',(await notifsOf(cust)).notifications.some(n=>n.type==='review_posted'&&n.link==='#/vendor/2?review='+rid));
  r=await other.req('POST','/api/reviews/'+rid+'/reply',{reply:'spam reply here'});
  check('v1447 customer cannot reply to review',r.status===403,r.data);
  r=await mgr.req('POST','/api/reviews/'+rid+'/reply',{reply:'Thank you! See you again.'});
  check('v1447 manager replies to comment',r.status===200&&!!r.data.manager_reply,r.data);
  cn=await notifsOf(cust);
  const replyN=cn.notifications.find(n=>n.type==='review_reply');
  check('v1447 customer reply notification exact link',!!replyN&&replyN.link==='#/vendor/2?review='+rid,cn.notifications.map(n=>n.type));
  r=await owner.req('POST','/api/reviews/'+rid+'/reply',{reply:'Zaiqa thanks you too.'});
  check('v1447 admin replies to comment',r.status===200&&!!r.data.admin_reply,r.data);
  r=await cust.req('GET','/api/vendors/2');
  const pubReview=(r.data.vendor.reviews||[]).find(x=>x.id===rid);
  check('v1447 replies show under comment',!!pubReview&&/Thank you/.test(pubReview.manager_reply||'')&&/Zaiqa thanks/.test(pubReview.admin_reply||''),pubReview);
  // Single read: only own notification, unread drops by one.
  const before=(await notifsOf(cust)).unread;
  r=await other.req('POST','/api/notifications/'+replyN.id+'/read',{});
  check('v1447 cannot mark another user notification read',r.status===404,r.data);
  r=await cust.req('POST','/api/notifications/'+replyN.id+'/read',{});
  check('v1447 mark one read returns exact link',r.status===200&&r.data.link==='#/vendor/2?review='+rid,r.data);
  check('v1447 unread drops by one',(await notifsOf(cust)).unread===before-1);
  r=await cust.req('POST','/api/notifications/read',{});
  check('v1447 mark all read unread zero',(await notifsOf(cust)).unread===0);
  // Plan offer notifies managers.
  r=await owner.req('POST','/api/admin/plans',{name:'Notif Plan',days:30,price_pkr:999,published:true});
  check('v1447 admin publishes plan',r.status===201,r.data);
  check('v1447 manager plan offer notification',(await notifsOf(mgr)).notifications.some(n=>n.type==='plan_offer'&&n.link==='#/offers'));
  // Bell UI statics.
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const css=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  check('v1447 bell badge panel exact-open UI',
    indexHtml.includes('id="notifBadge"')&&indexHtml.includes('id="notifPanel"')
    &&appJs.includes('window.openNotification')&&appJs.includes('highlightFocusTarget')
    &&appJs.includes("'/api/notifications/'+id+'/read'")&&appJs.includes('setInterval')
    &&css.includes('.notif-panel{position:absolute')&&css.includes('.focus-flash{'));
}

{
  // v1.4.48 one-login role routing: guest/customer/manager(pending+
  // approved)/staff/admin matrix, OTP wrong/replay/resend/expire,
  // session expiry/logout/switch, expired certificate, cache rules.
  const crypto=(await import('node:crypto')).default;
  const sha256=(x)=>crypto.createHash('sha256').update(String(x)).digest('hex');
  let clock=NOW;
  const store=seedStore(); const blobs=new Map();
  const handler=createHandler({store,env:{ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'},
    now:()=>clock,sendEmail:async()=>{},
    blobStore:async()=>({set:async(k,v)=>blobs.set(k,v),get:async(k)=>blobs.get(k)||null,delete:async(k)=>blobs.delete(k)})});
  const raw=(h)=>{ let cookie=''; return {get cookie(){return cookie;},set cookie(v){cookie=v;},
    async req(method,p,body,headers={}){ const hd={...headers}; if(cookie)hd.cookie=cookie;
      if(body!==undefined)hd['Content-Type']='application/json';
      const res=await h(new Request('https://example.test'+p,{method,headers:hd,
        body:body!==undefined?JSON.stringify(body):undefined}));
      const sc=res.headers.get('set-cookie');
      if(sc){ const m=/session=([a-f0-9]+)/.exec(sc); cookie=m?'session='+m[1]:''; }
      let data; const t=await res.text(); try{data=JSON.parse(t);}catch{data=t;}
      return {status:res.status,data,res,setCookie:sc}; } }; };
  const loginOtp=async(c,email,pw)=>{ const a=await c.req('POST','/api/auth/login',{email,password:pw});
    if(!a.data||!a.data.needs_login_code) return a;
    return c.req('POST','/api/auth/login-verify',{email,code:a.data.dev_code}); };
  const guest=client(handler), owner=client(handler), cust=client(handler);
  let r=await loginOtp(owner,'owner@example.com',OWNER_PW);
  check('v1448 owner login routes #/admin',r.status===200&&r.data.user.role==='owner'&&r.data.user.home==='#/admin',r.data);
  r=await cust.req('POST','/api/auth/register-customer',{name:'Route Cust',email:'route-cust@example.com',password:'routepass123'});
  check('v1448 register customer next=verify home account',r.status===201&&r.data.next==='verify-code'&&r.data.home==='#/account',r.data);
  r=await cust.req('POST','/api/auth/verify',{email:'route-cust@example.com',code:r.data.dev_code});
  check('v1448 customer verify routes #/account',r.status===200&&r.data.user.home==='#/account'&&r.data.user.dashboard===null,r.data);
  // Guest matrix: 401 sign_in_required + login home, public stays open.
  for(const [m,p,b] of [['GET','/api/admin/vendors'],['GET','/api/manager/vendors'],['GET','/api/manager/onboarding'],
      ['GET','/api/manager/certificates'],['GET','/api/account/orders'],['GET','/api/saved'],['GET','/api/notifications'],
      ['GET','/api/ai/settings'],['POST','/api/uploads',{kind:'proof',content_base64:CERT_PNG}],
      ['POST','/api/reviews',{vendor_id:2}],['PATCH','/api/auth/profile',{name:'Nope'}]]){
    const gr=await guest.req(m,p,b);
    check('v1448 guest 401 sign_in_required '+m+' '+p,gr.status===401&&gr.data.code==='sign_in_required'&&gr.data.home==='#/login',gr.data);
  }
  r=await guest.req('GET','/api/auth/me');
  check('v1448 guest me null 200 no-store',r.status===200&&r.data.user===null&&r.res.headers.get('cache-control')==='no-store',r.data);
  r=await guest.req('GET','/api/vendors');
  check('v1448 guest public vendors open',r.status===200&&r.data.vendors.length>0);
  // Customer wrong-role matrix: 403 wrong_role, session NOT killed.
  for(const [m,p,b] of [['GET','/api/admin/vendors'],['GET','/api/admin/users'],['GET','/api/manager/vendors'],
      ['GET','/api/manager/onboarding'],['GET','/api/manager/certificates'],['GET','/api/manager/payments'],
      ['POST','/api/manager/payments',{vendor_id:2,plan:'Basic',method:'JazzCash',reference_text:'X-1'}],
      ['POST','/api/uploads',{kind:'proof',content_base64:CERT_PNG}],
      ['POST','/api/uploads',{kind:'gallery',content_base64:CERT_PNG}]]){
    const wr=await cust.req(m,p,b);
    check('v1448 customer wrong-role 403 '+m+' '+p,wr.status===403&&wr.data.code==='wrong_role'&&wr.data.role==='customer'&&wr.data.home==='#/account',wr.data);
  }
  r=await cust.req('GET','/api/auth/me');
  check('v1448 wrong-role does not sign customer out',r.data.user&&r.data.user.role==='customer',r.data);
  for(const p of ['/api/account/orders','/api/saved','/api/notifications']){
    const ok=await cust.req('GET',p);
    check('v1448 customer own area open '+p,ok.status===200&&ok.res.headers.get('cache-control')==='no-store',ok.data);
  }
  // Owner wrong-role (customer/manager-only areas), admin open.
  for(const [m,p,b] of [['GET','/api/account/orders'],['GET','/api/saved'],['GET','/api/manager/onboarding'],
      ['POST','/api/order-intents',{vendor_id:2,customer_name:'O',customer_phone:'03001234567',delivery_address:'House 1 Lahore',items:[{menu_item_id:2,qty:1}]}],
      ['POST','/api/reviews',{vendor_id:2,order_id:1,food:5,hygiene:5,value_rating:5,overall:5,comment:'owner review attempt'}]]){
    const wr=await owner.req(m,p,b);
    check('v1448 owner wrong-role 403 '+m+' '+p,wr.status===403&&wr.data.code==='wrong_role'&&wr.data.home==='#/admin',wr.data);
  }
  r=await owner.req('GET','/api/admin/vendors');
  check('v1448 owner admin open no-store',r.status===200&&r.res.headers.get('cache-control')==='no-store');
  // Pending-certificate manager: pending page only.
  const pend=client(handler);
  r=await pend.req('POST','/api/auth/register-manager',{name:'Pend Mgr',email:'pend-mgr@example.com',password:'pendpass123',...CERT});
  check('v1448 register manager home pending',r.status===201&&r.data.home==='#/manager-pending'&&r.data.certificate.status==='pending',r.data);
  r=await pend.req('POST','/api/auth/verify',{email:'pend-mgr@example.com',code:r.data.dev_code});
  check('v1448 pending manager verify routes pending',r.status===200&&r.data.user.home==='#/manager-pending'&&r.data.user.certificate_approved===false,r.data);
  const pendId=r.data.user.id;
  const pendNotif=await store.insert('notifications',{audience:'manager',user_id:pendId,type:'certificate',title:'Waiting',body:'',link:'#/manager-pending',is_read:0});
  for(const [m,p,b] of [['GET','/api/vendors'],['GET','/api/plans'],['GET','/api/manager/vendors'],
      ['GET','/api/admin/vendors'],['GET','/api/account/orders'],['GET','/api/saved'],
      ['PATCH','/api/auth/profile',{name:'Pend Two'}],
      ['POST','/api/uploads',{kind:'gallery',content_base64:CERT_PNG}],
      ['POST','/api/auth/login',{email:'route-cust@example.com',password:'routepass123'}]]){
    const br=await pend.req(m,p,b);
    check('v1448 pending locked '+m+' '+p,br.status===403&&br.data.code==='certificate_pending'&&br.data.home==='#/manager-pending',br.data);
  }
  for(const p of ['/api/auth/me','/api/notifications','/api/manager/onboarding','/api/manager/certificates']){
    const ok=await pend.req('GET',p);
    check('v1448 pending allowed '+p,ok.status===200,ok.data);
  }
  r=await pend.req('POST','/api/notifications/'+pendNotif.id+'/read',{});
  check('v1448 pending single notification read allowed',r.status===200&&r.data.link==='#/manager-pending',r.data);
  r=await pend.req('POST','/api/uploads',{kind:'certificate',content_base64:CERT_PNG});
  check('v1448 pending certificate upload allowed',r.status===201&&r.data.visibility==='private',r.data);
  // Approve -> manager dashboard routing + wrong-role matrix.
  const pendCert=(await store.list('certificates',{manager_id:pendId}))[0];
  await owner.req('POST','/api/admin/certificates/'+pendCert.id+'/approve',{});
  r=await pend.req('GET','/api/auth/me');
  check('v1448 approved manager routes #/manager',r.data.user.certificate_approved===true&&r.data.user.home==='#/manager',r.data);
  for(const [m,p] of [['GET','/api/admin/vendors'],['GET','/api/account/orders'],['GET','/api/saved']]){
    const wr=await pend.req(m,p);
    check('v1448 manager wrong-role 403 '+p,wr.status===403&&wr.data.code==='wrong_role'&&wr.data.home==='#/manager',wr.data);
  }
  r=await pend.req('POST','/api/manager/vendors',{name:'Route Place',category:'Desi',city:'Peshawar',delivery_phone:'03015550001',delivery_enabled:true});
  check('v1448 approved manager adds restaurant',r.status===201,r.data);
  const routeVid=r.data.id;
  // Staff: setup -> login routing + matrix.
  r=await pend.req('POST','/api/manager/staff',{vendor_id:routeVid,name:'Route Staff',email:'route-staff@example.com'});
  const staffSetupCode=r.data.dev_code;
  const staff=client(handler);
  r=await staff.req('POST','/api/auth/login-verify',{email:'route-staff@example.com',code:staffSetupCode});
  check('v1448 setup code cannot login-verify',r.status===400,r.data);
  r=await staff.req('POST','/api/auth/manager-setup',{email:'route-staff@example.com',code:staffSetupCode,password:'staffpass123'});
  check('v1448 staff setup routes to login',r.status===200&&r.data.role==='staff'&&r.data.home==='#/login',r.data);
  r=await staff.req('POST','/api/auth/manager-setup',{email:'route-staff@example.com',code:staffSetupCode,password:'staffpass456'});
  check('v1448 setup code replay refused',r.status===400,r.data);
  r=await loginOtp(staff,'route-staff@example.com','staffpass123');
  check('v1448 staff login routes staff dashboard',r.status===200&&r.data.user.role==='staff'&&r.data.user.home==='#/manager',r.data);
  for(const [m,p,b] of [['GET','/api/admin/vendors'],['GET','/api/manager/onboarding'],['GET','/api/manager/payments'],
      ['GET','/api/manager/certificates'],['GET','/api/account/orders'],['GET','/api/saved'],
      ['POST','/api/uploads',{kind:'proof',content_base64:CERT_PNG}],
      ['POST','/api/uploads',{kind:'certificate',content_base64:CERT_PNG}]]){
    const wr=await staff.req(m,p,b);
    check('v1448 staff wrong-role 403 '+m+' '+p,wr.status===403&&wr.data.code==='wrong_role'&&wr.data.home==='#/manager',wr.data);
  }
  r=await staff.req('GET','/api/manager/vendors');
  check('v1448 staff own vendors open',r.status===200&&r.data.vendors.some(v=>v.id===routeVid),r.data);
  r=await staff.req('GET','/api/auth/me');
  check('v1448 wrong-role does not sign staff out',r.data.user&&r.data.user.role==='staff',r.data);
  // OTP wrong attempts: 4 wrong then correct (spaces ok); 5 wrong burns.
  const otpA=client(handler);
  r=await otpA.req('POST','/api/auth/register-customer',{name:'Otp A',email:'otp-a@example.com',password:'otppass123'});
  const codeA=r.data.dev_code;
  for(let i=0;i<4;i++) r=await otpA.req('POST','/api/auth/verify',{email:'otp-a@example.com',code:'000000'});
  check('v1448 4 wrong codes still 400',r.status===400,r.data);
  r=await otpA.req('POST','/api/auth/verify',{email:'otp-a@example.com',code:codeA.slice(0,3)+' '+codeA.slice(3)});
  check('v1448 correct code after 4 wrong + spaces ok',r.status===200&&r.data.user.home==='#/account',r.data);
  r=await otpA.req('POST','/api/auth/verify',{email:'otp-a@example.com',code:codeA});
  check('v1448 verify replay refused',r.status===400,r.data);
  const otpB=client(handler);
  r=await otpB.req('POST','/api/auth/register-customer',{name:'Otp B',email:'otp-b@example.com',password:'otppass123'});
  const codeB=r.data.dev_code;
  for(let i=0;i<5;i++) r=await otpB.req('POST','/api/auth/verify',{email:'otp-b@example.com',code:'000000'});
  r=await otpB.req('POST','/api/auth/verify',{email:'otp-b@example.com',code:codeB});
  check('v1448 5th wrong burns code, correct then fails',r.status===400,r.data);
  r=await otpB.req('POST','/api/auth/request-code',{email:'otp-b@example.com'});
  check('v1448 resend inside cooldown generic no code',r.status===200&&!r.data.dev_code,r.data);
  clock+=61_000;
  r=await otpB.req('POST','/api/auth/request-code',{email:'otp-b@example.com'});
  const codeB2=r.data.dev_code;
  check('v1448 resend after cooldown new code',r.status===200&&!!codeB2,r.data);
  if(codeB2!==codeB){ r=await otpB.req('POST','/api/auth/verify',{email:'otp-b@example.com',code:codeB});
    check('v1448 old code invalid after resend',r.status===400,r.data); }
  r=await otpB.req('POST','/api/auth/verify',{email:'otp-b@example.com',code:codeB2});
  check('v1448 resent code verifies',r.status===200,r.data);
  // Malformed codes never burn attempts.
  const otpD=client(handler);
  r=await otpD.req('POST','/api/auth/register-customer',{name:'Otp D',email:'otp-d@example.com',password:'otppass123'});
  const codeD=r.data.dev_code;
  for(let i=0;i<6;i++) r=await otpD.req('POST','/api/auth/verify',{email:'otp-d@example.com',code:'abc'});
  r=await otpD.req('POST','/api/auth/verify',{email:'otp-d@example.com',code:codeD});
  check('v1448 malformed codes do not burn attempts',r.status===200,r.data);
  // Suspended unverified cannot verify; code survives reactivation.
  const otpE=client(handler);
  r=await otpE.req('POST','/api/auth/register-customer',{name:'Otp E',email:'otp-e@example.com',password:'otppass123'});
  const codeE=r.data.dev_code, otpEId=r.data.id;
  await owner.req('POST','/api/admin/users/'+otpEId+'/suspend',{});
  r=await otpE.req('POST','/api/auth/verify',{email:'otp-e@example.com',code:codeE});
  check('v1448 suspended unverified verify refused no session',r.status===400&&!r.setCookie,r.data);
  await owner.req('POST','/api/admin/users/'+otpEId+'/activate',{});
  r=await otpE.req('POST','/api/auth/verify',{email:'otp-e@example.com',code:codeE});
  check('v1448 reactivated verify with same code ok',r.status===200,r.data);
  // Login OTP expiry + resend invalidation + replay.
  const lc=client(handler);
  r=await lc.req('POST','/api/auth/login',{email:'otp-a@example.com',password:'otppass123'});
  const loginCode1=r.data.dev_code;
  check('v1448 login code expiry/resend fields',r.data.needs_login_code===true&&r.data.code_expires_in_seconds===600&&r.data.resend_after_seconds===60,r.data);
  clock+=11*60_000;
  r=await lc.req('POST','/api/auth/login-verify',{email:'otp-a@example.com',code:loginCode1});
  check('v1448 expired login code refused',r.status===400,r.data);
  r=await lc.req('POST','/api/auth/login',{email:'otp-a@example.com',password:'otppass123'});
  const loginCode2=r.data.dev_code;
  r=await lc.req('POST','/api/auth/login',{email:'otp-a@example.com',password:'otppass123'});
  check('v1448 immediate login resend cooldown, no new code',r.status===200&&r.data.resend_cooldown===true&&!r.data.dev_code&&r.data.retry_after_seconds>=1,r.data);
  clock+=61_000;
  r=await lc.req('POST','/api/auth/login',{email:'otp-a@example.com',password:'otppass123'});
  const loginCode3=r.data.dev_code;
  check('v1448 login resend after cooldown issues code',!!loginCode3,r.data);
  if(loginCode3!==loginCode2){ r=await lc.req('POST','/api/auth/login-verify',{email:'otp-a@example.com',code:loginCode2});
    check('v1448 old login code invalid after resend',r.status===400,r.data); }
  r=await lc.req('POST','/api/auth/login-verify',{email:'otp-a@example.com',code:loginCode3});
  check('v1448 resent login code works + cookie attrs',r.status===200&&/HttpOnly/.test(r.res.headers.get('set-cookie')||'')&&/SameSite=Lax/.test(r.res.headers.get('set-cookie')||'')&&/Max-Age=604800/.test(r.res.headers.get('set-cookie')||''),r.data);
  r=await lc.req('POST','/api/auth/login-verify',{email:'otp-a@example.com',code:loginCode3});
  check('v1448 login code replay refused',r.status===400,r.data);
  // Concurrent code use: exactly one wins (verify + login-verify).
  const cc1=raw(handler),cc2=raw(handler);
  r=await cc1.req('POST','/api/auth/register-customer',{name:'Conc',email:'conc@example.com',password:'concpass123'});
  const concCode=r.data.dev_code;
  const both=await Promise.all([cc1.req('POST','/api/auth/verify',{email:'conc@example.com',code:concCode}),
    cc2.req('POST','/api/auth/verify',{email:'conc@example.com',code:concCode})]);
  check('v1448 concurrent verify exactly one session',both.filter(x=>x.status===200).length===1&&both.filter(x=>x.status===400).length===1,both.map(x=>x.status));
  const lc1=raw(handler),lc2=raw(handler);
  r=await lc1.req('POST','/api/auth/login',{email:'conc@example.com',password:'concpass123'});
  const concLogin=r.data.dev_code;
  const both2=await Promise.all([lc1.req('POST','/api/auth/login-verify',{email:'conc@example.com',code:concLogin}),
    lc2.req('POST','/api/auth/login-verify',{email:'conc@example.com',code:concLogin})]);
  check('v1448 concurrent login-verify exactly one session',both2.filter(x=>x.status===200).length===1&&both2.filter(x=>x.status===400).length===1,both2.map(x=>x.status));
  // Logout without CSRF, guest logout, old token dead.
  const lo=raw(handler);
  r=await loginOtp(lo,'otp-a@example.com','otppass123');
  const loCookie=lo.cookie;
  check('v1448 raw login session cookie',r.status===200&&/^session=[a-f0-9]+$/.test(loCookie),r.data);
  r=await lo.req('POST','/api/auth/logout',{});
  check('v1448 logout without CSRF works + clears cookie',r.status===200&&/Max-Age=0/.test(r.setCookie||''),r.data);
  lo.cookie=loCookie;
  r=await lo.req('GET','/api/auth/me');
  check('v1448 logged-out token dead server-side',r.data.user===null,r.data);
  r=await raw(handler).req('POST','/api/auth/logout',{});
  check('v1448 guest logout idempotent',r.status===200&&/Max-Age=0/.test(r.setCookie||''),r.data);
  // Account switch revokes presented session.
  const sw=raw(handler);
  r=await loginOtp(sw,'route-cust@example.com','routepass123');
  const custCookie=sw.cookie;
  r=await loginOtp(sw,'owner@example.com',OWNER_PW);
  check('v1448 switch to owner routes admin',r.status===200&&r.data.user.home==='#/admin',r.data);
  const ownerCookie=sw.cookie; sw.cookie=custCookie;
  r=await sw.req('GET','/api/auth/me');
  check('v1448 previous account session revoked on switch',r.data.user===null,r.data);
  sw.cookie=ownerCookie;
  r=await sw.req('GET','/api/auth/me');
  check('v1448 new account session live',r.data.user&&r.data.user.role==='owner',r.data);
  const bearerTok=ownerCookie.replace('session=','');
  const br=raw(handler);
  r=await br.req('GET','/api/auth/me',undefined,{authorization:'Bearer '+bearerTok});
  check('v1448 bearer session accepted',r.data.user&&r.data.user.role==='owner',r.data);
  r=await br.req('GET','/api/auth/me',undefined,{authorization:'Bearer '+'f'.repeat(64)});
  check('v1448 garbage bearer rejected',r.data.user===null,r.data);
  // Suspended session deleted, reactivation does not resurrect it.
  const sus=client(handler);
  r=await loginOtp(sus,'route-cust@example.com','routepass123');
  const custId=r.data.user.id;
  await owner.req('POST','/api/admin/users/'+custId+'/suspend',{});
  r=await sus.req('GET','/api/auth/me');
  check('v1448 suspended session dead',r.data.user===null,r.data);
  await owner.req('POST','/api/admin/users/'+custId+'/activate',{});
  r=await sus.req('GET','/api/auth/me');
  check('v1448 reactivation does not resurrect session',r.data.user===null,r.data);
  r=await loginOtp(sus,'route-cust@example.com','routepass123');
  check('v1448 reactivated login works fresh',r.status===200&&r.data.user.home==='#/account',r.data);
  // Unknown-role / unverified seeded sessions are deleted on sight.
  const badUser=await store.insert('users',{name:'Bad',email:'bad-role@example.com',role:'superadmin',password_hash:'x',salt:'y',verified:1,status:'active'});
  const badTok='a'.repeat(64);
  await store.insert('sessions',{user_id:badUser.id,token_hash:sha256(badTok),csrf_token:'x',expires_at:new Date(clock+86400_000).toISOString()});
  const badC=raw(handler); badC.cookie='session='+badTok;
  r=await badC.req('GET','/api/auth/me');
  check('v1448 unknown-role session rejected + deleted',r.data.user===null&&!store._data.sessions.some(x=>x.token_hash===sha256(badTok)),r.data);
  // Expired certificate locks approved manager again; renewal unlocks.
  const expCert=(await store.list('certificates',{manager_id:pendId})).find(c=>c.status==='approved');
  await store.update('certificates',expCert.id,{expires_at:new Date(clock-86400_000).toISOString().slice(0,10)});
  r=await pend.req('GET','/api/auth/me');
  check('v1448 expired certificate routes pending',r.data.user.certificate_status==='expired'&&r.data.user.certificate_approved===false&&r.data.user.home==='#/manager-pending',r.data);
  r=await pend.req('GET','/api/manager/vendors');
  check('v1448 expired certificate dashboard locked',r.status===403&&r.data.code==='certificate_pending',r.data);
  r=await pend.req('POST','/api/manager/certificates',{cert_type:'Food Licence',certificate_number:'PFA-RENEW-1',issuing_authority:'Punjab Food Authority',certificate_expires_at:'2029-12-31',certificate_file_base64:CERT_PNG});
  check('v1448 renewal upload allowed while expired',r.status===201&&r.data.status==='pending',r.data);
  const renewId=r.data.id;
  r=await pend.req('GET','/api/auth/me');
  check('v1448 renewal pending still locked',r.data.user.certificate_approved===false&&r.data.user.home==='#/manager-pending',r.data);
  await owner.req('POST','/api/admin/certificates/'+renewId+'/approve',{});
  r=await pend.req('GET','/api/auth/me');
  check('v1448 renewal approved unlocks dashboard',r.data.user.certificate_approved===true&&r.data.user.home==='#/manager',r.data);
  const today=new Date(clock).toISOString().slice(0,10);
  r=await guest.req('POST','/api/auth/register-manager',{name:'Today Cert',email:'today-cert@example.com',password:'todaypass123',
    certificate_type:'Food Licence',certificate_number:'PFA-TODAY',issuing_authority:'Punjab Food Authority',
    certificate_expires_at:today,certificate_file_base64:CERT_PNG});
  check('v1448 certificate expiring today refused at register',r.status===400&&/future date/.test(r.data.error),r.data);
  // Forgot-password cooldown keeps first link valid.
  const fp=client(handler);
  r=await fp.req('POST','/api/auth/register-customer',{name:'Fp',email:'fp@example.com',password:'fppass1234'});
  r=await fp.req('POST','/api/auth/verify',{email:'fp@example.com',code:r.data.dev_code});
  r=await guest.req('POST','/api/auth/forgot-password',{email:'fp@example.com'});
  const fpTok=r.data.dev_token;
  r=await guest.req('POST','/api/auth/forgot-password',{email:'fp@example.com'});
  check('v1448 forgot resend cooldown generic',r.status===200&&!r.data.dev_token,r.data);
  r=await guest.req('POST','/api/auth/reset-password',{email:'fp@example.com',token:fpTok,new_password:'fpnewpass123'});
  check('v1448 first reset link still valid after cooldown resend',r.status===200,r.data);
  r=await fp.req('GET','/api/auth/me');
  check('v1448 reset revokes sessions',r.data.user===null,r.data);
  // Upload cache rules.
  r=await pend.req('POST','/api/uploads',{kind:'proof',content_base64:CERT_PNG});
  const proofKey=r.data.key;
  r=await pend.req('GET','/api/uploads?key='+encodeURIComponent(proofKey));
  check('v1448 private proof no-store + vary',r.status===200&&r.res.headers.get('cache-control')==='private, no-store'&&/Cookie/.test(r.res.headers.get('vary')||''),r.res.headers.get('cache-control'));
  r=await guest.req('GET','/api/uploads?key='+encodeURIComponent(proofKey));
  check('v1448 guest private proof 403',r.status===403,r.data);
  await store.insert('uploads',{key:'gallery/seed-public',owner_id:pendId,kind:'gallery',mime:'image/png',visibility:'public',size_bytes:9});
  blobs.set('gallery/seed-public',Buffer.from([1,2,3]));
  r=await guest.req('GET','/api/uploads?key=gallery%2Fseed-public');
  check('v1448 approved gallery private short cache only',r.status===200&&r.res.headers.get('cache-control')==='private, max-age=300, must-revalidate',r.res.headers.get('cache-control'));
  await store.insert('uploads',{key:'menu/seed-public',owner_id:pendId,kind:'menu',mime:'image/png',visibility:'public',size_bytes:9});
  blobs.set('menu/seed-public',Buffer.from([1,2,3]));
  r=await guest.req('GET','/api/uploads?key=menu%2Fseed-public');
  check('v1448 public menu art public cache',r.status===200&&r.res.headers.get('cache-control')==='public, max-age=86400',r.res.headers.get('cache-control'));
  // Frontend routing statics.
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  check('v1448 client 401 only on sign_in_required',appJs.includes("j.code==='sign_in_required'")&&appJs.includes('Wrong-password/code 401s'));
  check('v1448 client certificate_pending routes pending',appJs.includes("j.code==='certificate_pending'")&&appJs.includes("location.hash='#/manager-pending'"));
  check('v1448 client pending fail-closed + validated home',appJs.includes('user.certificate_approved!==true')&&appJs.includes('user.home===own'));
  check('v1448 client clears privileged caches on switch/logout',appJs.includes('function clearPrivilegedUi()')&&appJs.includes('adminData=null; mgrData=null'));
  check('v1448 client wrong-role panels manager/admin/pending',appJs.includes("wrongRolePanel('Manager dashboard')")&&appJs.includes("wrongRolePanel('Admin dashboard')")&&appJs.includes("wrongRolePanel('Approval pending')"));
  check('v1448 client resend cooldown honest',appJs.includes('resend_cooldown')&&appJs.includes('The previous code no longer works'));
}
{
  // v1.4.48 password-only path (no email configured): routing +
  // 7-day session expiry deletes the session row.
  let clock2=NOW; const store2=seedStore();
  const h2=createHandler({store:store2,env:{ADMIN_EMAIL:'boss2@example.com',ADMIN_PASSWORD:'boss-password-123',NODE_ENV:'production'},
    now:()=>clock2,blobStore:async()=>({set:async()=>{},get:async()=>null,delete:async()=>{}})});
  const boss=client(h2);
  let r=await boss.req('POST','/api/auth/login',{email:'boss2@example.com',password:'boss-password-123'});
  check('v1448 password-only owner routes admin + Secure cookie',r.status===200&&r.data.user.home==='#/admin'&&/Secure/.test(r.res.headers.get('set-cookie')||''),r.data);
  r=await boss.req('POST','/api/admin/accounts',{name:'Pw Cust',email:'pw-cust@example.com',role:'customer',password:'pwpass1234'});
  check('v1448 admin-created customer home account',r.status===201&&r.data.user.home==='#/account',r.data);
  const pc=client(h2);
  r=await pc.req('POST','/api/auth/login',{email:'pw-cust@example.com',password:'pwpass1234'});
  check('v1448 password-only customer routes account',r.status===200&&r.data.user.home==='#/account',r.data);
  const pcId=r.data.user.id;
  clock2+=7*86400_000+1000;
  r=await pc.req('GET','/api/auth/me');
  check('v1448 expired session me null + row deleted',r.data.user===null&&!store2._data.sessions.some(x=>x.user_id===pcId),r.data);
  r=await pc.req('GET','/api/account/orders');
  check('v1448 expired session private 401 sign_in_required',r.status===401&&r.data.code==='sign_in_required',r.data);
  const lo2=raw2(h2);
  function raw2(h){ let cookie=''; return {async req(method,p,body){ const hd={}; if(cookie)hd.cookie=cookie;
    if(body!==undefined)hd['Content-Type']='application/json';
    const res=await h(new Request('https://example.test'+p,{method,headers:hd,body:body!==undefined?JSON.stringify(body):undefined}));
    const sc=res.headers.get('set-cookie'); if(sc){const m=/session=([a-f0-9]+)/.exec(sc);cookie=m?'session='+m[1]:'';}
    let data; const t=await res.text(); try{data=JSON.parse(t);}catch{data=t;}
    return {status:res.status,data,res,setCookie:sc}; }}; }
  r=await lo2.req('POST','/api/auth/login',{email:'pw-cust@example.com',password:'pwpass1234'});
  r=await lo2.req('POST','/api/auth/logout',{});
  check('v1448 production logout clear cookie Secure',r.status===200&&/Secure/.test(r.setCookie||'')&&/Max-Age=0/.test(r.setCookie||''),r.setCookie);
}
{
  // v1.4.48 admin-setup path routing + one-time disable.
  const store3=seedStore();
  const h3=createHandler({store:store3,env:{ADMIN_EMAIL:'setup-boss@example.com',ADMIN_SETUP_TOKEN:'setup-token-0123456789-abcdefghij',NODE_ENV:'development'},
    now:()=>NOW,blobStore:async()=>({set:async()=>{},get:async()=>null,delete:async()=>{}})});
  const c3=client(h3);
  let r=await c3.req('POST','/api/auth/admin-setup',{email:'setup-boss@example.com',token:'setup-token-0123456789-abcdefghij',password:'setup-pass-123'});
  check('v1448 admin-setup routes admin home',r.status===200&&r.data.user.role==='owner'&&r.data.user.home==='#/admin',r.data);
  r=await client(h3).req('POST','/api/auth/admin-setup',{email:'setup-boss@example.com',token:'setup-token-0123456789-abcdefghij',password:'setup-pass-456'});
  check('v1448 admin-setup second time disabled 410',r.status===410,r.data);
  r=await client(h3).req('POST','/api/auth/login',{email:'setup-boss@example.com',password:'setup-pass-123'});
  check('v1448 setup password login routes admin',r.status===200&&r.data.user.home==='#/admin',r.data);
}

{
  // v1.4.50 public footer/newsletter on Home only; inner pages specific.
  const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
  const stylesCss=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
  const shell=indexHtml.replace(/<noscript>[\s\S]*?<\/noscript>/,'');
  const homeFn=appJs.slice(appJs.indexOf('function homeFooter()'),appJs.indexOf('async function renderHome'));
  const renderHomeFn=appJs.slice(appJs.indexOf('async function renderHome'),appJs.indexOf('window.setSort='));
  check('v1476 footer Home/front only; inner no footer; hero restored',
    !indexHtml.includes('<footer')&&!appJs.includes('slimFooter')
    &&homeFn.includes('<footer class="home-footer"')&&homeFn.includes('#/about')&&homeFn.includes('#/privacy')
    &&(appJs.match(/homeFooter\(\)/g)||[]).length===2
    &&renderHomeFn.includes('${homeFooter()}')
    &&stylesCss.includes('.home-footer{')&&!stylesCss.includes('.slim-footer')
    &&indexHtml.includes('Restaurants, karahi houses, BBQ spots and sweet shops across Pakistan.')
    &&stylesCss.includes('min-height:clamp(560px,calc(100vh - 180px),800px)'));
  check('v1479 front footer copyright right side PC, phone unchanged',
    stylesCss.includes('.home-footer-copy{justify-self:end;text-align:right;white-space:nowrap}')&&homeFn.includes('home-footer-main')&&homeFn.includes('home-footer-bottom')&&homeFn.includes('newsletter-row')
    &&homeFn.includes('© Zaiqa Pakistan by Muhammad Hashir'));
  check('v1449 legal/delete/newsletter not in shell chrome (noscript fallback excepted)',
    !shell.includes('#/about')&&!shell.includes('#/contact')&&!shell.includes('#/privacy')
    &&!shell.includes('#/terms')&&!shell.includes('/delete-account.html')&&!shell.includes('nlEmail'));
  check('v1449 exactly one notifications bell in header',
    (indexHtml.match(/id="notifWrap"/g)||[]).length===1
    &&(indexHtml.match(/id="notifBtn"/g)||[]).length===1
    &&indexHtml.indexOf('id="themeBtn"')<indexHtml.indexOf('id="notifWrap"')
    &&indexHtml.indexOf('id="notifWrap"')<indexHtml.indexOf('id="bellBtn"'));
  check('v1449 required header nav kept (brand/location/search/theme/bell/account/cart/orders/offers/download)',
    indexHtml.includes('class="brand"')&&indexHtml.includes('id="deliverCityBtn"')
    &&indexHtml.includes('id="topSearch"')&&indexHtml.includes('id="themeBtn"')
    &&indexHtml.includes('id="notifBtn"')&&indexHtml.includes('id="bellBtn"')
    &&indexHtml.includes('data-bnav="cart"')&&indexHtml.includes('data-bnav="track"')
    &&indexHtml.includes('nav-restaurants')&&indexHtml.includes('header-download'));
  { const bnav=indexHtml.split('class="bottomnav"')[1].split('</nav>')[0];
    const keys=[...bnav.matchAll(/data-bnav="([^"]+)"/g)].map(m=>m[1]).join(',');
    check('v1452 phone bottom nav Home/Saved/Cart/Orders/Login-Profile only',
      keys==='home,saved,cart,track,login,profile',keys); }
  check('v1449 one visible For-restaurants + Download set per device (PC header, phone hero)',
    (indexHtml.match(/href="#\/offers"/g)||[]).length===2
    &&(indexHtml.match(/href="#\/download"/g)||[]).length===2
    &&stylesCss.includes('.hero-key-actions{display:none}')
    &&stylesCss.includes('@media(max-width:900px)')&&stylesCss.includes('.header-action{display:none}'));
  const about=appJs.slice(appJs.indexOf('function renderAbout()'),appJs.indexOf('function renderContact()'));
  check('v1476 legal/copyright Home footer + About; inner no footer',
    homeFn.includes('href="#/about"')&&homeFn.includes('href="#/privacy"')&&homeFn.includes('© Zaiqa')
    &&homeFn.includes('onsubmit="toggleNewsletter(event)"')
    &&about.includes('<h3>Help &amp; legal</h3>')&&about.includes('Guests cannot delete an account')
    &&about.includes('href="#/contact">Contact Zaiqa</a>')&&about.includes('href="#/privacy">Privacy Policy</a>')
    &&about.includes('href="#/terms">Terms of Use</a>')&&about.includes('href="/delete-account.html">Account deletion</a>')
    &&about.includes('© Zaiqa Pakistan by Muhammad Hashir')&&!about.includes('toggleNewsletter(event)'));
  const profile=appJs.slice(appJs.indexOf('function renderAccount()'),appJs.indexOf('async function loadOnboarding()'));
  check('v1449 Profile legal links once, no download panel duplicate, delete last after logout',
    profile.includes('href="#/about">About &amp; help</a>')&&profile.includes('href="#/privacy"')
    &&profile.includes('href="#/terms"')&&profile.includes('href="#/contact"')
    &&!profile.includes('downloadPanel()')&&!profile.includes('subscribe(event)')
    &&profile.indexOf('<h3>Log out</h3>')<profile.indexOf('${deleteBox}`;'));
  check('v1449 download lives on header/hero + its own page only',
    appJs.includes('function renderDownload()')&&appJs.includes('downloadPanel(true)')
    &&(appJs.match(/downloadPanel\(/g)||[]).length===2);
  const login=appJs.slice(appJs.indexOf('async function renderLogin(my)'),appJs.indexOf('window.doLogin='));
  check('v1449 guest entry to help hub is one About link on Login',
    (login.match(/href="#\/about"/g)||[]).length===1&&login.includes('About &amp; help')
    &&!login.includes('#/privacy')&&!login.includes('/delete-account.html'));
  const register=appJs.slice(appJs.indexOf('async function renderRegister(my)'),appJs.indexOf('window.regChoice='));
  check('v1449 register agreement line terms+privacy at signup only',
    register.includes('By registering you agree to the <a href="#/terms">Terms of Use</a> and <a href="#/privacy">Privacy Policy</a>'));
  check('v1449 all page routes still exist (own page each)',
    ['vendor','offers','download','saved','about','contact','privacy','terms','login','register',
     'forgot-password','reset-password','manager-pending','manager','staff','admin','admin-setup',
     'account','track','cart','newsletter-confirm','newsletter-unsubscribe']
     .every(r=>appJs.includes("route==='"+r+"'")));
  check('v1449 standalone delete/privacy pages kept for stores, cross-linked once',
    fs.existsSync(path.join(DIR,'public/delete-account.html'))
    &&fs.readFileSync(path.join(DIR,'public/privacy.html'),'utf8').includes('/delete-account.html')
    &&appJs.includes('href="/delete-account.html">account deletion page</a>'));
  check('v1449 pending lock + role nav rules untouched',
    appJs.includes("managerPending(me)&&route!=='manager-pending'")
    &&appJs.includes('[data-bnav="cart"],[data-bnav="track"]')
    &&appJs.includes('data-download-cta')&&stylesCss.includes('html[data-zaiqa-installed="1"] [data-download-cta]'));
  // v1.4.51 grouped menus: one specific button, options inside.
  check('v1451 account menu exists once, update+logout inside, logout last',
    (indexHtml.match(/id="accountMenu"/g)||[]).length===1
    &&(indexHtml.match(/id="updateBtn"/g)||[]).length===1
    &&(indexHtml.match(/id="accountLogout"/g)||[]).length===1
    &&indexHtml.indexOf('id="accountMenu"')<indexHtml.indexOf('id="updateBtn"')
    &&indexHtml.indexOf('id="updateBtn"')<indexHtml.indexOf('id="accountLogout"')
    &&indexHtml.includes('role="menu" aria-label="Account"'));
  check('v1451 primary header actions stay visible outside menus',
    indexHtml.includes('data-bnav="cart"')&&indexHtml.includes('data-bnav="track"')
    &&indexHtml.includes('nav-restaurants')&&indexHtml.includes('header-download')
    &&indexHtml.includes('id="deliverCityBtn"')&&indexHtml.includes('id="topSearch"')
    &&indexHtml.indexOf('id="themeBtn"')<indexHtml.indexOf('id="notifWrap"')
    &&indexHtml.indexOf('id="notifWrap"')<indexHtml.indexOf('id="bellBtn"')
    &&indexHtml.includes('hero-action-restaurants')&&indexHtml.includes('Browse restaurants'));
  check('v1451 account menu role sequence, guest direct login, pending locked out',
    appJs.includes('function paintAccountMenu()')
    &&appJs.includes("const signedIn=!!me&&!managerPending(me)")
    &&appJs.includes("if(!me||managerPending(me)){ location.hash = me ? roleHomeHash(me) : '#/login'; return; }")
    &&appJs.includes("item('#/manager','Manager dashboard')")
    &&appJs.includes("item('#/admin','Admin dashboard')")
    &&appJs.includes("item('#/account','My account')")
    &&appJs.includes("item('#/about','About & help')")
    &&!appJs.includes('accountMenuItems')===false);
  check('v1451 menu aria + Esc/outside/arrow/focus-return/one-open',
    appJs.includes('aria-haspopup="menu" aria-expanded="false"')
    &&appJs.includes("btn.setAttribute('aria-expanded',opening?'true':'false')")
    &&appJs.includes("e.key==='Escape'")&&appJs.includes('closeMenus(null,true)')
    &&appJs.includes("e.key==='ArrowDown'")&&appJs.includes("e.key==='ArrowUp'")
    &&appJs.includes("e.key==='Home'")&&appJs.includes("e.key==='End'")
    &&appJs.includes("i.setAttribute('role','menuitem')")
    &&appJs.includes('function closeMenus(exceptId,focusBack)'));
  check('v1451 no details/summary pseudo-menus left, actionRow primary+manage',
    !appJs.includes('<details class="manage-menu">')&&!appJs.includes('<summary')
    &&appJs.includes('function actionRow(primary,manage,label)')
    &&appJs.includes('function menuButton(label, itemsHtml, cls)'));
  check('v1451 vendor secondary grouped, call/maps/route/WhatsApp primary',
    appJs.includes("menuButton('More',`<button class=\"manage-item\" type=\"button\" onclick=\"shareVendor(")
    &&appJs.includes('Report listing')&&appJs.includes('Contact Zaiqa</a>')
    &&appJs.includes('Route from my location')&&appJs.includes('Open in OpenStreetMap')
    &&appJs.includes('Direct WhatsApp order')
    &&(appJs.match(/onclick="shareVendor\(/g)||[]).length===1
    &&(appJs.match(/reportListing\(\$\{v\.id\}/g)||[]).length===1);
  check('v1451 profile quick primary visible, secondary in one More menu',
    appJs.includes("menuButton('More',mi('#/saved','Saved places')")
    &&appJs.includes("menuButton('More',mi('#/manager?tab=orders','Orders')")
    &&appJs.includes("menuButton('More',mi('#/admin?tab=approvals','Approvals')")
    &&appJs.includes('Browse restaurants</a> ${menuButton'));
  check('v1451 order next-step primary, Cancel inside Manage (manager+staff)',
    appJs.includes("Cancel order</button>`:'')}")
    &&(appJs.match(/Cancel order/g)||[]).length===2
    &&appJs.includes('Mark ${nx.replace')&&appJs.includes("Mark ${nextOf[o.status].replace"));
  check('v1451 staff revoke + admin review moderation inside Manage, approve/reject primary',
    appJs.includes("menuButton('Manage',`<button class=\"manage-item danger-item\" type=\"button\" onclick=\"revokeStaff(")
    &&appJs.includes('Soft-delete review')
    &&appJs.includes("adminPay(${p.id},'approve')")&&appJs.includes("adminCert(${c.id},'approve')")
    &&appJs.includes("adminVendor(${v.id},'approve')"));
  check('v1451 cart clear grouped, browse/track visible; delete only profile danger last',
    appJs.includes("menuButton('More',`<button class=\"manage-item danger-item\" type=\"button\" onclick=\"cartPageClear()\">Clear cart</button>`)")
    &&appJs.includes('Browse more restaurants')&&appJs.includes('Track order</a>')
    &&!indexHtml.includes('Delete my account')
    &&appJs.includes('Danger zone — Delete my account'));
  check('v1451 menu CSS phone bottom-sheet + desktop dropdown + theme colours',
    stylesCss.includes('v1.4.51 grouped menus')
    &&stylesCss.includes('.account-menu{position:absolute')
    &&stylesCss.includes('bottom:calc(84px + env(safe-area-inset-bottom,0px))')
    &&stylesCss.includes('.manage-list[hidden]{display:none}')
    &&stylesCss.includes('.account-wrap:has(#updateBtn.update-available) .account-dot')
    &&stylesCss.includes('background:var(--card);color:var(--ink)'));
}

  // v1.4.52 Saved on phone + public tracking privacy.
  { const idx=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
    const bnav=idx.split('class="bottomnav"')[1].split('</nav>')[0];
    const appJs2=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const coreJs2=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
    check('v1452 Saved in phone bottom nav, search one position on top',
      bnav.includes('href="#/saved" data-bnav="saved"')&&bnav.includes('>Saved</span>')
      &&!bnav.includes('bnavSearch')&&idx.includes('id="topSearch"')
      &&!appJs2.includes('bnavSearch'));
    check('v1452 Saved purpose explained guest + customer, team hidden',
      appJs2.includes('Saved places are your favourite restaurants')
      &&appJs2.includes('quick reordering')
      &&appJs2.includes("querySelectorAll('[data-bnav=\"saved\"]')")
      &&appJs2.includes("(!me||me.role==='customer')"));
    const trackFn=appJs2.slice(appJs2.indexOf('function renderTrack()'),appJs2.indexOf('function renderStaff()'));
    check('v1452 track form reference+code only, no phone field/details',
      trackFn.includes('name="reference"')&&trackFn.includes('name="tracking_code"')
      &&!trackFn.includes('name="phone"')&&!trackFn.includes('customer_phone')
      &&!trackFn.includes('j.grand_total_pkr')&&!trackFn.includes('j.items')
      &&trackFn.includes('Only the status is shown')
      &&trackFn.includes('no personal details'));
    check('v1452 server public track status-only, legacy no-hash refused',
      coreJs2.includes('Public tracking (v1.4.52): reference + private tracking code')
      &&coreJs2.includes('o.tracking_token_hash&&safeEqual')
      &&!coreJs2.includes("check the reference, phone number and tracking code")
      &&coreJs2.includes("store.list('order_intents',{customer_id:auth.user.id}"));
  }

  // v1.4.53 live-inspect 21 minor fixes.
  { const appJs3=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css3=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const vendorFn=appJs3.slice(appJs3.indexOf('async function renderVendor'),appJs3.indexOf('window.loadVendorMap'));
    check('v1453 PC bottom nav hidden 721+, phone padding kept',
      css3.includes('@media(min-width:721px)')&&css3.includes('.bottomnav{display:none!important}')
      &&css3.includes('@media(max-width:720px){body{padding-bottom:calc(92px'));
    check('v1453 hero contrast overlay + text panel',
      css3.includes('rgba(3,28,15,.86)')&&css3.includes('.hero-text{background:rgba(3,28,15,.34)'));
    check('v1453 duplicate listings/photos reduced',
      appJs3.includes('aiIds')&&appJs3.includes('fast.length>=4')&&appJs3.includes('pool[Math.abs(Number(v.id)'));
    check('v1453 search count disclosure chips persist clear-one',
      appJs3.includes('Showing ${shown.length} of ${list.length}')&&appJs3.includes('closest matches, not exact')
      &&appJs3.includes('active-chips')&&appJs3.includes('zaiqa-search-state')&&appJs3.includes('clearOneFilter'));
    check('v1453 filters clear does not clear search text',
      !/clearFilters=\(\)=>\{[^}]*state\.q=''/.test(appJs3));
    check('v1453 vendor back visible, map in top section',
      vendorFn.indexOf('Back to restaurants')<vendorFn.indexOf('Location &amp; map')
      &&vendorFn.includes('vendor-back'));
    check('v1453 guest save explanation + return after login',
      appJs3.includes('zaiqa-after-login')&&appJs3.includes('we will bring you back here'));
    check('v1453 hours compact today + empty CTAs + track explanation',
      css3.includes('.hours-wrap{max-width:560px')&&appJs3.includes('>Today</span>')
      &&appJs3.includes('empty-state')&&appJs3.includes('Lost the code?'));
    check('v1453 login code focus masked expiry resend one-primary',
      appJs3.includes('maskEmail')&&appJs3.includes('expires in about 10 minutes')
      &&appJs3.includes("btn.textContent='Code sent")&&appJs3.includes('loginResendWait')
      &&appJs3.includes('codeEl.focus()'));
    check('v1453 register duplicate forms collapsed autofill confirm strength',
      appJs3.includes('id="invitedPanel" hidden')&&appJs3.includes('id="verifyPanel" hidden')
      &&appJs3.includes('name="confirm_password"')&&appJs3.includes('Strength: ')
      &&appJs3.includes('autocomplete="one-time-code"'));
    check('v1453 auth width/button + owner checklist/pricing value',
      css3.includes('.auth-page,.narrow-page{max-width:640px')&&css3.includes('.auth-submit{width:100%')
      &&appJs3.includes('owner-checklist')&&appJs3.includes('Most popular')&&appJs3.includes('per day'));
    check('v1453 dashboard tabs logout stats dates empty next',
      css3.includes('.dash-side-foot{position:sticky')&&appJs3.includes("t.scrollIntoView({block:'nearest',inline:'center'})")
      &&appJs3.includes('stat-days')&&appJs3.includes('Open approvals')&&appJs3.includes('Next step'));
    check('v1453 theme sync buttons borders location download contact',
      appJs3.includes("addEventListener('storage'")&&appJs3.includes('onchange="setTheme(this.value)"')
      &&css3.includes('#deliverCityText{max-width:180px')&&css3.includes('.narrow-page .panel{max-width:640px'));
  }
  // v1.4.54 phone restaurant map on top like PC.
  { const appJs4=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css4=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const vf=appJs4.slice(appJs4.indexOf('async function renderVendor'),appJs4.indexOf('window.loadVendorMap'));
    check('v1454 map top (superseded v1460 map-first): map -> header -> hours -> menu',
      vf.indexOf('Location &amp; map')<vf.indexOf('sheet-head')
      &&vf.indexOf('Location &amp; map')<vf.indexOf('<h3>Opening hours</h3>')
      &&vf.indexOf('<h3>Opening hours</h3>')<vf.indexOf('<h3>Menu</h3>')
      &&vf.indexOf('Location &amp; map')<vf.indexOf('<h3>Reviews'));
    check('v1454 map actions grouped under map once',
      vf.includes('vendor-map-actions')
      &&(vf.match(/Route from my location/g)||[]).length===1
      &&(vf.match(/gpsRouteMap\(this\)/g)||[]).length===1
      &&vf.indexOf('vendor-map-actions')>vf.indexOf('map-tiles'));
    check('v1454 compact phone map, clean menu flow',
      css4.includes('@media(max-width:720px)')
      &&css4.includes('.vendor-map-panel .map-wrap{min-height:230px')
      &&css4.includes('.vendor-map-panel .map-wrap iframe{height:230px}')
      &&css4.includes('.vendor-map-actions{display:grid;grid-template-columns:1fr 1fr'));
  }

  // v1.4.56 one clean button shadow animation (no double-double).
  { const css5=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
    const appJs5=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const rules=[...css5.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m=>({sel:m[1].trim(),body:m[2]}));
    const hoverTransform=rules.filter(r=>r.sel.includes(':hover')&&/transform\s*:/.test(r.body));
    const activeFx=rules.filter(r=>r.sel.includes(':active')&&/(transform|animation)\s*:/.test(r.body));
    check('v1455 no hover transform / no active transform-or-animation anywhere',
      hoverTransform.length===0&&activeFx.length===0,
      [...hoverTransform,...activeFx].map(r=>r.sel).join(' | '));
    check('v1455 no scale, ripple, or dashboard slide-in replay after Save',
      !css5.includes('scale(')&&!css5.toLowerCase().includes('ripple')
      &&!css5.includes('dashIn')&&!css5.includes('panelIn')
      &&!appJs5.toLowerCase().includes('ripple')&&!appJs5.includes('.animate('));
    const transitions=rules.flatMap(r=>[...r.body.matchAll(/transition\s*:\s*([^;}]+)/g)].map(m=>({sel:r.sel,val:m[1].trim()})));
    const multi=transitions.filter(t=>t.val.split(',').length>1&&!t.sel.includes('.zq-toast'));
    const btnTrans=transitions.filter(t=>/(^|[,\s])(button|\.btn|\.small|\.claim-btn|\.cta-orange|\.search-go|\.qty-btn|\.heart-btn|\.filter-btn|\.active-chip|\.ghost-btn|\.map-back|\.update-btn|\.bell-btn|\.theme-btn|\.notif-btn|\.header-action|\.hero-action|\.dash-side|\.bottomnav|\.deliver-city|\.manage-btn|\.ai-add|\.link-btn)/.test(t.sel));
    check('v1455 button transitions animate box-shadow only (toast exempt)',
      multi.length===0&&btnTrans.length>0
      &&btnTrans.every(t=>t.val==='none'||/^box-shadow\s/.test(t.val)),
      JSON.stringify({multi,btnTrans}));
    const anims=rules.flatMap(r=>[...r.body.matchAll(/animation\s*:\s*([^;}]+)/g)].map(m=>m[1].trim()));
    check('v1455 only status-pulse/spinner/none animations remain',
      anims.every(a=>a==='none'||a.startsWith('pulse')||a.startsWith('zq-spin')),anims.join(' | '));
    check('v1455 single shadow hover/press, tap-flash off, dark + reduced-motion + focus ring',
      css5.includes('--btn-shadow-hover:')&&css5.includes('--btn-shadow-press:')
      &&css5.includes(':root[data-theme="dark"]{--btn-shadow-hover:')
      &&css5.includes('@media(hover:hover)')
      &&css5.includes('button:not(:disabled):active')
      &&css5.includes('box-shadow:var(--btn-shadow-press)')
      &&css5.includes('-webkit-tap-highlight-color:transparent')
      &&css5.includes('@media(prefers-reduced-motion:reduce)')
      &&css5.includes(':focus-visible{outline:3px solid var(--focus-ring)'));
  }

  // v1.4.56 phone audit 360/390 (screenshot: map bottom, Back hidden).
  { const css6=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const appJs6=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const vf6=appJs6.slice(appJs6.indexOf('async function renderVendor'),appJs6.indexOf('window.loadVendorMap'));
    check('v1456 back visible above card, no negative sheet margin wins',
      css6.includes('.vendor-back-row{position:relative;z-index:2')
      &&css6.lastIndexOf('.sheet-card{margin-top:0}')>css6.lastIndexOf('.sheet-card{margin:-26px')
      &&vf6.indexOf('vendor-back-row')<vf6.indexOf('vendor-map-panel'));
    check('v1456 map on top (superseded v1460 map-first), before header/hours/menu',
      vf6.indexOf('vendor-map-panel')<vf6.indexOf('sheet-head')
      &&vf6.indexOf('vendor-map-panel')<vf6.indexOf('<h3>Opening hours</h3>')
      &&vf6.indexOf('vendor-map-panel')<vf6.indexOf('<h3>Menu</h3>'));
    check('v1456 sample thumb contained, ribbon cannot overlap title',
      css6.includes('.sheet-head .sample-art.sheet-thumb,.sheet-head .sheet-thumb{width:64px;height:64px;flex:0 0 64px')
      &&css6.includes('overflow:hidden;position:relative}')
      &&css6.includes('.sheet-head .sample-ribbon{left:0;right:0;bottom:0'));
    check('v1456 phone stacked map actions + GPS note block, nav clearance',
      css6.includes('.vendor-map-actions{grid-template-columns:1fr}')
      &&css6.includes('body{padding-bottom:calc(104px + env(safe-area-inset-bottom,0px))}')
      &&css6.includes('scroll-padding-bottom:calc(112px')
      &&css6.includes('.zq-toast{bottom:calc(102px'));
    check('v1456 360/390 header + page safeguards',
      css6.includes('@media(max-width:400px)')
      &&css6.includes('.deliver-city{max-width:112px')
      &&css6.includes('input,select,textarea{font-size:16px;max-width:100%}')
      &&css6.includes('.notif-panel,.account-menu,.city-menu,.theme-menu,.manage-menu{max-width:calc(100vw - 24px)}'));
  }

  // v1.4.59 phone notifications: bell position, bottom sheet, exact-one
  // read, true unread count past 100, owner admin-row isolation.
  { const appJs7=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css7=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const idx7=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
    check('v1457 bell before account, guest-hidden wrap, close button',
      idx7.indexOf('id="themeBtn"')<idx7.indexOf('id="notifWrap"')
      &&idx7.indexOf('id="notifWrap"')<idx7.indexOf('id="bellBtn"')
      &&idx7.includes('id="notifWrap" hidden')&&idx7.includes('id="notifClose"')
      &&css7.includes('.notif-wrap[hidden],.notif-badge[hidden],#notifMarkAll[hidden]{display:none!important}'));
    check('v1457 phone bottom sheet above bottom nav, list scrolls inside',
      css7.includes('bottom:calc(84px + env(safe-area-inset-bottom,0px))')
      &&css7.includes('max-height:min(72dvh,calc(100dvh - 104px))')
      &&css7.includes('.notif-list{flex:1 1 auto;min-height:0;overscroll-behavior:contain')
      &&css7.lastIndexOf('.notif-panel{position:fixed;top:auto')>css7.lastIndexOf('.notif-panel{position:fixed;top:calc(var(--header-h'));
    check('v1457 exact-one optimistic read + double-tap guard + offline queue',
      appJs7.includes('const wasUnread=!!(n&&!n.is_read)')
      &&appJs7.includes('if(wasUnread) notifUnread=Math.max(0,notifUnread-1)')
      &&!appJs7.includes('notifUnread-(n&&!n.is_read?0:0)')
      &&appJs7.includes('notifOpening.has(Number(id))')
      &&appJs7.includes("/^\\/api\\/notifications\\/\\d+\\/read$/.test(path)) return 'notifications'")
      &&appJs7.includes('if(!offOnline&&notifCache.length){ paintNotifBadge(); paintNotifPanel(); return; }'));
    check('v1457 deep-link anchors: manager payment row + highlight retry',
      appJs7.includes('<p data-focus="payment-${p.id}">${esc(p.plan)}')
      &&appJs7.includes('data-focus="order-${o.id}"')&&appJs7.includes('data-focus="review-${r.id}"')
      &&appJs7.includes('data-focus="dish-${m.id}"')&&appJs7.includes('data-focus="payment-${p.id}"')
      &&appJs7.includes('highlightFocusTarget(true),700'));
    // Functional: fresh handler/store.
    const store7=seedStore();
    const handler7=createHandler({store:store7,
      env:{ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'},
      now:()=>NOW,sendEmail:async()=>{},
      blobStore:async()=>({set:async()=>{},get:async()=>null,delete:async()=>{}})});
    const guest7=client(handler7);
    let r7=await guest7.req('GET','/api/notifications');
    check('v1457 guest notifications 401 (no bell data)',r7.status===401,r7.status);
    const cust7=client(handler7);
    r7=await cust7.req('POST','/api/auth/register-customer',{name:'Bell Cust',email:'bellcust@example.com',password:'bellpass123'});
    r7=await cust7.req('POST','/api/auth/verify',{email:'bellcust@example.com',code:r7.data.dev_code});
    const custId7=(await store7.find('users',{email:'bellcust@example.com'})).id;
    for(let i=0;i<105;i++)
      await store7.insert('notifications',{audience:'customer',user_id:custId7,type:'order_status',title:'n'+i,body:'',link:'#/account?order='+(i+1),is_read:0});
    const readOne7=await store7.insert('notifications',{audience:'customer',user_id:custId7,type:'t',title:'already',is_read:1});
    r7=await cust7.req('GET','/api/notifications');
    check('v1457 unread true count past 100 page',r7.data.unread===105&&r7.data.notifications.length===100,r7.data.unread);
    const target7=r7.data.notifications.find(n=>!n.is_read);
    r7=await cust7.req('POST','/api/notifications/'+target7.id+'/read',{});
    check('v1457 tap returns exact deep link',r7.status===200&&r7.data.link===target7.link,r7.data);
    r7=await cust7.req('GET','/api/notifications');
    check('v1457 exact one read, unread drops by one',r7.data.unread===104
      &&r7.data.notifications.find(n=>n.id===target7.id).is_read===true
      &&r7.data.notifications.filter(n=>!n.is_read).length===98,r7.data.unread);
    r7=await cust7.req('POST','/api/notifications/read',{});
    r7=await cust7.req('GET','/api/notifications');
    check('v1457 mark-all-read zeroes badge',r7.data.unread===0,r7.data.unread);
    // Owner: admin rows are audience=admin + user_id NULL only.
    const owner7=client(handler7);
    r7=await owner7.req('POST','/api/auth/login',{email:'owner@example.com',password:OWNER_PW});
    if(r7.data&&r7.data.needs_login_code)
      r7=await owner7.req('POST','/api/auth/login-verify',{email:'owner@example.com',code:r7.data.dev_code});
    for(let i=0;i<3;i++)
      await store7.insert('notifications',{audience:'admin',user_id:null,type:'payment',title:'adm'+i,link:'#/admin?tab=payments&payment='+(i+1),is_read:0});
    const stray7=await store7.insert('notifications',{audience:'admin',user_id:custId7,type:'payment',title:'stray',is_read:0});
    r7=await owner7.req('GET','/api/notifications');
    check('v1457 owner sees only true admin rows',r7.data.unread===3
      &&!r7.data.notifications.some(n=>n.id===stray7.id),r7.data);
    r7=await owner7.req('POST','/api/notifications/'+stray7.id+'/read',{});
    check('v1457 owner cannot read another user row',r7.status===404,r7.status);
    r7=await owner7.req('POST','/api/notifications/read',{});
    r7=await owner7.req('GET','/api/notifications');
    const strayAfter7=await store7.get('notifications',stray7.id);
    check('v1457 owner mark-all leaves other user row unread',
      r7.data.unread===0&&Number(strayAfter7.is_read)===0,{unread:r7.data.unread,stray:strayAfter7.is_read});
  }

  // v1.4.58 bottom nav one small circle: no big outer ring/bg on
  // active/hover/tap item, small icon pill kept for every nav item.
  { const css8=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const tail8=css8.slice(css8.lastIndexOf('v1.4.58 bottom nav'));
    // v1.4.59 supersedes the small pill: no circle at all now.
    check('v1458 outer nav circle removed (pill superseded v1459)',
      tail8.includes('.bottomnav a.active:hover,.bottomnav .bnav-btn.active:hover{')
      &&tail8.includes('background:transparent;box-shadow:none}'));
  }

  // v1.4.59 no circles on buttons, shadow animation only.
  { const css9=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const tail9=css9.slice(css9.lastIndexOf('v1.4.59 no circles'));
    check('v1459 buttons rounded-rect, nav active no circle',
      tail9.includes('.search-clear,.toast-close,.rider-actions a{border-radius:12px}')
      &&tail9.includes('.bottomnav a.active .bnav-ico,.bottomnav .bnav-btn.active .bnav-ico{')
      &&tail9.includes('background:transparent;box-shadow:none}')
      &&tail9.includes('filter:drop-shadow(0 3px 6px rgba(20,108,58,.45))')
      &&!tail9.includes('border-radius:50%')&&!tail9.includes('border-radius:999px'));
  }

  // v1.4.60 restaurant map restored to TOP on PC + phone.
  { const appJs10=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css10=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const vf10=appJs10.slice(appJs10.indexOf('async function renderVendor'),appJs10.indexOf('/* v1.4.71 self-hosted tiles: slippy'));
    check('v1460 order Back -> map -> header card -> hours -> menu (PC+phone same DOM)',
      vf10.indexOf('vendor-back-row')<vf10.indexOf('vendor-map-panel')
      &&vf10.indexOf('vendor-map-panel')<vf10.indexOf('sheet-card')
      &&vf10.indexOf('sheet-card')<vf10.indexOf('<h3>Opening hours</h3>')
      &&vf10.indexOf('<h3>Opening hours</h3>')<vf10.indexOf('<h3>Menu</h3>')
      &&(vf10.match(/vendor-map-panel/g)||[]).length===1);
    check('v1460 map top spacing, no CSS order pushing map down',
      css10.includes('v1.4.60 restaurant map restored to TOP')
      &&css10.includes('.vendor-map-panel{margin-top:6px}')
      &&css10.includes('.sheet-card{margin-top:14px}')
      &&!css10.includes('.vendor-map-panel{order'));
  }

  // v1.4.62 PC hero full picture like phone.
  { const css11=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const html11=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
    const tail11=css11.slice(css11.lastIndexOf('v1.4.61 PC hero'));
    check('v1461 PC hero full-cover centred, taller, readable text',
      tail11.includes('@media(min-width:721px)')
      &&tail11.includes('min-height:clamp(560px,calc(100vh - 180px),800px)')
      &&tail11.includes('object-fit:cover;object-position:center center')
      &&tail11.includes('.hero-text{background:rgba(3,28,15,.30)')
      &&html11.includes('/hero-wide.jpg'));
  }

  // v1.4.62 hero food visible above text, phone+PC same composition.
  { const css12=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const tail12=css12.slice(css12.lastIndexOf('v1.4.62 hero composition'));
    check('v1462 bowls above panel phone, same PC composition',
      tail12.includes('.hero-art img{object-fit:cover;object-position:center 32%}')
      &&tail12.includes('min-height:clamp(520px,72vh,640px)')
      &&tail12.includes('object-position:center 28%')
      &&tail12.includes('object-position:center 36%')
      &&tail12.includes('align-items:flex-end'));
  }

  // v1.4.63 natural professional hero.
  { const css13=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const tail13=css13.slice(css13.lastIndexOf('v1.4.63 hero'));
    check('v1463 hero no glass box, calm type/spacing',
      tail13.includes('.hero-text{background:transparent;border:0;backdrop-filter:none')
      &&tail13.includes('font-weight:650')
      &&tail13.includes('line-height:1.55'));
  }

  // v1.4.64 hero self-hosted, no 2400w remote dependency.
  { const html14=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
    const css14=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const gen14=fs.readFileSync(path.join(DIR,'scripts/gen-png-assets.mjs'),'utf8');
    const sw14=fs.readFileSync(path.join(DIR,'public/sw.js'),'utf8');
    check('v1464 hero local wide+phone, fallback w1200 only, runtime-cached',
      html14.includes('src="/hero-wide.jpg"')&&html14.includes('srcset="/hero-phone.jpg"')
      &&!html14.includes('w=2400')&&html14.includes('w=1200')
      &&gen14.includes("'hero-wide.jpg'")&&gen14.includes("'hero-phone.jpg'")
      &&!sw14.includes("'/hero-wide.jpg'")
      &&css14.includes('.hero-art picture img{position:absolute;inset:0'));
  }

  // v1.4.65 map: www.google.com embed + preflight + branded fallback.
  { const appJs15=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css15=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    check('v1465 map route/open (superseded v1471 self-hosted, never Google)',
      !appJs15.includes('https://maps.google.com')
      &&!appJs15.includes('https://www.google.com/maps')
      &&appJs15.includes('/api/map-tile'));
    check('v1465 map fallback retry/open, no white error (tiles v1471)',
      appJs15.includes('window.renderVendorTiles')&&appJs15.includes('window.retryVendorMap')
      &&appJs15.includes('map-failed')
      &&appJs15.includes('class="map-fallback"')&&appJs15.includes('Retry map')
      &&appJs15.includes('Map could not load here')
      &&css15.includes('.map-fallback{position:absolute;inset:0')
      &&css15.includes('.map-wrap.map-failed iframe{opacity:0}'));
    check('v1465 Open in OpenStreetMap always present under map',
      appJs15.includes('<div class="vendor-map-actions"><a class="btn" href="${esc(mapOpenUrl)}"'));
  }

  // v1.4.66 softer click shadow: PC + phone, subtle shadow only.
  { const css16=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const tail16=css16.slice(css16.indexOf('v1.4.66 softer click shadow'),css16.indexOf('v1.4.67 audit polish'));
    check('v1466 hover/press shadows decreased, light+dark',
      tail16.includes('--btn-shadow-hover:0 5px 14px rgba(11,61,34,.13)')
      &&tail16.includes('--btn-shadow-press:0 1px 5px rgba(11,61,34,.15)')
      &&tail16.includes('--btn-shadow-hover:0 5px 14px rgba(0,0,0,.34)')
      &&tail16.includes('--btn-shadow-press:0 1px 5px rgba(0,0,0,.38)'));
    check('v1466 one subtle shadow transition 140ms, no scale/lift/ripple',
      tail16.includes('transition:box-shadow .14s ease')
      &&!tail16.includes('scale(')&&!tail16.includes('translate')
      &&!tail16.includes('@keyframes')&&tail16.includes('transition:none'));
    check('v1466 resting/card shadows lowered to match, no click jump',
      tail16.includes('.btn,.claim-btn{box-shadow:0 3px 10px rgba(31,138,76,.12)}')
      &&tail16.includes('.cta-orange{box-shadow:0 4px 12px rgba(0,0,0,.16)}')
      &&tail16.includes('.vendor:hover{box-shadow:0 8px 20px rgba(11,61,34,.09)}')
      &&tail16.includes('.dash-main .card:hover{box-shadow:0 6px 16px rgba(25,45,20,.10)}'));
  }

  // v1.4.67 audit polish: hero/map/buttons/nav/notifications.
  { const appJs17=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css17=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const html17=fs.readFileSync(path.join(DIR,'public/index.html'),'utf8');
    const tail17=css17.slice(css17.indexOf('v1.4.67 audit polish'));
    check('v1467 hero phone crop matches 720px phone layout',
      html17.includes('<source media="(max-width:720px)" srcset="/hero-phone.jpg">')
      &&tail17.includes('@media(max-width:720px){.hero-art picture img{object-position:center 28%}}'));
    check('v1467 map one Back only, overlay/pin only when loaded',
      !appJs17.includes('class="map-back"')
      &&appJs17.includes('vendor-back')
      &&tail17.includes('.map-wrap:not(.map-loaded) .map-overlay')
      &&tail17.includes('.map-wrap:not(.map-loaded) .map-center-pin{display:none}'));
    check('v1467 map race/retry cache-bust guards (tiles v1471)',
      appJs17.includes('wrap.__mapGen')&&appJs17.includes('renderVendorTiles(wrap,window.__vendorMapView,window.__vendorMapPins,Date.now())'));
    check('v1467 notif close no circle, phone sheet above bottom nav',
      tail17.includes('.notif-close{border-radius:12px}')
      &&tail17.includes('.notif-panel{bottom:calc(88px'));
  }

  // v1.4.69 PC + phone parity: no 721-900 nav dead zone, one phone system.
  { const appJs18=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css18=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const tail18=css18.slice(css18.indexOf('v1.4.68 PC + phone parity'));
    check('v1468 PC nav + header actions live 721-900, no dead zone',
      tail18.includes('@media(min-width:721px) and (max-width:900px)')
      &&tail18.includes('.desktop-nav{display:flex')
      &&tail18.includes('.header-action{display:inline-flex;position:relative;width:40px'));
    check('v1468 cart count badge visible icon-only, hero duplicates off PC',
      tail18.includes('.header-action .cart-count{position:absolute')
      &&tail18.includes('.header-action .cart-count:empty{display:none}')
      &&tail18.includes('.hero-key-actions{display:none}'));
    check('v1468 phone sheets + filter grid unified to 720px',
      tail18.includes('@media(max-width:720px)')
      &&tail18.includes('.account-menu{position:fixed')
      &&tail18.includes('.manage-list{position:fixed')
      &&tail18.includes('.notif-panel{position:fixed')
      &&tail18.includes('.city-menu{position:fixed')
      &&tail18.includes('.filter-bar{display:grid;grid-template-columns:1fr 1fr'));
    check('v1468 manage menu desktop placement matches 720 breakpoint',
      appJs18.includes('window.innerWidth>720')&&!appJs18.includes('window.innerWidth>640'));
  }

  // v1.4.69 real working map: OpenStreetMap keyless embed, no Google.
  { const appJs19=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css19=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const vf19=appJs19.slice(appJs19.indexOf('async function renderVendor'),appJs19.indexOf('window.loadVendorMap'));
    check('v1469 OSM open + directions, no Google map URLs (embed superseded v1471)',
      appJs19.includes('https://www.openstreetmap.org/?mlat=')
      &&appJs19.includes('https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=')
      &&!appJs19.includes('google.com/maps')&&!appJs19.includes('maps.google.com'));
    check('v1469 map centre: exact pin, else city centre, sample area only',
      appJs19.includes('async function vendorMapCentre(v)')
      &&appJs19.includes('OSM_CITY_CENTRES')&&appJs19.includes('peshawar:[34.0151,71.5249]')
      &&appJs19.includes('karachi:[24.8608,67.0011]')
      &&appJs19.includes('window.__vendorMapCentre=mapCentre'));
    check('v1469 map still TOP, route bounds both points + turn-by-turn link',
      vf19.indexOf('vendor-back-row')<vf19.indexOf('vendor-map-panel')
      &&vf19.indexOf('vendor-map-panel')<vf19.indexOf('sheet-card')
      &&appJs19.includes('fitMapView(fix,dest,wrap)')
      &&appJs19.includes('Open turn-by-turn route')
      &&appJs19.includes('Open in OpenStreetMap')&&appJs19.includes('Route from my location')
      &&css19.includes('v1.4.71 self-hosted map tiles'));
  }

  // v1.4.70 QA static: offers contrast, stale theme/filters/banner,
  // vendor scroll top, admin accounts/messages, truncation/sort/empty.
  { const appJs20=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css20=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const upd20=fs.readFileSync(path.join(DIR,'public/update.js'),'utf8');
    const core20=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
    const tail20=css20.slice(css20.indexOf('v1.4.70 QA fixes'));
    check('v1470 offers contrast photo static + solid CTA',
      tail20.includes('.deal-card img{position:static')&&tail20.includes('.deal-card .claim-btn{background:#0b5a2a'));
    check('v1470 stale theme sync once + filters clear + banner hide',
      appJs20.includes('prefsSyncedFor')&&appJs20.includes('clearSearchAndFilters')
      &&appJs20.includes('offOnline=true; renderOfflineBanner()')
      &&upd20.includes('hideBanner(); dismissedVersion = null;'));
    check('v1470 vendor scroll top + sort label + empty search feedback',
      appJs20.includes("window.scrollTo({top:0,behavior:'instant'})")
      &&appJs20.includes("rating:'Top rated'")
      &&appJs20.includes('Type a restaurant or dish first'));
    check('v1470 admin accounts empty/search + messages actions',
      appJs20.includes('acctEmpty')&&appJs20.includes('adminDeleteContact')
      &&appJs20.includes('Reply by email')&&core20.includes('contact_deleted'));
    check('v1470 truncation city full + sort select width',
      tail20.includes('#deliverCityText{max-width:none')&&tail20.includes('.filter-bar .filter-select{min-width:168px'));
  }

  // v1.4.71 self-hosted map tiles: PC network cannot reach
  // Google/OpenStreetMap, phone can -> tiles via Zaiqa own domain.
  { const appJs21=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css21=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const core21=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
    check('v1471 tiles same-origin, no external embed/consent tap',
      appJs21.includes("'/api/map-tile?z='+z+'&x='+wx+'&y='+ty")
      &&!appJs21.includes('export/embed.html')&&!appJs21.includes('map-consent')
      &&appJs21.includes('initVendorMap()')&&appJs21.includes('© OpenStreetMap contributors'));
    check('v1471 map top PC+phone heights + zoom + pins',
      css21.includes('.vendor-map-panel .map-wrap{height:300px')
      &&css21.includes('@media(max-width:720px){.vendor-map-panel .map-wrap{height:230px}}')
      &&appJs21.includes('zoomVendorMap')&&appJs21.includes('renderVendorTiles'));
    check('v1471 tile proxy strict coords + cache, server-side OSM only',
      core21.includes("path==='/api/map-tile'")&&core21.includes('tile.openstreetmap.org/${z}/${x}/${y}.png')
      &&core21.includes('Invalid map tile')&&core21.includes('max-age=86400'));
    const hTile=createHandler({store:seedStore(),env:{NODE_ENV:'production'},now:()=>NOW});
    const realFetch=globalThis.fetch; let tileUrl='';
    globalThis.fetch=async(u)=>{ tileUrl=String(u);
      return new Response(Buffer.from([0x89,0x50,0x4e,0x47]),{status:200}); };
    try{
      const ok=await hTile(new Request('https://zaiqa.test/api/map-tile?z=12&x=2855&y=1715'));
      check('v1471 tile route serves PNG via own domain',
        ok.status===200&&ok.headers.get('content-type')==='image/png'
        &&tileUrl==='https://tile.openstreetmap.org/12/2855/1715.png');
      const bad=await hTile(new Request('https://zaiqa.test/api/map-tile?z=12&x=99999&y=1'));
      const bad2=await hTile(new Request('https://zaiqa.test/api/map-tile?z=99&x=1&y=1'));
      check('v1471 tile route rejects out-of-range coords',bad.status===400&&bad2.status===400);
    } finally { globalThis.fetch=realFetch; }
  }

  // v1.4.74 full-audit fixes
  { const vj=fs.readFileSync(path.join(DIR,'vercel.json'),'utf8');
    const app22=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const sw22=fs.readFileSync(path.join(DIR,'public/sw.js'),'utf8');
    const core22=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
    check('v1472 notification read-one rewrite + security headers',vj.includes('/api/notifications/:id/read')&&vj.includes('Strict-Transport-Security')&&vj.includes('Permissions-Policy'));
    check('v1472 offline guards re-enable + manage flip + robots private',app22.includes('data-offline-disabled')&&app22.includes('r.top-mh-6')&&app22.includes("'noindex, nofollow'"));
    check('v1472 private upload kind + cert date + pagination cursor',core22.includes('private certificates and payment proofs cannot become public')&&core22.includes('_edt.getUTCDate()')&&core22.includes('beforeId:before'));
    check('v1472 SW legal offline',sw22.includes('delete-account')&&sw22.includes('caches.match(url.pathname)'));
  }

  // v1.4.74 professional + unique P0
  { const app23=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css23=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const core23=fs.readFileSync(path.join(DIR,'lib/core.mjs'),'utf8');
    const ai23=fs.readFileSync(path.join(DIR,'lib/ai.mjs'),'utf8');
    check('v1473 unique zero commission trust budget whatsapp ticket',
      app23.includes('Trust Passport')&&app23.includes('Budget Dastarkhwan Finder')
      &&app23.includes('Rs 0 order commission')&&core23.includes('WhatsApp ticket')
      &&core23.includes('issuing_authority:c.issuing_authority'));
    check('v1475 search honesty toast nav scroll no-footer',
      ai23.includes("'nonexistent'")&&app23.includes('dismissToast,4500')
      &&!app23.includes('slimFooter')&&app23.includes('lastRouteHash')
      &&css23.includes('.grid-two'));
    check('v1473 plans one badge admin setup hidden',
      app23.includes("'Most popular'")&&!app23.includes('First-time admin setup'));
  }

  // v1.4.77 live broken list
  { const app24=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css24=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    check('v1477 budget finder sample preview not dead zero',app24.includes('Sample preview — ordering off')&&app24.includes('Closest listed starting price'));
    check('v1477 smart chips from catalogue',app24.includes('chipQueries')&&app24.includes('desi open now'));
    check('v1477 gps distance not restored without fix',app24.includes('distance needs live GPS fix, never restored'));
    check('v1477 sample ratings consistent + guest orders',app24.includes('!v.is_sample&&v.ratings.count')&&app24.includes('Browsing as a guest'));
    check('v1477 location full text',css24.includes('v1.4.77 location never truncates'));
  }

  { const app25=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    check('v1478 budget finder full catalogue first',app25.includes('Always try the full catalogue first')&&!app25.includes('if(!pool.some(v=>!v.is_sample))')); }


  // Audit fixes: review-photo visibility, order-secret stripping,
  // DB TLS, pending-manager password, dev-code/cookie/newsletter/
  // cert-date/hours/23505 guards.
  {
    const storeA=seedStore(); const blobsA=new Map(); const sentA=[];
    const hA=createHandler({store:storeA,now:()=>NOW,
      env:{ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:OWNER_PW,LOCAL_DEV_CODES:'1',NODE_ENV:'development'},
      sendEmail:async(m)=>{sentA.push(m);},
      blobStore:async()=>({set:async(k,v)=>blobsA.set(k,v),get:async(k)=>blobsA.get(k)||null,delete:async(k)=>blobsA.delete(k)})});
    const anonA=client(hA), ownerA=client(hA);
    let r=await ownerA.req('POST','/api/auth/login',{email:'owner@example.com',password:OWNER_PW});
    r=await ownerA.req('POST','/api/auth/login-verify',{email:'owner@example.com',code:r.data.dev_code});
    check('audit Secure cookie on https even outside production',
      r.status===200&&/; Secure/.test(r.res.headers.get('set-cookie')||''),r.res.headers.get('set-cookie'));
    // order secrets stripped: manager list, admin list, export
    await storeA.insert('order_intents',{vendor_id:2,customer_id:null,customer_name:'Strip Me',
      customer_phone:'03211234567',delivery_address:'House 1 Lahore',payment_method:'Cash on Delivery',
      items_json:'[]',grand_total_pkr:1200,status:'sent_to_whatsapp',
      tracking_token_hash:'HASHSECRETVALUE',client_request_id:'req-secret-123456'});
    for(const pth of ['/api/manager/order-intents?vendor_id=2','/api/admin/order-intents','/api/admin/export']){
      r=await ownerA.req('GET',pth);
      check('audit order secrets stripped '+pth,r.status===200
        &&!JSON.stringify(r.data).includes('HASHSECRETVALUE')
        &&!JSON.stringify(r.data).includes('req-secret-123456')
        &&!JSON.stringify(r.data).includes('tracking_token_hash'),r.status);
    }
    check('audit export note says blobs not included',/blobs \(bytes\) are NOT included/.test(r.data.note||''),r.data.note);
    // review photo: pending 403 anon, approved 200 anon
    const custA=client(hA);
    r=await custA.req('POST','/api/auth/register-customer',{name:'Photo Cust',email:'photocust@example.com',password:'password123'});
    r=await custA.req('POST','/api/auth/verify',{email:'photocust@example.com',code:r.data.dev_code});
    const custAId=r.data.user.id;
    const pngA=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]).toString('base64');
    r=await custA.req('POST','/api/uploads',{kind:'review',content_base64:pngA});
    const photoKeyA=r.data.key;
    check('audit review photo upload pending',r.status===201&&r.data.visibility==='pending',r.data);
    r=await anonA.req('GET','/api/uploads?key='+encodeURIComponent(photoKeyA));
    check('audit review photo anon 403 before approve',r.status===403,r.status);
    const ordA=await storeA.insert('order_intents',{vendor_id:2,customer_id:custAId,customer_name:'Photo Cust',
      customer_phone:'03211234567',delivery_address:'House 1 Lahore',payment_method:'Cash on Delivery',
      items_json:'[]',grand_total_pkr:1200,status:'delivered'});
    r=await custA.req('POST','/api/reviews',{vendor_id:2,order_id:ordA.id,food:5,hygiene:5,value_rating:5,overall:5,comment:'Tasty food, hot and fresh',photo_key:photoKeyA});
    const revA=r.data.id;
    check('audit review with photo pending',r.status===201&&r.data.photo_status==='pending',r.data);
    r=await ownerA.req('POST','/api/admin/reviews/'+revA+'/photo-approve',{});
    check('audit admin approves review photo',r.status===200,r.data);
    r=await anonA.req('GET','/api/uploads?key='+encodeURIComponent(photoKeyA));
    check('audit review photo anon fetch 200 after approve',r.status===200,r.status);
    // pending manager may change password
    const pendA=client(hA);
    r=await pendA.req('POST','/api/auth/register-manager',{name:'Pend Mgr',email:'pendmgr@example.com',password:'pendingpass123',...CERT});
    r=await pendA.req('POST','/api/auth/verify',{email:'pendmgr@example.com',code:r.data.dev_code});
    check('audit pending manager setup',r.status===200&&r.data.user.certificate_approved===false,r.data);
    r=await pendA.req('POST','/api/auth/change-password',{current_password:'pendingpass123',new_password:'pendingpass456'});
    check('audit pending manager change-password allowed',r.status===200&&!!r.data.csrf_token,r.data);
    // hours: closed:'false' is open; open 24:00 rejected
    const hrsA=Array.from({length:7},(_,d)=>({day_of_week:d,closed:'false',open_time:'11:00',close_time:'24:00'}));
    r=await ownerA.req('PUT','/api/manager/vendors/2/hours',{hours:hrsA});
    check('audit hours closed string false not closed',r.status===200
      &&storeA._data.vendor_hours.filter(x=>x.vendor_id===2).every(x=>x.closed===0&&x.open_time==='11:00'),r.data);
    r=await ownerA.req('PUT','/api/manager/vendors/2/hours',{hours:hrsA.map((h,i)=>i===0?{...h,open_time:'24:00'}:h)});
    check('audit hours open 24:00 rejected',r.status===400,r.data);
    // DB TLS verification defaults + opt-out only DB_SSL_INSECURE=1
    check('audit db TLS rejectUnauthorized default true',
      poolConfig({DATABASE_URL:'postgres'+'://u:p@h/db?sslmode=require'}).ssl.rejectUnauthorized===true);
    check('audit db TLS sslmode=no-verify cannot bypass',
      poolConfig({DATABASE_URL:'postgres'+'://u:p@h/db?sslmode=no-verify'}).ssl.rejectUnauthorized===true);
    check('audit db TLS opt-out only DB_SSL_INSECURE=1',
      poolConfig({DATABASE_URL:'postgres'+'://u:p@h/db?sslmode=require',DB_SSL_INSECURE:'1'}).ssl.rejectUnauthorized===false
      &&poolConfig({DATABASE_URL:'postgres'+'://u:p@h/db',DB_SSL_INSECURE:'true'}).ssl.rejectUnauthorized===true);
    // dev codes off on Vercel even if LOCAL_DEV_CODES=1, non-production
    for(const extra of [{VERCEL:'1'},{VERCEL_ENV:'preview'}]){
      const hV=createHandler({store:seedStore(),now:()=>NOW,
        env:{LOCAL_DEV_CODES:'1',NODE_ENV:'development',...extra}});
      const rv=await client(hV).req('POST','/api/auth/register-customer',{name:'V',email:'v@example.com',password:'password123'});
      check('audit dev codes off with '+Object.keys(extra)[0],rv.status===503&&!rv.data.dev_code,rv.data);
    }
    // newsletter link uses APP_URL when set
    const sentN=[];
    const hN=createHandler({store:seedStore(),now:()=>NOW,
      env:{NODE_ENV:'production',APP_URL:'https://app.example/'},
      sendEmail:async(m)=>{sentN.push(m);}});
    r=await client(hN).req('POST','/api/newsletter',{email:'news@example.com'});
    check('audit newsletter link uses APP_URL',r.status===201&&sentN.length===1
      &&sentN[0].text.includes('https://app.example/#/newsletter-confirm?'),sentN);
    // Brevo fetch carries an abort timeout signal
    const realFetchA=globalThis.fetch; let brevoOpts=null;
    globalThis.fetch=async(u,o)=>{ brevoOpts=o; return {ok:true,status:200}; };
    try{
      const hB=createHandler({store:seedStore(),now:()=>NOW,
        env:{NODE_ENV:'production',BREVO_API_KEY:'k',BREVO_SENDER_EMAIL:'s@example.com'}});
      r=await client(hB).req('POST','/api/auth/register-customer',{name:'B',email:'b@example.com',password:'password123'});
      check('audit brevo fetch has AbortSignal timeout',r.status===201&&brevoOpts&&brevoOpts.signal instanceof AbortSignal,r.data);
    } finally { globalThis.fetch=realFetchA; }
    // cert expiry by PKT date: 2026-12-11 20:00 UTC = 2026-12-12 PKT
    const storeC=seedStore();
    await storeC.insert('certificates',{manager_id:10,vendor_id:2,cert_type:'Food Licence',
      certificate_number:'PFA-1',issuing_authority:'Punjab Food Authority',expires_at:'2026-12-11',
      file_path:'certificate/x',status:'approved'});
    const hC=createHandler({store:storeC,now:()=>Date.UTC(2026,11,11,20,0),
      env:{LOCAL_DEV_CODES:'1',NODE_ENV:'development'}});
    r=await client(hC).req('GET','/api/vendors/2');
    check('audit cert expired by PKT date not shown public',r.status===200
      &&!(r.data.vendor.certificates||[]).length,r.data.vendor&&r.data.vendor.certificates);
    await storeC.update('certificates',storeC._data.certificates[0].id,{expires_at:'2026-12-12'});
    r=await client(hC).req('GET','/api/vendors/2');
    check('audit cert valid through PKT expiry date',r.status===200
      &&(r.data.vendor.certificates||[]).length===1,r.data.vendor&&r.data.vendor.certificates);
    // central unique-violation -> 409, generic
    const hU=createHandler({store:{list:async()=>{const e=new Error('duplicate key value violates unique constraint "x"');e.code='23505';throw e;},
      find:async()=>null},env:{NODE_ENV:'production'},now:()=>NOW});
    r=await client(hU).req('GET','/api/vendors');
    check('audit 23505 central 409 generic',r.status===409&&!/constraint/.test(r.data.error||''),r.data);
  }

  // v1.4.96 PC live bugs
  {
    const appJs=fs.readFileSync(path.join(DIR,'public/app.js'),'utf8');
    const css=fs.readFileSync(path.join(DIR,'public/styles.css'),'utf8');
    const terms=fs.readFileSync(path.join(DIR,'public/terms.html'),'utf8');
    const del=fs.readFileSync(path.join(DIR,'public/delete-account.html'),'utf8');
    check('v1496 gibberish substrings do not trigger open-now',
      parseIntent('snow opening xyzabc',{categories:[],cities:[]}).open_now===false
      &&parseIntent('desi open now',{categories:['Desi'],cities:[]}).open_now===true);
    const h96=createHandler({store:seedStore(),now:()=>Date.UTC(2026,11,11,7,0),env:{NODE_ENV:'development'}}); // 12:00 PKT, karahi closed
    let r96=await client(h96).req('POST','/api/ai/search',{query:'karahi open now',city:''});
    check('v1496 open-now fallback never shows closed',r96.status===200&&r96.data.count===0&&/open right now/.test(r96.data.note||''),r96.data);
    r96=await client(h96).req('POST','/api/ai/search',{query:'xyzabc qwerty',city:''});
    check('v1496 gibberish honest zero',r96.status===200&&r96.data.count===0,r96.data);
    check('v1496 budget invalid+stale',appJs.includes('budgetStale()')&&appJs.includes('Enter a budget between PKR 100')&&appJs.includes('Enter people between 1 and 50')&&!appJs.includes('Math.max(100,Number(document.getElementById(\'budgetAmt\')'));
    check('v1496 location aria central',appJs.includes('function paintLocation()')&&appJs.includes("'Choose location, currently '+name"));
    check('v1496 toast PC no overlap',css.includes('.zq-toast{left:auto;right:24px;bottom:104px!important'));
    check('v1496 back scroll restore',appJs.includes('pendingRestoreY')&&appJs.includes("addEventListener('popstate'")&&appJs.includes('scrollByHash'));
    check('v1496 vendor More measured clamp + gaps',appJs.includes('list.offsetWidth')&&css.includes('.sheet-card>p{margin:10px 0}'));
    check('v1496 plans per-day honest',appJs.includes('fmtPerDay')&&appJs.includes('per day above the lowest')&&!appJs.includes('Same per-day price'));
    check('v1496 register no invalid before touch',appJs.includes('never invalid-looking before touch')&&appJs.includes("regChoice(wantManager?'manager':'customer')"));
    check('v1496 header labels PC',css.includes('@media(min-width:721px) and (max-width:900px)')&&css.includes('.header-action-label{font-size:12.5px}'));
    check('v1496 refunds footer + delete theme',appJs.includes('/terms.html#refunds')&&terms.includes('id="refunds"')&&del.includes('zaiqa-theme')&&del.includes('data-theme="dark"'));
    check('v1496 loading delayed no flash',appJs.includes('showLoadingDelayed')&&appJs.includes('},180)'));
    check('v1496 hero old kept',css.includes('.hero{width:100%;min-height:clamp(420px,58vh,600px)}')&&!css.includes('.hero-text{background:rgba(3,28,15,.62)'));
  }

console.log(`\n${passed} passed, ${failures.length} failed`);
for(const f of failures)console.log('FAIL: '+f);
process.exit(failures.length?1:0);

