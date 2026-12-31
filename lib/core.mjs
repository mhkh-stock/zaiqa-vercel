// Zaiqa — Netlify Functions core (conversion of the original Node/SQLite
// app, phase-2 fixes included). Pure handler factory: store/env/blobStore/
// sendEmail/now are injected, so tests run production logic in-memory and
// the real Postgres store on pg-mem. Deployed wiring: lib/db.mjs.
//
// Honesty/security rules baked in:
//  - No seeded accounts/passwords. Owner email from ADMIN_EMAIL; password
//    hash in DB set once via ADMIN_SETUP_TOKEN setup page (then disabled),
//    with ADMIN_PASSWORD (>=12) env only as fallback before setup.
//  - OTP by Brevo HTTPS only (BREVO_API_KEY + BREVO_SENDER_EMAIL). Codes are
//    returned in responses ONLY under LOCAL_DEV_CODES=1 outside production;
//    otherwise missing/failed delivery = honest 503, no account/session.
//  - SAMPLE vendors are labelled, halal-unverified, ordering disabled.
//  - Subscription payments are manual (proof/reference) — no gateway is
//    claimed. Approval is idempotent (pending-only conditional update).
//  - Uploads go to Netlify Blobs (private); proofs/certificates are served
//    only to owner/uploader through the auth-checked function.
import crypto from 'node:crypto';
import { AI_MODEL, parseIntent, buildProfile, popularity, scoreVendor, estimateEta, cartAddOns, managerInsights, menuDescription, riskSignals, aiOrderItems } from './ai.mjs';

export const APP = 'zaiqa';
export const VERSION = '1.4.96';
export const BUILD_DATE = '2026-12-31';
export const RELEASE_NOTES = 'PC hero back to old full-picture design; Sample badge fixed.';
export const FOOD_CERTIFICATE_TYPES = ['Food Licence','Food Authority Certificate','Food Safety Certificate','Halal Certificate'];
export const ORDERING = true;           // Zaiqa: WhatsApp order intents. FoodScope: directory only.
export const MANAGER_SELF_REGISTER = true; // v1.4.9: restaurant owners self-register like customers; public only after admin approval + active plan
export const OTP_ALL_ROLES = true;
export const CATEGORIES = ['Desi','BBQ','Karahi','Fast Food','Sweets','Chinese','Bakery','Beverages'];
export const PAYMENT_METHODS = ['Bank Transfer','Easypaisa','JazzCash','Sadapay','Nayapay','Manual Reference'];
export const VENDOR_PAYMENT_METHODS = ['Cash on Delivery','JazzCash','Easypaisa','Bank Transfer'];
const MAX_BODY = 8_000_000;
const PLAN_RANK = { Featured:0, Premium:1, Basic:2 };
export const ORDER_STATUS_LABELS={sent_to_whatsapp:'Recorded — waiting for the restaurant to confirm on WhatsApp',confirmed:'Confirmed by the restaurant',preparing:'Preparing',on_the_way:'On the way',delivered:'Delivered',cancelled:'Cancelled'};
export const REVIEW_FLAG_THRESHOLD=3;
export const ORDER_TRANSITIONS={sent_to_whatsapp:['confirmed','cancelled'],confirmed:['preparing','cancelled'],preparing:['on_the_way','delivered','cancelled'],on_the_way:['delivered','cancelled'],delivered:[],cancelled:[]};
const SENSITIVE = ['name','delivery_phone','google_maps_url','primary_image_url','banner_url'];
const EDITABLE = ['category','city','area','address','description','open','delivery_enabled',
  'delivery_fee_pkr','min_order_pkr','delivery_time','halal_declared','payment_methods','latitude','longitude'];
// Optional GPS pin (city centre or restaurant). Both coordinates or
// neither; blank clears. Returns {latitude,longitude}, null when the
// pair is absent, or false when invalid.
export function coordPair(body, existing={}){
  if(!body || (body.latitude===undefined && body.longitude===undefined)) return null;
  const rawLat=body.latitude===undefined?existing.latitude:body.latitude;
  const rawLng=body.longitude===undefined?existing.longitude:body.longitude;
  const blank=v=>v===null||v===undefined||String(v).trim()==='';
  if(blank(rawLat)&&blank(rawLng)) return {latitude:null,longitude:null};
  if(blank(rawLat)||blank(rawLng)) return false;
  const latitude=Number(rawLat), longitude=Number(rawLng);
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)
    ||latitude<-90||latitude>90||longitude<-180||longitude>180) return false;
  return {latitude:Math.round(latitude*1e6)/1e6,longitude:Math.round(longitude*1e6)/1e6};
}
const coordOut=(v)=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?null:Number(v);

const sha256 = (s)=>crypto.createHash('sha256').update(String(s)).digest('hex');
const randToken = (n=32)=>crypto.randomBytes(n).toString('hex');
const randCode = ()=>String(crypto.randomInt(100000,1000000));
function safeEqual(a,b){ const x=Buffer.from(String(a)),y=Buffer.from(String(b));
  return x.length===y.length && crypto.timingSafeEqual(x,y); }
function hashPassword(pw,salt){ return crypto.pbkdf2Sync(String(pw),salt,210000,32,'sha256').toString('hex'); }
export const isEmail=(s)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s||'').trim());
export function normalizePhonePK(s){ let d=String(s||'').replace(/[^\d+]/g,'');
  if(d.startsWith('+92')) d='0'+d.slice(3); else if(d.startsWith('0092')) d='0'+d.slice(4);
  else if(d.startsWith('92')&&d.length===12) d='0'+d.slice(2); return d; }
export const isPhonePK=(s)=>/^03\d{9}$/.test(normalizePhonePK(s));
// Contact phone: Pakistani mobile (stored 03xxxxxxxxx) or international
// E.164-style +<country><number>. Returns '' for blank, null if invalid.
export function normalizeContactPhone(s){ const raw=String(s??'').trim(); if(!raw) return '';
  if(isPhonePK(raw)) return normalizePhonePK(raw);
  const d=raw.replace(/[\s()-]/g,''); return /^\+[1-9]\d{7,14}$/.test(d)?d:null; }
export function safeHttpUrl(s){ if(!s) return ''; try{ const u=new URL(String(s));
  return (u.protocol==='https:'||u.protocol==='http:')?u.toString():null; }catch{ return null; } }
// Uploaded photos are served from our own auth-checked /api/uploads
// route; external photos must be http(s). Anything else is dropped.
export function publicImgUrl(s){ const x=String(s||'');
  if(x.startsWith('/api/uploads?key=')||x.startsWith('/api/uploads/')) return x;
  return safeHttpUrl(x)||''; }
const slugify=(s)=>String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80)||'vendor';
// Order rows carry a tracking-code hash + idempotency key: internal
// only, never in manager/admin lists or the export.
const stripOrderSecrets=(r)=>{ const {tracking_token_hash,client_request_id,...rest}=r||{}; return rest; };
const esc=(s)=>String(s??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Opening hours in Pakistan time (UTC+5, no DST). Overnight ranges
// (close <= open, e.g. 18:00-02:00) wrap past midnight, including the
// previous day's spill into the early hours.
export function pktParts(nowMs){ const d=new Date(nowMs+5*3600_000);
  return { day:d.getUTCDay(), mins:d.getUTCHours()*60+d.getUTCMinutes() }; }
const isClosedFlag=(v)=>v===true||(typeof v==='string'&&v.trim().toLowerCase()==='true')||!!Number(v); // 'false'/0/false are open
const clockMins=(t)=>{ const m=/^(\d{1,2}):(\d{2})$/.exec(String(t||'')); if(!m) return null; const h=Number(m[1]),mi=Number(m[2]); if(mi>59||h>24||(h===24&&mi!==0)) return null; return h*60+mi; };
export function openNowInfo(hours, nowMs){
  const {day,mins}=pktParts(nowMs);
  const byDay={}; for(const h of hours||[]) byDay[Number(h.day_of_week)]=h;
  // Build concrete open intervals in PKT minutes relative to today
  // (offset -1 covers last night's overnight spill, +8 finds the next
  // opening even when the rest of this week is closed). This gives an
  // honest closes_at / next opens_at instead of blindly reusing
  // today's times, which claimed "opens 09:00" late at night after
  // closing and on days marked closed.
  const intervals=[];
  for(let offset=-1; offset<=8; offset++){
    const h=byDay[((day+offset)%7+7)%7];
    if(!h||isClosedFlag(h.closed)) continue;
    const o=clockMins(h.open_time), c=clockMins(h.close_time);
    if(o===null||c===null) continue;
    const start=offset*1440+o;
    const end=offset*1440+(c>o?c:c+1440); // close <= open wraps past midnight
    if(end>start) intervals.push({start,end});
  }
  const fmt=(m)=>{ const x=((m%1440)+1440)%1440;
    return String(Math.floor(x/60)).padStart(2,'0')+':'+String(x%60).padStart(2,'0'); };
  const current=intervals.find(i=>mins>=i.start&&mins<i.end)||null;
  const next=current?null:intervals.filter(i=>i.start>mins).sort((a,b)=>a.start-b.start)[0]||null;
  const today=byDay[day];
  return { open_now:!!current,
    closes_at:current?fmt(current.end):null,
    opens_at:next?fmt(next.start):null,
    opens_in_days:next?Math.floor(next.start/1440):null,
    hours_set:Array.isArray(hours)&&hours.length>0,
    today: today?{open_time:today.open_time,close_time:today.close_time,closed:isClosedFlag(today.closed)}:null };
}

export function createHandler(opts){
  const store=opts.store, env=opts.env||{};
  const nowFn=opts.now||(()=>Date.now());
  const localDevCodes = env.LOCAL_DEV_CODES==='1' && env.NODE_ENV!=='production' && !env.VERCEL && !env.VERCEL_ENV;
  const brevoConfigured=()=>!!(env.BREVO_API_KEY&&env.BREVO_SENDER_EMAIL);
  async function sendEmail(to,subject,text){
    if(opts.sendEmail) return opts.sendEmail({to,subject,text});
    if(!brevoConfigured()) throw new Error('email not configured');
    const res=await fetch(env.BREVO_API_URL||'https://api.brevo.com/v3/smtp/email',{
      method:'POST', headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify({sender:{email:env.BREVO_SENDER_EMAIL,name:env.BREVO_SENDER_NAME||'Zaiqa'},
        to:[{email:to}],subject,textContent:text}),signal:AbortSignal.timeout(8000)});
    if(!res.ok) throw new Error('brevo send failed '+res.status);
  }
  const emailReady=()=>localDevCodes||brevoConfigured()||!!opts.sendEmail;
  // Deliver a code; returns dev_code only in explicit local mode.
  async function deliverCode(email,code,purpose){
    if(localDevCodes) return {dev_code:code};
    await sendEmail(email,`Your Zaiqa ${purpose} code`,
      `Your Zaiqa ${purpose} code is ${code}. It expires in 10 minutes. If you did not request it, ignore this email.`);
    return {};
  }

  function json(status,obj,extraHeaders={}){
    return new Response(JSON.stringify(obj),{status,headers:{
      'Content-Type':'application/json','X-Content-Type-Options':'nosniff',
      // API responses are never shared-cacheable: auth/manager/admin
      // payloads carry personal data, and even public listings carry
      // live open-now state. Callers may override explicitly.
      'Cache-Control':'no-store','Vary':'Cookie, Authorization',
      'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",...extraHeaders}});
  }
  const err=(status,msg,extra={})=>json(status,{error:msg,...extra});
  function ipHash(req){ const ip=req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim()||req.headers.get('x-real-ip')||req.headers.get('x-nf-client-connection-ip')||
      (req.headers.get('x-forwarded-for')||'').split(',')[0].trim()||'unknown';
    return crypto.createHmac('sha256',env.THROTTLE_SALT||env.ADMIN_PASSWORD||'zaiqa-throttle').update(ip).digest('hex'); }
  async function throttled(req,kind,limit,windowMs){
    const hash=ipHash(req), now=nowFn();
    if(Math.random()<0.02) await store.throttlePrune(now-86400_000).catch(()=>{}); // prune ~2% of calls, not a DELETE per request
    const count=await store.throttleCount(kind,hash,now-windowMs);
    if(count>=limit) return true;
    await store.throttleRecord(kind,hash,now); return false;
  }
  // Notifications (v1.4.47): every notice carries a deep link to the
  // exact item (order / review / saved restaurant / dashboard tab) so
  // tapping it in the bell opens that item, never a generic page.
  // Links are internal hash routes only — never user-supplied URLs.
  const safeNotifLink=(l)=>{ const x=String(l||'');
    return /^#\/[A-Za-z0-9_\-\/?=&%]*$/.test(x)&&x.length<=200?x:null; };
  async function notify(audience,userId,type,title,body='',link=null){
    try{ if(userId){ const u=await store.get('users',userId);
        if(u&&u.notifications_enabled!=null&&!Number(u.notifications_enabled)) return; }
      await store.insert('notifications',{audience,user_id:userId||null,type,title,body,link:safeNotifLink(link),is_read:0}); }catch{}
  }
  // Saved-restaurant offers: customers who saved a place hear about a
  // new dish / price drop / the place coming back — capped, deduped,
  // and only while the listing is public (never SAMPLE/private data).
  async function notifySavers(v,type,title,body,link){
    try{ if(!v||!isPublicVendor(v)||Number(v.is_demo)) return;
      const rows=await store.list('saved_vendors',{vendor_id:v.id},{limit:500});
      const seen=new Set();
      for(const r of rows){ const uid=Number(r.user_id);
        if(!uid||seen.has(uid)) continue; seen.add(uid);
        await notify('customer',uid,type,title,body,link); }
    }catch{}
  }
  async function notifyStaff(v,type,title,body,link){
    try{ const rows=await store.list('staff_assignments',{vendor_id:v.id},{limit:100});
      const seen=new Set();
      for(const r of rows){ const uid=Number(r.staff_id);
        if(!uid||seen.has(uid)) continue; seen.add(uid);
        await notify('staff',uid,type,title,body,link); }
    }catch{}
  }
  async function audit(actor,action,targetType,targetId,details=''){
    try{ await store.insert('audit_log',{actor_id:actor?.id||null,actor_role:actor?.role||null,
      action,target_type:targetType,target_id:targetId||null,details:String(details).slice(0,500)}); }catch{}
  }

  // ---- owner bootstrap: DB hash first, env fallback, one-time setup ----
  const adminEmail=()=>String(env.ADMIN_EMAIL||'').trim().toLowerCase();
  const setupTokenOk=()=>String(env.ADMIN_SETUP_TOKEN||'').length>=32;
  async function adminSetupDone(){
    try{ const r=await store.find('app_settings',{key:'admin_setup_done'}); return !!r; }catch{ return false; }
  }
  async function ensureOwner(){
    const email=adminEmail(), pw=String(env.ADMIN_PASSWORD||'');
    if(!isEmail(email)) return null;
    let owner=await store.find('users',{email});
    if(owner&&owner.role!=='owner') return null;
    if(!owner){
      if(pw.length<12&&!setupTokenOk()) return null;
      const salt=randToken(16);
      // Before setup the env password (if any) is the fallback hash;
      // setup-only deployments get an unusable random hash until setup.
      owner=await store.insert('users',{name:env.ADMIN_NAME||'Owner',email,phone:null,contact_type:'email',
        role:'owner',password_hash:hashPassword(pw.length>=12?pw:randToken(32),salt),salt,verified:1,status:'active'});
      await audit(owner,'owner_bootstrapped','user',owner.id);
    } else if(env.ADMIN_FORCE_PASSWORD_RESET==='1'&&pw.length>=12&&!(await adminSetupDone())){
      const salt=randToken(16);
      owner=await store.update('users',owner.id,{password_hash:hashPassword(pw,salt),salt,status:'active',verified:1});
      await store.removeWhere('sessions',{user_id:owner.id});
    }
    return owner;
  }
  async function deleteUserCascade(u){
    const uid=u.id;
    // Listings are never destroyed with a manager account: they are
    // unassigned to the owner and taken offline (not public, ordering
    // off) until the owner reassigns a manager or closes them. Staff
    // access to those listings is removed too, so customer order data
    // is not left visible to accounts of a departed manager. SAMPLE
    // listings are only unassigned (they must stay labelled/public).
    const myVendors=await store.list('vendors',{manager_id:uid},{all:true}); // cascade: every row, no cap
    let listingsOffline=0;
    for(const v of myVendors){
      if(Number(v.is_demo)){ await store.update('vendors',v.id,{manager_id:null}); continue; }
      listingsOffline++;
      await store.update('vendors',v.id,{manager_id:null,status:'suspended',open:0,
        delivery_enabled:0,
        suspension_reason:'Manager account deleted; listing unassigned and offline pending owner review'});
      await store.removeWhere('staff_assignments',{vendor_id:v.id});
    }
    await store.removeWhere('vendor_update_requests',{manager_id:uid});
    await store.removeWhere('payments',{manager_id:uid});
    await store.removeWhere('certificates',{manager_id:uid});
    const myReviews=await store.list('reviews',{customer_id:uid},{all:true});
    for(const r of myReviews) await store.removeWhere('review_flags',{review_id:r.id});
    await store.removeWhere('reviews',{customer_id:uid});
    for(const f of await store.list('review_flags',{reporter_id:uid},{all:true}))
      await store.update('review_flags',f.id,{reporter_id:null});
    for(const r of await store.list('listing_reports',{reporter_id:uid},{all:true}))
      await store.update('listing_reports',r.id,{reporter_id:null});
    for(const a of await store.list('audit_log',{actor_id:uid},{all:true}))
      await store.update('audit_log',a.id,{actor_id:null});
    for(const o of await store.list('order_intents',{customer_id:uid},{all:true})) await store.update('order_intents',o.id,{customer_id:null});
    await store.removeWhere('saved_vendors',{user_id:uid});
    try{ await store.removeWhere('ai_events',{user_id:uid}); }catch{}
    await store.removeWhere('notifications',{user_id:uid});
    await store.removeWhere('staff_assignments',{staff_id:uid});
    const ups=await store.list('uploads',{owner_id:uid},{all:true});
    if(ups.length){ let blobs; try{ blobs=opts.blobStore?await opts.blobStore():null; }catch{ blobs=null; }
      if(blobs&&blobs.delete) for(const x of ups){ try{ await blobs.delete(x.key); }catch{} }
      await store.removeWhere('uploads',{owner_id:uid}); }
    await store.removeWhere('sessions',{user_id:uid});
    await store.remove('users',uid);
    return {listings_unassigned:myVendors.length,listings_offline:listingsOffline};
  }
  const isTestAccount=(u)=>u.role!=='owner'&&(
    /(^|[._+-])(test|demo|sample)([._+-]|@)/i.test(String(u.email||''))
    ||/@(example\.(com|org|net)|test\..*)$/i.test(String(u.email||''))
    ||/^\s*(test|demo|sample)\b/i.test(String(u.name||'')));
  const VALID_ROLES=['customer','manager','staff','owner'];
  const roleHome=(role)=>role==='owner'?'#/admin':['manager','staff'].includes(role)?'#/manager':'#/account';
  const publicUser=(u)=>u?{id:Number(u.id),name:u.name,email:u.email,phone:u.phone||'',role:u.role,verified:!!Number(u.verified),
    theme_preference:['dark','light','system'].includes(u.theme_preference)?u.theme_preference:'system',
    location_enabled:u.location_enabled==null?true:!!Number(u.location_enabled),
    notifications_enabled:u.notifications_enabled==null?true:!!Number(u.notifications_enabled),
    language_preference:u.language_preference==='ur'?'ur':'en',
    ai_enabled:u.ai_enabled==null?true:!!Number(u.ai_enabled),
    home:roleHome(u.role),dashboard:['owner','manager','staff'].includes(u.role)?roleHome(u.role):null}:null;

  // ---- authentic food certificate gate (v1.4.44) ----
  // Sequence: manager registration data + certificate file -> admin
  // verifies -> only then can that restaurant buy/renew a plan.
  const pktDateStr=()=>new Date(nowFn()+5*3600_000).toISOString().slice(0,10); // PKT calendar date (UTC+5)
  const certExpired=(c)=>!!(c&&c.expires_at&&String(c.expires_at).slice(0,10)<pktDateStr());
  const isFoodCert=(c)=>!!c&&FOOD_CERTIFICATE_TYPES.some(t=>t.toLowerCase()===String(c.cert_type||'').trim().toLowerCase());
  async function foodCertState(managerId,vendorId=null){
    const rows=(await store.list('certificates',{manager_id:managerId},{order:'id DESC',limit:100}))
      .filter(c=>isFoodCert(c)&&(vendorId==null||c.vendor_id==null||Number(c.vendor_id)===Number(vendorId)));
    const approved=rows.find(c=>c.status==='approved'&&c.file_path&&!certExpired(c))||null;
    const latest=rows[0]||null;
    const status=approved?'approved':latest?(certExpired(latest)&&latest.status==='approved'?'expired':latest.status):'missing';
    const submittedAt=latest&&latest.created_at?new Date(latest.created_at):null;
    let due=null;
    if(submittedAt&&!Number.isNaN(submittedAt.getTime())){
      due=new Date(submittedAt); let added=0;
      while(added<2){ due.setUTCDate(due.getUTCDate()+1);
        if(![0,6].includes(due.getUTCDay())) added++; }
    }
    return {status,can_buy_plan:!!approved,certificate:approved||latest,
      approval_time:'at most 2 working days',
      submitted_at:submittedAt&&!Number.isNaN(submittedAt.getTime())?submittedAt.toISOString():null,
      approval_due_date:due?due.toISOString().slice(0,10):null,
      message:approved?'Food certificate verified by admin — plan purchase unlocked.'
        :status==='pending'?'Food certificate submitted — waiting for admin verification. Plan purchase is locked until admin approves it.'
        :status==='rejected'?'Food certificate rejected by admin. Upload a correct authentic certificate — plan purchase stays locked until approval.'
        :status==='expired'?'Food certificate has expired. Upload a renewed authentic certificate — plan purchase stays locked until admin approval.'
        :'Upload your authentic food certificate first. Admin must verify it before you can buy a plan.'};
  }
  function certPayload(body,requireFile=true){
    const cert_type=str(body.certificate_type||body.cert_type,80);
    const canonical=FOOD_CERTIFICATE_TYPES.find(t=>t.toLowerCase()===cert_type.toLowerCase());
    const certificate_number=str(body.certificate_number,80);
    const issuing_authority=str(body.issuing_authority,120);
    const expires_at=str(body.certificate_expires_at||body.expires_at,10);
    if(!canonical) return {error:'Choose a food certificate type: '+FOOD_CERTIFICATE_TYPES.join(', ')+'.'};
    if(certificate_number.length<3) return {error:'Certificate number is required.'};
    if(issuing_authority.length<3) return {error:'Issuing authority is required (e.g. Punjab Food Authority).'};
    const _ed=expires_at.split('-').map(Number); const _edt=new Date(Date.UTC(_ed[0],_ed[1]-1,_ed[2])); if(!/^\d{4}-\d{2}-\d{2}$/.test(expires_at)||_edt.getUTCFullYear()!==_ed[0]||_edt.getUTCMonth()!==_ed[1]-1||_edt.getUTCDate()!==_ed[2]
      ||expires_at<=pktDateStr())
      return {error:'Certificate expiry date must be a valid future date.'};
    let file=null;
    const b64=String(body.certificate_file_base64||'').replace(/\s/g,'');
    if(b64){
      if(b64.length>7_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)||b64.length%4===1)
        return {error:'Certificate file is missing, over 5 MB, or not valid file data.'};
      const bytes=Buffer.from(b64,'base64');
      if(bytes.length>5_000_000) return {error:'Certificate file is over 5 MB.'};
      const magic=(arr)=>arr.every((b,i)=>bytes[i]===b);
      let mime=null;
      if(magic([0x89,0x50,0x4e,0x47])) mime='image/png';
      else if(magic([0xff,0xd8,0xff])) mime='image/jpeg';
      else if(magic([0x25,0x50,0x44,0x46])) mime='application/pdf';
      else if(bytes.length>12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP') mime='image/webp';
      if(!mime) return {error:'Certificate file must be PNG, JPEG, WebP or PDF.'};
      file={bytes,mime};
    } else if(requireFile) return {error:'Upload the authentic food certificate file (PNG, JPEG, WebP or PDF, under 5 MB).'};
    return {cert_type:canonical,certificate_number,issuing_authority,expires_at,file};
  }
  async function saveCertificate(managerId,vendorId,cp,fileKey=null){
    let key=fileKey;
    if(cp.file){
      key=`certificate/${managerId}/${randToken(16)}`;
      let blobs; try{ blobs=opts.blobStore?await opts.blobStore():null; }catch{ blobs=null; }
      if(!blobs) throw Object.assign(new Error('File storage is not available right now — please try again later.'),{status:503});
      await blobs.set(key,cp.file.bytes,{metadata:{mime:cp.file.mime,kind:'certificate'}});
      try{ await store.insert('uploads',{key,owner_id:managerId,kind:'certificate',mime:cp.file.mime,visibility:'private',size_bytes:cp.file.bytes.length}); }
      catch(e){ if(blobs.delete){try{await blobs.delete(key);}catch{}} throw e; }
    }
    return store.insert('certificates',{manager_id:managerId,vendor_id:vendorId||null,
      cert_type:cp.cert_type,certificate_number:cp.certificate_number,
      issuing_authority:cp.issuing_authority,expires_at:cp.expires_at,
      file_path:key||null,status:'pending'});
  }


  async function publicUserWithCert(u){
    const base=publicUser(u); if(!base||u.role!=='manager') return base;
    const st=await foodCertState(u.id,null);
    const approved=st.status==='approved';
    return {...base,certificate_status:st.status,certificate_approved:approved,
      approval_time:st.approval_time,approval_due_date:st.approval_due_date,
      home:approved?'#/manager':'#/manager-pending',
      dashboard:approved?'#/manager':'#/manager-pending'};
  }
  // ---- admin-managed locations (v1.4.26) ----
  // All Pakistan is the built-in "everywhere" choice, never a row.
  const locNameOk=(name)=>name.length>=2&&name.length<=60
    &&/^[A-Za-z][A-Za-z .'-]*$/.test(name)&&!/^all pakistan$/i.test(name);
  const cleanLocName=(v)=>str(v,60).replace(/\s+/g,' ');
  async function ensureLocations(){
    let rows=await store.list('locations',{},{all:true});
    if(rows.length) return rows;
    const seen=new Map();
    for(const v of await store.list('vendors',{},{all:true})){
      const n=cleanLocName(v.city); if(n&&locNameOk(n)) seen.set(n.toLowerCase(),n);
    }
    for(const n of ['Peshawar','Karachi']) if(!seen.has(n.toLowerCase())) seen.set(n.toLowerCase(),n);
    const KNOWN_CENTRES={peshawar:[34.0151,71.5249],karachi:[24.8608,67.0011],
      islamabad:[33.7294,73.0931],lahore:[31.5204,74.3587],rawalpindi:[33.5651,73.0169],
      multan:[30.1575,71.5249],faisalabad:[31.4504,73.1350],gujranwala:[32.1877,74.1945],
      quetta:[30.1798,66.9750],hyderabad:[25.3960,68.3578]};
    let order=10;
    for(const name of [...seen.values()].sort((a,b)=>a.localeCompare(b))){
      const c=KNOWN_CENTRES[name.toLowerCase()];
      try{ await store.insert('locations',{name,sort_order:order,published:1,
        latitude:c?c[0]:null,longitude:c?c[1]:null}); }catch{}
      order+=10;
    }
    return store.list('locations',{},{all:true});
  }
  const sortLocations=(rows)=>rows.slice().sort((a,b)=>
    (Number(a.sort_order||100)-Number(b.sort_order||100))||String(a.name).localeCompare(String(b.name)));
  async function locationCounts(publicOnly=false){
    const counts={};
    // Public picker counts must match what tapping the city shows:
    // suspended/pending/expired/test listings are not public, so
    // counting them promised restaurants that then were not there.
    // Admin keeps the full count (it manages those listings too).
    for(const v of await store.list('vendors',{},{all:true})){
      if(publicOnly&&!isPublicVendor(v)) continue;
      const k=String(v.city||'').toLowerCase(); counts[k]=(counts[k]||0)+1;
    }
    return counts;
  }
  const publicLocation=(l,counts)=>({id:Number(l.id),name:l.name,
    sort_order:Number(l.sort_order||100),published:!!Number(l.published),
    latitude:coordOut(l.latitude),longitude:coordOut(l.longitude),
    vendor_count:counts[String(l.name).toLowerCase()]||0});
  async function publishedLocation(name){
    const n=cleanLocName(name).toLowerCase();
    const rows=await ensureLocations();
    return rows.find(l=>Number(l.published)&&String(l.name).toLowerCase()===n)||null;
  }

  function presentedSessionToken(req){
    const cookie=req.headers.get('cookie')||'';
    const m=/(?:^|;\s*)session=([a-f0-9]{32,})/.exec(cookie);
    const bearer=/^Bearer\s+([a-f0-9]{32,})$/i.exec((req.headers.get('authorization')||'').trim());
    return m?m[1]:(bearer?bearer[1]:null);
  }
  async function revokePresentedSession(req){
    const token=presentedSessionToken(req); if(!token) return;
    try{ await store.removeWhere('sessions',{token_hash:sha256(token)}); }catch{}
  }
  async function sessionUser(req){
    const token=presentedSessionToken(req);
    if(!token) return null;
    const s=await store.find('sessions',{token_hash:sha256(token)});
    if(!s) return null;
    if(!s.expires_at||new Date(s.expires_at).getTime()<=nowFn()){
      await store.remove('sessions',s.id).catch(()=>{}); return null; }
    const user=await store.get('users',s.user_id);
    // Suspended / deleted / unverified / unknown-role sessions die
    // immediately AND are deleted, so reactivating an account can
    // never resurrect an old token.
    if(!user||user.status!=='active'||!Number(user.verified)||!VALID_ROLES.includes(user.role)){
      await store.remove('sessions',s.id).catch(()=>{}); return null; }
    return {user,session:s};
  }
  function csrfOk(req,auth){
    if(!auth) return false;
    const sent=req.headers.get('x-csrf-token')||'';
    return !!sent && safeEqual(sent,auth.session.csrf_token);
  }
  const isHttpsReq=(req)=>{ if(!req) return false;
    const fwd=String(req.headers?.get?.('x-forwarded-proto')||'').split(',')[0].trim().toLowerCase();
    if(fwd) return fwd==='https';
    try{ return new URL(req.url).protocol==='https:'; }catch{ return false; } };
  const secureAttr=(req)=>(env.NODE_ENV==='production'||isHttpsReq(req))?'; Secure':'';
  const clearSessionCookie=(req=null)=>`session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureAttr(req)}`;
  async function issueSession(user,req=null){
    // Rotation on every sign-in: the session this browser presented
    // (same account re-login or a different account switching) is
    // revoked, never left valid behind the new cookie.
    if(req) await revokePresentedSession(req);
    const token=randToken(), csrf=randToken(16);
    await store.insert('sessions',{user_id:user.id,token_hash:sha256(token),csrf_token:csrf,
      expires_at:new Date(nowFn()+7*86400_000).toISOString()});
    const secure=secureAttr(req);
    return {csrf,cookie:`session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7*86400}${secure}`};
  }

  // ---- vendor presentation ----
  function ratingsFrom(reviews){
    const active=reviews.filter(r=>r.status==='active');
    if(!active.length) return {rating:null,review_count:0,rating_food:null,rating_hygiene:null,rating_value:null,rating_delivery:null};
    const avg=k=>{const xs=active.map(r=>r[k]==null?NaN:Number(r[k])).filter(x=>Number.isFinite(x)&&x>=1&&x<=5);return xs.length?Math.round(xs.reduce((a,b)=>a+b,0)/xs.length*10)/10:null};
    return {rating:avg('overall'),review_count:active.length,rating_food:avg('food'),rating_hygiene:avg('hygiene'),rating_value:avg('value_rating'),rating_delivery:avg('delivery')};
  }
  async function vendorRatings(vendorId){
    // Status filter pushed to the DB (idx_reviews_vendor_status_id).
    return ratingsFrom(await store.list('reviews',{vendor_id:vendorId,status:'active'},{limit:5000}));
  }
  // Multi-write helper: real transaction on Postgres, snapshot rollback
  // on the memory store, plain sequential only for minimal test stubs.
  const tx=(fn)=>store.transaction?store.transaction(fn):fn(store);
  const storeCount=async(table,where={})=>store.count?store.count(table,where)
    :(await store.list(table,where,{limit:5000})).length;
  const isTestVendor=(v)=>!Number(v.is_demo)&&/\b(test|testing|demo|dummy)\b/i.test(String(v.name||'')+' '+String(v.slug||''));
  function isPublicVendor(v){
    if(isTestVendor(v)) return false; // test-named listings never show publicly (admin still sees them)
    if(!['approved','pending_update'].includes(v.status)||!v.approved_at) return false;
    if(Number(v.is_demo)) return true; // SAMPLE, labelled, ordering off
    return v.subscription_expires_at && new Date(v.subscription_expires_at).getTime()>nowFn();
  }
  async function vendorPublic(v,detail=false,pre=null){
    const hours=pre?pre.hours:await store.list('vendor_hours',{vendor_id:v.id},{order:'day_of_week ASC',limit:14});
    const info=openNowInfo(hours,nowFn());
    const menu=pre?pre.menu:await store.list('menu_items',{vendor_id:v.id},{order:'id ASC',limit:500});
    const avail=menu.filter(m=>Number(m.available));
    const prices=avail.map(m=>Number(m.price_pkr));
    const sample=!!Number(v.is_demo);
    const phone=sample?'':(v.delivery_phone||'');
    const out={id:Number(v.id),name:v.name,slug:v.slug,category:v.category,city:v.city,area:v.area||'',
      address:v.address||'',description:v.description||'',delivery_phone:phone,
      whatsapp_url:(!sample&&isPhonePK(phone))?`https://wa.me/92${normalizePhonePK(phone).slice(1)}`:null,
      google_maps_url:safeHttpUrl(v.google_maps_url)||'',primary_image_url:publicImgUrl(v.primary_image_url),banner_url:publicImgUrl(v.banner_url),
      latitude:sample?null:coordOut(v.latitude),longitude:sample?null:coordOut(v.longitude),
      open:!!Number(v.open),open_now:!!Number(v.open)&&info.open_now,hours_today:info.today,
      // Next opening/closing only while the manager's open switch is
      // on; switched off means closed with no promised reopening.
      closes_at:Number(v.open)?info.closes_at:null,
      opens_at:Number(v.open)?info.opens_at:null,
      opens_in_days:Number(v.open)?info.opens_in_days:null,
      hours_set:info.hours_set,
      delivery_enabled:!!Number(v.delivery_enabled),delivery_fee_pkr:Number(v.delivery_fee_pkr||0),
      min_order_pkr:Number(v.min_order_pkr||0),delivery_time:v.delivery_time||'',
      is_sample:sample,is_test:isTestVendor(v),ordering_enabled:ORDERING&&!sample&&!isTestVendor(v),
      halal_declared:!sample&&!!Number(v.halal_declared),halal_verified:!sample&&!!Number(v.halal_verified),
      payment_methods:String(v.payment_methods||'Cash on Delivery').split(',').map(s=>s.trim()).filter(Boolean),
      price_from_pkr:prices.length?Math.min(...prices):null,
      price_to_pkr:prices.length?Math.max(...prices):null,
      ...(pre?ratingsFrom(pre.reviews):await vendorRatings(v.id))};
    if(detail){
      out.menu=menu.map(m=>({id:Number(m.id),name:m.name,description:m.description||'',
        price_pkr:Number(m.price_pkr),category:m.category||'',available:!!Number(m.available),
        image_url:publicImgUrl(m.image_url)}));
      out.hours=hours.map(h=>({day_of_week:Number(h.day_of_week),open_time:h.open_time,close_time:h.close_time,closed:isClosedFlag(h.closed)}));
      out.gallery=(pre?pre.gallery.filter(g=>g.status==='approved')
        :await store.list('gallery_items',{vendor_id:v.id,status:'approved'},{limit:200}))
        .map(g=>({id:Number(g.id),url:publicImgUrl(g.url),caption:g.caption||''}))
        .filter(g=>g.url);
      out.reviews=(pre?pre.reviews.filter(r=>r.status==='active').slice().sort((a,b)=>b.id-a.id)
        :await store.list('reviews',{vendor_id:v.id,status:'active'},{order:'id DESC',limit:50})).slice(0,50)
        .map(r=>({id:Number(r.id),overall:r.overall==null?null:Number(r.overall),food:r.food==null?null:Number(r.food),hygiene:r.hygiene==null?null:Number(r.hygiene),
          value_rating:r.value_rating==null?null:Number(r.value_rating),comment:r.comment,created_at:r.created_at,
          customer_name:Number(r.verified_order)?'Verified customer':'Customer',
          verified_order:!!Number(r.verified_order),
          photo_url:r.photo_status==='approved'&&r.photo_url?(publicImgUrl(r.photo_url)||null):null,
          manager_reply:r.manager_reply||null,admin_reply:r.admin_reply||null}));
      // Approved certificates show as a public badge (type only); the
      // file itself stays private (owner + uploader) and is never linked.
      out.certificates=(pre?pre.certificates.filter(c=>c.status==='approved'&&!certExpired(c)).slice().sort((a,b)=>b.id-a.id)
        :(await store.list('certificates',{vendor_id:v.id,status:'approved'},{order:'id DESC',limit:50})).filter(c=>!certExpired(c)))
        .map(c=>({id:Number(c.id),cert_type:c.cert_type,status:'approved',issuing_authority:c.issuing_authority||'',expires_at:c.expires_at||null,decided_at:c.decided_at||null}));
    }
    return out;
  }
  // Batched vendorPublic for list endpoints: 3-5 queries total instead
  // of 3-5 PER vendor (the old public list did up to ~600 sequential
  // queries for 200 vendors — the first thing to fall over under load).
  async function vendorsPublic(vs,detail=false){
    if(!vs.length) return [];
    if(!store.listIn){ const out=[]; for(const v of vs) out.push(await vendorPublic(v,detail)); return out; }
    const ids=vs.map(v=>Number(v.id));
    const group=(rows)=>{ const m=new Map(ids.map(id=>[id,[]]));
      for(const r of rows){ const a=m.get(Number(r.vendor_id)); if(a) a.push(r); } return m; };
    const [hours,menu,reviews,gallery,certs]=await Promise.all([
      store.listIn('vendor_hours','vendor_id',ids,{order:'day_of_week ASC',limit:5000}),
      store.listIn('menu_items','vendor_id',ids,{order:'id ASC',limit:5000}),
      store.listIn('reviews','vendor_id',ids,{where:{status:'active'},order:'id DESC',limit:5000}),
      detail?store.listIn('gallery_items','vendor_id',ids,{order:'id DESC',limit:5000}):Promise.resolve([]),
      detail?store.listIn('certificates','vendor_id',ids,{order:'id DESC',limit:5000}):Promise.resolve([]),
    ]);
    const H=group(hours),M=group(menu),R=group(reviews),G=group(gallery),C=group(certs);
    const out=[];
    for(const v of vs){ const id=Number(v.id);
      out.push(await vendorPublic(v,detail,
        {hours:H.get(id)||[],menu:M.get(id)||[],reviews:R.get(id)||[],
         gallery:G.get(id)||[],certificates:C.get(id)||[]})); }
    return out;
  }


  // ---- Zaiqa AI v1 (v1.4.31) ----
  // Scoring model trained only on real Zaiqa rows. Personal data is
  // always scoped to the signed-in customer; guests and opted-out
  // users get generic popularity/rules and nothing is recorded.
  const aiOn=(u)=>!!u&&u.role==='customer'&&(u.ai_enabled==null||!!Number(u.ai_enabled));
  async function aiCatalogue(){
    const vendors=(await store.list('vendors',{},{limit:1000})).filter(isPublicVendor).slice(0,200);
    const menuByVendor=new Map();
    for(const m of await store.list('menu_items',{},{limit:5000})){
      const k=Number(m.vendor_id);
      if(!menuByVendor.has(k)) menuByVendor.set(k,[]);
      menuByVendor.get(k).push(m);
    }
    const orders=await store.list('order_intents',{},{order:'id DESC',limit:2000});
    const reviews=await store.list('reviews',{},{order:'id DESC',limit:2000});
    return {vendors,menuByVendor,orders,reviews,pop:popularity(orders,reviews)};
  }
  async function aiProfileFor(user,vendorById){
    if(!aiOn(user)) return {profile:buildProfile({now:nowFn()}),personal:false,counts:{orders:0,saved:0,reviews:0,events:0}};
    const orders=await store.list('order_intents',{customer_id:user.id},{order:'id DESC',limit:200});
    for(const o of orders){ const v=vendorById.get(Number(o.vendor_id));
      o._city=v?.city||''; o._category=v?.category||''; }
    const saved=await store.list('saved_vendors',{user_id:user.id},{limit:500});
    const reviews=await store.list('reviews',{customer_id:user.id},{order:'id DESC',limit:100});
    let events=[]; try{ events=await store.list('ai_events',{user_id:user.id},{order:'id DESC',limit:300}); }catch{ events=[]; }
    // Retention: AI events older than 180 days are pruned on read.
    const stale=events.filter(e=>e.created_at&&nowFn()-new Date(e.created_at).getTime()>180*86400_000);
    for(const e of stale.slice(0,50)) { try{ await store.remove('ai_events',e.id); }catch{} }
    events=events.filter(e=>!stale.includes(e));
    return {profile:buildProfile({orders,savedVendorIds:saved.map(x=>x.vendor_id),
        reviews,events,now:nowFn()}),personal:true,
      counts:{orders:orders.length,saved:saved.length,reviews:reviews.length,events:events.length},
      ownOrders:orders};
  }
  async function aiPresent(v,scored,pub=null){
    pub=pub||await vendorPublic(v);
    if(scored.matched_dishes?.length) pub.matched_dishes=scored.matched_dishes;
    pub.ai={score:scored.score,why:scored.why&&scored.why.length?scored.why:[pub.is_sample?'Sample preview — ordering off':'Popular on Zaiqa']};
    return pub;
  }
  async function recordAiEvent(user,ev){
    if(!aiOn(user)) return false;
    try{
      await store.insert('ai_events',{user_id:user.id,
        event_type:str(ev.event_type,20),vendor_id:ev.vendor_id||null,
        menu_item_id:ev.menu_item_id||null,query:str(ev.query,160)||null,
        category:str(ev.category,60)||null,city:str(ev.city,60)||null});
      return true;
    }catch{ return false; }
  }
  const aiMeta=(cat,prof)=>({model:AI_MODEL,
    personal:!!prof.personal&&!prof.profile.cold_start,
    cold_start:prof.profile.cold_start||!prof.personal,
    training_signals:{delivered_orders:cat.orders.filter(o=>o.status==='delivered').length,
      active_reviews:cat.reviews.filter(r=>r.status==='active').length,
      public_restaurants:cat.vendors.length,your_signals:prof.counts},
    privacy:'Exact GPS is never sent to or stored by Zaiqa AI. Personal picks use only your own account data; turn AI off or delete AI data in Profile → Settings.'});

  // ---- plan clock: paid/assigned days only count once the listing is
  // approved. Before approval (pending/rejected/suspended) days are
  // banked in subscription_pending_days and start on approval, so a
  // manager never loses paid days while waiting for Zaiqa review.
  const planClockRunning=(v)=>!!(v&&v.approved_at&&['approved','pending_update'].includes(v.status));
  async function applyPlanDays(v,planName,days,st=store){
    days=Math.max(0,Math.floor(Number(days)||0));
    if(!planClockRunning(v)){
      const pending=Number(v.subscription_pending_days||0)+days;
      await st.update('vendors',v.id,{subscription_plan:planName,subscription_pending_days:pending});
      return {clock_started:false,subscription_pending_days:pending,
        subscription_started_at:v.subscription_started_at||null,
        subscription_expires_at:v.subscription_expires_at||null};
    }
    const active=v.subscription_expires_at&&new Date(v.subscription_expires_at).getTime()>nowFn();
    const started=active?(v.subscription_started_at||new Date(nowFn()).toISOString()):new Date(nowFn()).toISOString();
    const base=active?new Date(v.subscription_expires_at).getTime():nowFn();
    const expires=new Date(base+days*86400_000).toISOString();
    await st.update('vendors',v.id,{subscription_plan:planName,
      subscription_started_at:started,subscription_expires_at:expires});
    return {clock_started:true,subscription_pending_days:Number(v.subscription_pending_days||0),
      subscription_started_at:started,subscription_expires_at:expires};
  }
  // Patch to apply together with the approve status change: banked days
  // start now; a plan whose clock (old behaviour) already ran before
  // first approval is shifted so the full paid duration is restored.
  function approvePlanPatch(v){
    const now=nowFn(), pending=Number(v.subscription_pending_days||0);
    const startedMs=v.subscription_started_at?new Date(v.subscription_started_at).getTime():null;
    const expiresMs=v.subscription_expires_at?new Date(v.subscription_expires_at).getTime():null;
    if(!v.approved_at&&startedMs&&expiresMs&&expiresMs>startedMs){
      return {subscription_started_at:new Date(now).toISOString(),
        subscription_expires_at:new Date(now+(expiresMs-startedMs)+pending*86400_000).toISOString(),
        subscription_pending_days:0};
    }
    if(pending>0){
      const active=expiresMs&&expiresMs>now;
      return {subscription_started_at:active?(v.subscription_started_at||new Date(now).toISOString()):new Date(now).toISOString(),
        subscription_expires_at:new Date((active?expiresMs:now)+pending*86400_000).toISOString(),
        subscription_pending_days:0};
    }
    return {};
  }
  async function readBody(req){
    const text=await req.text();
    // Mutations are JSON only: a cross-site form post (text/plain etc.)
    // must never reach guest order/contact or auth endpoints as a
    // simple request. The app always sends application/json.
    if(text&&!String(req.headers.get('content-type')||'').toLowerCase().includes('application/json'))
      throw Object.assign(new Error('Content-Type must be application/json'),{status:415});
    if(text.length>MAX_BODY) throw Object.assign(new Error('body too large'),{status:413});
    if(!text) return {};
    let parsed; try{ parsed=JSON.parse(text); }catch{ throw Object.assign(new Error('invalid JSON'),{status:400}); }
    // null / array / scalar bodies used to crash handlers that read
    // body.<field> (500). Every endpoint takes a JSON object.
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))
      throw Object.assign(new Error('JSON object body required'),{status:400});
    return parsed;
  }
  const str=(v,max=500)=>(typeof v==='string'||typeof v==='number'?String(v):'').trim().slice(0,max);
  const validPw=(pw)=>typeof pw==='string'&&pw.length>=8&&pw.length<=128;
  const boolIn=(v)=>v===true||v===1?1:v===false||v===0?0:null;
  const intIn=(v,min,max)=>{ if(v===null||v===undefined||v===''||typeof v==='boolean') return null; const n=Number(v); return Number.isInteger(n)&&n>=min&&n<=max?n:null; };

  async function setCode(user,kind){
    const code=randCode();
    const patch=kind==='login'
      ?{login_code_hash:sha256(code),login_code_expires_at:new Date(nowFn()+600_000).toISOString(),login_code_attempts:0}
      :{verification_code_hash:sha256(code),verification_expires_at:new Date(nowFn()+600_000).toISOString(),verification_attempts:0};
    await store.update('users',user.id,patch); return code;
  }
  async function checkCode(user,kind,code){
    // Codes are single-use even under concurrent submits: the correct
    // code is claimed with a conditional update on its hash, so a
    // replay / double-tap / parallel verify can only win once.
    // Wrong attempts are counted conditionally too, and the 5th burns
    // the code. Spaces/hyphens from copy-paste are ignored; a
    // malformed code never counts as an attempt.
    const clean=String(code??'').replace(/[\s-]/g,'');
    if(!/^\d{6}$/.test(clean)) return false;
    const hashField=kind==='login'?'login_code_hash':'verification_code_hash';
    const expField=kind==='login'?'login_code_expires_at':'verification_expires_at';
    const attField=kind==='login'?'login_code_attempts':'verification_attempts';
    for(let round=0;round<6;round++){
      const fresh=round===0?user:await store.get('users',user.id);
      if(!fresh) return false;
      const hash=fresh[hashField], exp=fresh[expField];
      const attempts=Number(fresh[attField]||0);
      if(!hash||!exp||attempts>=5) return false;
      if(new Date(exp).getTime()<=nowFn()){
        await store.updateWhere('users',fresh.id,
          {[hashField]:null,[expField]:null,[attField]:0},{[hashField]:hash}).catch(()=>{});
        return false;
      }
      if(safeEqual(sha256(clean),hash)){
        const claimed=await store.updateWhere('users',fresh.id,
          {[hashField]:null,[expField]:null,[attField]:0},{[hashField]:hash});
        return !!claimed;
      }
      const patch={[attField]:attempts+1};
      if(attempts+1>=5) patch[hashField]=null;
      const counted=await store.updateWhere('users',fresh.id,patch,
        {[hashField]:hash,[attField]:attempts});
      if(counted) return false;
      // Concurrent attempt changed the row: re-read and recount.
    }
    return false;
  }
  async function handle(req){
    const res=await handleInner(req);
    if(req.method!=='HEAD') return res;
    // HEAD = GET headers, no body (health/version/uptime probes and
    // API clients rely on it; a body on HEAD breaks strict clients).
    const buf=await res.arrayBuffer();
    const headers=new Headers(res.headers);
    headers.set('Content-Length',String(buf.byteLength));
    return new Response(null,{status:res.status,headers});
  }
  async function handleInner(req){
    const url=new URL(req.url);
    // Trailing slash is the same API route (/api/vendors/ == /api/vendors);
    // strict clients/proxies that add one got a bare 404 before.
    const path=url.pathname.length>1?url.pathname.replace(/\/+$/,''):url.pathname;
    const method=req.method==='HEAD'?'GET':req.method;
    try{
      if(method==='GET'&&(path==='/api/version'||path==='/api/update')){
        // Backend-connected update check (hasho/MHSI style): the live
        // server reports its version/build/notes; env can override for
        // a staged rollout without a code change. Never cached.
        return json(200,{ok:true,app:'zaiqa',
          version:String(env.APP_VERSION||VERSION),
          build:String(env.APP_BUILD||env.VERCEL_GIT_COMMIT_SHA||'').slice(0,12)||null,
          buildDate:String(env.APP_BUILD_DATE||BUILD_DATE),
          notes:String(env.APP_RELEASE_NOTES||RELEASE_NOTES),
          min_supported:String(env.APP_MIN_SUPPORTED||'1.0.0')},
          {'Cache-Control':'no-store'});
      }
      if(method==='GET'&&(path==='/health'||path==='/api/health')){
        // Public health is minimal: whether admin setup is open, the
        // DB is configured or dev codes are on is operator detail an
        // attacker should not learn unauthenticated. The UI only
        // needs to know if email codes can be sent. Owner session
        // still gets the full diagnostic flags.
        const pub={ok:true,app:'zaiqa',ordering:ORDERING,
          email_codes_available:emailReady()};
        let who=null; try{ who=await sessionUser(req); }catch{ who=null; }
        if(!who||who.user.role!=='owner') return json(200,pub);
        const setupDone=await adminSetupDone().catch(()=>false);
        return json(200,{...pub,
          admin_configured:!!(isEmail(adminEmail())&&(setupDone||String(env.ADMIN_PASSWORD||'').length>=12||setupTokenOk())),
          admin_setup_available:!!(isEmail(adminEmail())&&setupTokenOk()&&!setupDone),
          email_configured:brevoConfigured(),local_dev_codes:localDevCodes,db_configured:!!env.DATABASE_URL});
      }

      if(method==='GET'&&path==='/api/map-tile'){
        // v1.4.71 self-hosted map tiles: Hashir's PC network cannot
        // reach Google/OpenStreetMap (DNS failure -> fallback only)
        // while his phone can. Tiles are proxied through Zaiqa's own
        // domain, so the browser only ever talks to Zaiqa and the
        // map shows the same on PC and phone. Strict integer tile
        // coordinates only (no arbitrary URL proxying).
        const z=Number(url.searchParams.get('z')), x=Number(url.searchParams.get('x')), y=Number(url.searchParams.get('y'));
        const max=Number.isInteger(z)&&z>=3&&z<=17?2**z:0;
        if(!max||!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=max||y>=max)
          return err(400,'Invalid map tile.');
        try{
          const ctl=new AbortController(); const t=setTimeout(()=>ctl.abort(),8000);
          const up=await fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
            {headers:{'User-Agent':'Zaiqa/1.4.96 (https://zaiqa-vercel.vercel.app)'},signal:ctl.signal});
          clearTimeout(t);
          if(!up.ok) return err(502,'Map tile unavailable.');
          const buf=await up.arrayBuffer();
          if(!buf.byteLength||buf.byteLength>2_000_000) return err(502,'Map tile unavailable.');
          return new Response(buf,{status:200,headers:{
            'Content-Type':'image/png',
            'Cache-Control':'public, max-age=86400, stale-while-revalidate=604800',
            'X-Content-Type-Options':'nosniff'}});
        }catch(e){ return err(502,'Map tile unavailable.'); }
      }
      const auth=await sessionUser(req);
      const isMutation=!['GET','HEAD'].includes(method);
      // Guest contact/newsletter/report/order stay open, but a signed-in
      // browser must present CSRF for them too (no cross-site posts as you).
      const authExempt=/^\/api\/auth\/(login|login-verify|register-customer|register-manager|verify|request-code|manager-setup|forgot-password|reset-password|admin-setup)$/.test(path)
        ||path==='/api/newsletter/confirm'||path==='/api/newsletter/unsubscribe' // emailed token is the credential
        ||path==='/api/auth/logout'; // logout must always work, even with a stale form token (JSON-only body still blocks simple cross-site posts)
      if(isMutation&&auth&&!authExempt&&!csrfOk(req,auth))
        return err(403,'Your session expired — refresh the page and try again.',{code:'csrf_expired',home:'#/login'});
      const requireRole=(...roles)=>auth&&roles.includes(auth.user.role);
      // Guest = 401 sign_in_required; signed-in wrong role = 403
      // wrong_role with that account's own home. The client must
      // never treat wrong-role as a dead session (that signed people
      // out locally and bounced login <-> dashboard).
      const roleGate=(msg,...roles)=>{
        if(!auth) return err(401,msg,{code:'sign_in_required',home:'#/login'});
        if(!roles.includes(auth.user.role))
          return err(403,'This area is not part of your '+auth.user.role+' account.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        return null;
      };
      let body={};
      if(isMutation) body=await readBody(req);
      // Pending-only lock (v1.4.45): a manager whose food certificate
      // is not admin-approved can use ONLY the pending page data:
      // own session, notifications, onboarding/certificate status,
      // certificate upload/re-upload, logout and account deletion.
      // No dashboard, restaurant, menu, plan, orders or public pages.
      if(auth&&auth.user.role==='manager'){
        const certState=await foodCertState(auth.user.id,null);
        if(certState.status!=='approved'){
          const allowed=
            (method==='GET'&&['/api/auth/me','/api/notifications','/api/manager/onboarding','/api/manager/certificates','/api/uploads'].includes(path))
            ||(method==='POST'&&['/api/auth/logout','/api/notifications/read','/api/manager/certificates','/api/auth/delete-account','/api/auth/change-password'].includes(path))
            ||(method==='POST'&&/^\/api\/notifications\/\d+\/read$/.test(path))
            ||(method==='POST'&&path==='/api/uploads'&&body.kind==='certificate');
          if(!allowed) return json(403,{error:'Your food certificate is '+certState.status+'. Approval takes at most 2 working days — you stay on the pending page until admin approves it.',
            code:'certificate_pending',role:'manager',home:'#/manager-pending',food_certificate:{status:certState.status,can_buy_plan:false,
              approval_time:certState.approval_time,approval_due_date:certState.approval_due_date,
              submitted_at:certState.submitted_at,message:certState.message}});
        }
      }

      // ---------- public ----------
      if(method==='GET'&&path==='/api/locations'){
        const counts=await locationCounts(true);
        const locations=sortLocations((await ensureLocations()).filter(l=>Number(l.published)))
          .map(l=>publicLocation(l,counts));
        return json(200,{locations,all_pakistan:true});
      }
      if(method==='GET'&&path==='/api/categories'){
        // Counts of publicly listed places per category (optionally in
        // one city) so the home row can hide empty categories and show
        // honest counts instead of circles that lead to zero results.
        const city=str(url.searchParams.get('city'),60);
        const counts={}; for(const c of CATEGORIES) counts[c]=0;
        let total=0;
        for(const v of (await store.list('vendors',{},{limit:5000})).filter(isPublicVendor)){
          if(city&&String(v.city).toLowerCase()!==city.toLowerCase()) continue;
          total++;
          if(Object.prototype.hasOwnProperty.call(counts,v.category)) counts[v.category]++;
        }
        return json(200,{categories:CATEGORIES,counts,total,city:city||null});
      }
      if(method==='GET'&&path==='/api/plans'){
        const plans=(await store.list('plans',{published:1},{order:'price_pkr ASC',limit:100}))
          .map(p=>({name:p.name,days:Number(p.days),price_pkr:Number(p.price_pkr),description:p.description||''}));
        return json(200,{plans,methods:PAYMENT_METHODS,
          note:'Pay by bank/JazzCash/Easypaisa and submit your proof — we confirm it before your plan starts.'});
      }

      // ---------- Zaiqa AI ----------
      if(method==='GET'&&path==='/api/ai/home'){
        const city=str(url.searchParams.get('city'),60);
        const hourIn=intIn(url.searchParams.get('hour'),0,23);
        const cat=await aiCatalogue();
        const byId=new Map(cat.vendors.map(v=>[Number(v.id),v]));
        const prof=await aiProfileFor(auth?.user,byId);
        const pubs=await vendorsPublic(cat.vendors);
        const scored=cat.vendors.map((v,i)=>({v,pub:pubs[i],
          sc:scoreVendor(pubs[i],cat.menuByVendor.get(Number(v.id))||[],
            {profile:prof.personal?prof.profile:null,pop:cat.pop,city,hour:hourIn})}));
        scored.sort((a,b)=>b.sc.score-a.sc.score||a.v.name.localeCompare(b.v.name));
        // Popular/For-you must respect the chosen city: never show
        // another city's places under a city selection.
        const cityScored=city?scored.filter(({v})=>String(v.city).toLowerCase()===city.toLowerCase()):scored;
        const picks=[];
        for(const x of cityScored.slice(0,8)) picks.push(await aiPresent(x.v,x.sc,x.pub));
        let reorder=null;
        if(prof.personal&&prof.ownOrders?.length){
          const last=prof.ownOrders.find(o=>o.status!=='cancelled'&&byId.has(Number(o.vendor_id))
            &&!Number(byId.get(Number(o.vendor_id)).is_demo));
          if(last){ const v=byId.get(Number(last.vendor_id));
            const menu=cat.menuByVendor.get(Number(v.id))||[];
            const items=aiOrderItems(last).map(l=>{
              const m=menu.find(x=>Number(x.id)===Number(l.menu_item_id));
              return m&&Number(m.available)?{menu_item_id:Number(m.id),name:m.name,
                price_pkr:Number(m.price_pkr),qty:Math.min(20,Number(l.qty)||1)}:null;
            }).filter(Boolean);
            if(items.length) reorder={order_id:Number(last.id),reference:'ZQ-'+last.id,
              vendor_id:Number(v.id),vendor_name:v.name,items,
              total_pkr:items.reduce((a,i)=>a+i.price_pkr*i.qty,0),
              why:'Your last order — one tap to add it again. Prices are today\'s menu prices.'};
          }
        }
        return json(200,{ok:true,...aiMeta(cat,prof),
          heading:(prof.personal&&!prof.profile.cold_start?'For you':'Popular on Zaiqa')+(city?(' in '+city):''),city:city||null,
          explanation:prof.personal&&!prof.profile.cold_start
            ?'Picked from your own orders, saved places, reviews and searches — each card says why.'
            :'New here or AI is off, so these use open-now, your city, ratings and real Zaiqa popularity only.',
          recommendations:picks,reorder});
      }
      if(method==='POST'&&path==='/api/ai/search'){
        if(await throttled(req,'ai_search',60,3600_000)) return err(429,'too many searches, try later');
        const query=str(body.query,200);
        if(query.length<2) return err(400,'Type what you feel like eating, e.g. “sasta chicken karahi” or “halal biryani under 800”.');
        const city=str(body.city,60);
        const cat=await aiCatalogue();
        const cities=[...new Set(cat.vendors.map(v=>v.city).filter(Boolean))];
        const intent=parseIntent(query,{categories:CATEGORIES,cities});
        const byId=new Map(cat.vendors.map(v=>[Number(v.id),v]));
        const prof=await aiProfileFor(auth?.user,byId);
        const pubs=await vendorsPublic(cat.vendors);
        const scored=cat.vendors.map((v,i)=>({v,pub:pubs[i],
          sc:scoreVendor(pubs[i],cat.menuByVendor.get(Number(v.id))||[],
            {profile:prof.personal?prof.profile:null,pop:cat.pop,
             city:intent.city||city,intent})}));
        scored.sort((a,b)=>b.sc.score-a.sc.score||a.v.name.localeCompare(b.v.name));
        const exact=scored.filter(({v,pub,sc})=>{
          if(intent.city&&String(v.city).toLowerCase()!==intent.city.toLowerCase()) return false;
          if(city&&!intent.city&&String(v.city).toLowerCase()!==city.toLowerCase()) return false;
          if(intent.category&&v.category!==intent.category&&!sc.matched_dishes.length) return false;
          if(intent.open_now&&!pub.open_now) return false;
          if(intent.delivery_only&&!pub.delivery_enabled) return false;
          if(intent.halal_only&&!(pub.halal_verified||pub.halal_declared)) return false;
          if((intent.terms.length||intent.diet||intent.max_price_pkr)&&!sc.matched_dishes.length) return false;
          return true;
        });
        // Closest fallback must never filter itself to 0 while places
        // exist (bug: "sasta karahi" — sample/no-match penalties pushed
        // every score under the old -4 cut, yet the note claimed the
        // closest places were shown). Prefer the chosen city, then
        // everywhere; ranking already puts the closest first.
        const wantCity=intent.city||city;
        const sameCity=wantCity?scored.filter(({v})=>String(v.city).toLowerCase()===String(wantCity).toLowerCase()):[];
        // Halal is a hard requirement, never a ranking hint: closest
        // fallback must not surface halal-unverified places.
        const halalOk=({pub})=>!intent.halal_only||pub.halal_verified||pub.halal_declared;
        // Nonsense terms that match no dish/vendor anywhere = honest
        // no-results, not unrelated "closest" places.
        const anyTermMatch=!intent.terms.length||scored.some(({sc})=>sc.term_match);
        // Open-now / delivery are hard requirements too: closest
        // fallback must never show closed / no-delivery places for
        // an "open now" search (honest empty instead).
        const hardOk=({v,pub,sc})=>halalOk({pub})
          &&(!intent.open_now||pub.open_now)
          &&(!intent.delivery_only||pub.delivery_enabled)
          // Closest must still be relevant: a karahi search never
          // falls back to an unrelated open sample listing.
          &&(!(intent.open_now||intent.delivery_only)||!intent.terms.length||sc.term_match||sc.matched_dishes.length
             ||(intent.category&&v.category===intent.category));
        const fallback=(sameCity.length?sameCity:scored).filter(hardOk);
        const chosen=(exact.length?exact:(anyTermMatch?fallback:[])).slice(0,30);
        const out=[];
        for(const x of chosen) out.push(await aiPresent(x.v,x.sc,x.pub));
        await recordAiEvent(auth?.user,{event_type:'search',query,
          category:intent.category,city:intent.city||city});
        return json(200,{ok:true,...aiMeta(cat,prof),intent,
          exact_match:exact.length>0,closest_match:!exact.length&&out.length>0,
          count:out.length,vendors:out,
          note:exact.length?'Smart search understood your words and ranked real menus.'
            :out.length?'No exact match yet — showing the closest real places. Try removing price/diet words or search all Pakistan.'
            :intent.open_now?'No place matching this search is open right now (Pakistan time). Closed places are not shown for an open-now search — try removing “open now” or check back at opening time.'
            :intent.halal_only?'No halal verified or restaurant-declared halal place matches this search yet — unverified places are not shown for a halal search. Try removing other words or search all Pakistan.'
            :cat.vendors.length?'No restaurants match those words yet. Check the spelling, try a dish name like karahi or biryani, or clear the search.'
            :'No restaurants are listed on Zaiqa yet, so there is nothing to show for this search. Please check back soon.'});
      }
      if(method==='POST'&&path==='/api/ai/event'){
        if(!auth) return json(200,{ok:true,recorded:false,note:'Guest activity is not recorded.'});
        if(auth.user.role!=='customer') return json(200,{ok:true,recorded:false});
        if(!aiOn(auth.user)) return json(200,{ok:true,recorded:false,note:'AI is off for your account.'});
        if(await throttled(req,'ai_event',120,3600_000)) return err(429,'too many events');
        const type=str(body.event_type,20);
        if(!['view','click','search','reorder'].includes(type)) return err(400,'event_type invalid');
        let vendor=null;
        if(body.vendor_id){ vendor=await store.get('vendors',Number(body.vendor_id));
          if(!vendor||!isPublicVendor(vendor)) return err(404,'vendor not found'); }
        let item=null;
        if(body.menu_item_id){ item=await store.get('menu_items',Number(body.menu_item_id));
          if(!item||(vendor&&Number(item.vendor_id)!==Number(vendor.id))) return err(400,'menu item does not belong to this vendor'); }
        const recorded=await recordAiEvent(auth.user,{event_type:type,
          vendor_id:vendor?Number(vendor.id):null,menu_item_id:item?Number(item.id):null,
          query:str(body.query,160),category:vendor?.category,city:vendor?.city});
        return json(200,{ok:true,recorded});
      }
      if(method==='POST'&&path==='/api/ai/cart'){
        const v=await store.get('vendors',Number(body.vendor_id));
        if(!v||!isPublicVendor(v)) return err(404,'vendor not found');
        const menu=await store.list('menu_items',{vendor_id:v.id},{limit:500});
        const items=Array.isArray(body.items)?body.items.slice(0,50):[];
        const cleanItems=items.map(i=>({menu_item_id:Number(i?.menu_item_id),
          qty:Math.min(50,Math.max(1,Number(i?.qty)||1))}))
          .filter(i=>menu.some(m=>Number(m.id)===i.menu_item_id));
        const orders=await store.list('order_intents',{vendor_id:v.id},{order:'id DESC',limit:500});
        const distanceKm=body.distance_km==null?null
          :Math.round(Math.min(200,Math.max(0,Number(body.distance_km)||0))*2)/2;
        return json(200,{ok:true,model:AI_MODEL,
          add_ons:Number(v.is_demo)?[]:cartAddOns({menu,
            cartItemIds:cleanItems.map(i=>i.menu_item_id),orders}),
          eta:Number(v.is_demo)?null:estimateEta({vendor:v,items:cleanItems,orders,
            distanceKm,now:nowFn()}),
          note:Number(v.is_demo)?'Sample listing — ordering and ETA are off.'
            :'Add-ons come from real orders at this restaurant. Exact GPS stays on your device; only a rounded distance is used for ETA.'});
      }
      if(path==='/api/ai/settings'&&(method==='GET'||method==='POST')){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        if(method==='POST'){
          const b=boolIn(body.ai_enabled);
          if(b===null) return err(400,'ai_enabled must be true or false');
          const u=await store.update('users',auth.user.id,{ai_enabled:b});
          await audit(auth.user,b?'ai_enabled':'ai_disabled','user',auth.user.id);
          return json(200,{ok:true,ai_enabled:!!b,user:await publicUserWithCert(u),
            note:b?'Zaiqa AI is on. Picks use only your own account data.'
                  :'Zaiqa AI is off. You get generic popular/open-now picks and no AI activity is recorded.'});
        }
        let events=0; try{ events=await storeCount('ai_events',{user_id:auth.user.id}); }catch{}
        return json(200,{ok:true,ai_enabled:auth.user.ai_enabled==null||!!Number(auth.user.ai_enabled),
          ai_events:events,model:AI_MODEL,
          note:'Orders and reviews stay in your account history. With AI off they are not used for personal picks.'});
      }
      if(method==='DELETE'&&path==='/api/ai/data'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        let deleted=0; try{ deleted=await store.removeWhere('ai_events',{user_id:auth.user.id}); }catch{}
        await store.update('users',auth.user.id,{ai_enabled:0});
        await audit(auth.user,'ai_data_deleted','user',auth.user.id,'events='+deleted);
        return json(200,{ok:true,deleted_events:deleted,ai_enabled:false,
          note:'Your AI search/view history is deleted and AI is now off, so personal picks stop. Turn AI on again any time in Profile → Settings. Order records themselves stay for My orders/tracking.'});
      }
      if(method==='GET'&&path==='/api/vendors'){
        const q=str(url.searchParams.get('q')||url.searchParams.get('search'),100).toLowerCase();
        const city=str(url.searchParams.get('city'),60), cat=str(url.searchParams.get('category'),60);
        const openOnly=['1','true','yes'].includes(String(url.searchParams.get('open_now')||'').toLowerCase());
        let vendors=(await store.list('vendors',{},{limit:1000})).filter(isPublicVendor);
        let matchedDishes={}; const relevance={};
        if(q){
          const menu=await store.list('menu_items',{available:1},{limit:5000});
          for(const m of menu){ if(Number(m.available)&&String(m.name).toLowerCase().includes(q)){
            (matchedDishes[m.vendor_id]=matchedDishes[m.vendor_id]||[]).push({name:m.name,price_pkr:Number(m.price_pkr)}); } }
          // Relevance: name/dish beats category/city beats description.
          // "Nihari" must return the Nihari place only — a vendor that
          // merely mentions the word in its description (or shares the
          // category) is dropped when a strong name/dish match exists.
          for(const v of vendors){
            let score=0;
            if(String(v.name||'').toLowerCase().includes(q)) score=Math.max(score,100);
            if(matchedDishes[v.id]) score=Math.max(score,90);
            if(String(v.category||'').toLowerCase().includes(q)) score=Math.max(score,40);
            if([v.city,v.area].some(x=>String(x||'').toLowerCase().includes(q))) score=Math.max(score,30);
            if([v.address,v.description].some(x=>String(x||'').toLowerCase().includes(q))) score=Math.max(score,10);
            relevance[v.id]=score;
          }
          vendors=vendors.filter(v=>relevance[v.id]>0);
          if(vendors.some(v=>relevance[v.id]>=90)) vendors=vendors.filter(v=>relevance[v.id]>=40);
        }
        if(city) vendors=vendors.filter(v=>String(v.city).toLowerCase()===city.toLowerCase());
        if(cat) vendors=vendors.filter(v=>String(v.category||'').toLowerCase()===cat.toLowerCase());
        vendors.sort((a,b)=>((relevance[b.id]||0)-(relevance[a.id]||0))||(Number(a.is_demo)-Number(b.is_demo))
          ||((PLAN_RANK[a.subscription_plan]??3)-(PLAN_RANK[b.subscription_plan]??3))
          ||a.name.localeCompare(b.name)||(Number(a.id)-Number(b.id)));
        // Pagination: ?limit=1..200 (default 200, the old fixed cap)
        // &offset=. Batched presentation (vendorsPublic), no N+1.
        const pageLimit=Math.min(200,Math.max(1,intIn(url.searchParams.get('limit'),1,200)||200));
        const pageOffset=Math.max(0,intIn(url.searchParams.get('offset'),0,100000)||0);
        let pubs;
        if(openOnly){
          pubs=(await vendorsPublic(vendors)).filter(p=>p.open_now);
        } else {
          pubs=await vendorsPublic(vendors.slice(pageOffset,pageOffset+pageLimit));
        }
        const total=openOnly?pubs.length:vendors.length;
        const out=openOnly?pubs.slice(pageOffset,pageOffset+pageLimit):pubs;
        for(const p of out) if(matchedDishes[p.id]) p.matched_dishes=matchedDishes[p.id].slice(0,5);
        return json(200,{vendors:out,count:out.length,total,limit:pageLimit,offset:pageOffset,query:q||null,ordering:ORDERING,
          note:ORDERING?'Ordering is a WhatsApp message to the vendor; totals are recorded server-side first.'
                       :'Directory only: contact the vendor by phone/WhatsApp. This site takes no food orders.'});
      }
      const vendorMatch=/^\/api\/vendors\/([a-z0-9-]+)$/.exec(path);
      if(method==='GET'&&vendorMatch){
        const key=vendorMatch[1];
        const v=/^\d+$/.test(key)?await store.get('vendors',Number(key)):await store.find('vendors',{slug:key});
        if(!v||!isPublicVendor(v)) return err(404,'vendor not found');
        return json(200,{vendor:await vendorPublic(v,true)});
      }
      if(method==='POST'&&path==='/api/contact'){
        if(await throttled(req,'contact',5,3600_000)) return err(429,'too many messages, try later');
        const name=str(body.name,100),email=str(body.email,200).toLowerCase(),message=str(body.message,2000);
        if(!name||!isEmail(email)||!str(body.subject,200)||message.length<10) return err(400,'name, valid email, subject and a message of 10+ characters required');
        const row=await store.insert('contact_messages',{name,email,subject:str(body.subject,200),message});
        await notify('admin',null,'contact','New contact message',name,'#/admin?tab=messages');
        return json(201,{id:Number(row.id),note:'Message received — we\'ll get back to you by email.'});
      }
      // Newsletter is double opt-in with emailed tokens: nobody can
      // subscribe or unsubscribe someone else's email by typing it
      // into a form. Tokens are stored hashed, expire in 48 hours,
      // and ride in the hash fragment so they never hit server logs.
      const nlLink=(kind,email,token)=>(String(env.APP_URL||'').trim().replace(/\/+$/,'')||new URL(req.url).origin)+'/#/newsletter-'+kind
        +'?email='+encodeURIComponent(email)+'&token='+token;
      const nlSend=async(email,kind,token)=>{
        if(localDevCodes) return {dev_token:token};
        await sendEmail(email,kind==='confirm'?'Confirm your Zaiqa newsletter signup':'Confirm Zaiqa newsletter unsubscribe',
          (kind==='confirm'
            ?'Someone asked to subscribe this email to the Zaiqa newsletter. Confirm only if that was you: '
            :'Someone asked to unsubscribe this email from the Zaiqa newsletter. Confirm only if that was you: ')
          +nlLink(kind,email,token)+'\nThe link expires in 48 hours. If this was not you, ignore this email — nothing changes.');
        return {};
      };
      if(method==='GET'&&path==='/api/newsletter/status'){
        // One changing footer button: only the signed-in account can
        // see its own state. Guests get subscribed:false — typing an
        // email must never reveal whether someone else subscribed.
        if(!auth) return json(200,{ok:true,subscribed:false,pending:false,email:null});
        const email=String(auth.user.email||'').toLowerCase();
        const row=email?await store.find('newsletter_subscribers',{email}):null;
        return json(200,{ok:true,email:email||null,
          subscribed:!!row&&(row.status||'confirmed')==='confirmed',
          pending:!!row&&(row.status||'confirmed')==='pending'});
      }
      if(method==='POST'&&path==='/api/newsletter'){
        if(await throttled(req,'newsletter',5,3600_000)) return err(429,'too many requests');
        const email=str(body.email,200).toLowerCase();
        if(!isEmail(email)) return err(400,'valid email required');
        const existing=await store.find('newsletter_subscribers',{email});
        if(auth&&String(auth.user.email||'').toLowerCase()===email){
          if(existing&&(existing.status||'confirmed')==='confirmed')
            return json(200,{ok:true,subscribed:true,note:'You are already subscribed.'});
          if(existing) await store.update('newsletter_subscribers',existing.id,{status:'confirmed',token_hash:null,unsubscribe_token_hash:null,token_expires_at:null,confirmed_at:new Date(nowFn()).toISOString()});
          else await store.insert('newsletter_subscribers',{email,status:'confirmed',confirmed_at:new Date(nowFn()).toISOString()});
          return json(201,{ok:true,subscribed:true,note:'Subscribed — welcome to Zaiqa.'});
        }
        const generic={ok:true,pending_confirmation:true,
          note:'Check your email and tap the confirmation link to finish subscribing. Nothing is subscribed until you confirm.'};
        if(existing&&(existing.status||'confirmed')==='confirmed')
          // Same generic reply as a fresh signup: typing someone's
          // email must not reveal whether they are subscribed.
          return json(200,{ok:true,pending_confirmation:true,
            note:'Check your email — if a confirmation is needed we sent a link; if that email was already subscribed, nothing changes.'});
        if(!emailReady()) return err(503,'Newsletter signup is paused right now — please try again later.');
        // Per-email cooldown so resubmits cannot mail-bomb the owner.
        const expMs=existing&&existing.token_expires_at?new Date(existing.token_expires_at).getTime():0;
        if(expMs&&nowFn()-(expMs-48*3600_000)<60_000) return json(200,generic);
        const token=randToken(32);
        const row=existing
          ?await store.update('newsletter_subscribers',existing.id,{status:'pending',
              token_hash:sha256(token),token_expires_at:new Date(nowFn()+48*3600_000).toISOString()})
          :await store.insert('newsletter_subscribers',{email,status:'pending',
              token_hash:sha256(token),token_expires_at:new Date(nowFn()+48*3600_000).toISOString()});
        try{ const extra=await nlSend(email,'confirm',token);
          return json(201,{...generic,...extra}); }
        catch{ if(!existing) await store.remove('newsletter_subscribers',row.id).catch(()=>{});
          return err(503,'Confirmation email could not be sent, so nothing was subscribed. Try again later.'); }
      }
      if(method==='POST'&&path==='/api/newsletter/confirm'){
        if(await throttled(req,'newsletter_confirm',20,3600_000)) return err(429,'too many requests');
        const email=str(body.email,200).toLowerCase(), token=str(body.token,200);
        const row=await store.find('newsletter_subscribers',{email});
        if(!row||(row.status||'confirmed')!=='pending'||!row.token_hash
          ||!row.token_expires_at||new Date(row.token_expires_at).getTime()<=nowFn()
          ||!safeEqual(sha256(token),row.token_hash))
          return err(400,'This confirmation link is invalid or expired. Subscribe again to get a fresh link.');
        await store.update('newsletter_subscribers',row.id,{status:'confirmed',
          token_hash:null,token_expires_at:null,confirmed_at:new Date(nowFn()).toISOString()});
        return json(200,{ok:true,note:'Subscribed — welcome to Zaiqa. You can unsubscribe any time from the home page; we email a confirmation link first.'});
      }
      if((method==='DELETE'&&path==='/api/newsletter')
        ||(method==='POST'&&path==='/api/newsletter/unsubscribe')){
        if(await throttled(req,'newsletter_unsub',10,3600_000)) return err(429,'too many requests');
        const email=str(body.email,200).toLowerCase(), token=str(body.token,200);
        if(!isEmail(email)) return err(400,'valid email required');
        const row=await store.find('newsletter_subscribers',{email});
        const tokenOk=row&&token&&row.unsubscribe_token_hash
          &&row.token_expires_at&&new Date(row.token_expires_at).getTime()>nowFn()
          &&safeEqual(sha256(token),row.unsubscribe_token_hash);
        const ownEmail=auth&&String(auth.user.email||'').toLowerCase()===email;
        if(row&&(tokenOk||ownEmail)){
          await store.removeWhere('newsletter_subscribers',{email});
          return json(200,{ok:true,unsubscribed:true,note:'Unsubscribed. You will not get Zaiqa newsletter emails.'});
        }
        // No token and not your signed-in email: email a confirmation
        // link to the address itself instead of deleting on request.
        const generic={ok:true,unsubscribed:false,pending_confirmation:true,
          note:'To protect your email, we sent a confirmation link to that address (if it is subscribed). Tap it to finish unsubscribing — nothing is removed until then.'};
        if(!row) return json(200,generic);
        if(!emailReady()) return err(503,'Unsubscribe emails are paused right now — email mhkh3200@gmail.com and we will remove you.');
        const expMs=row.token_expires_at?new Date(row.token_expires_at).getTime():0;
        if(row.unsubscribe_token_hash&&expMs&&nowFn()-(expMs-48*3600_000)<60_000)
          return json(200,generic);
        const unsubToken=randToken(32);
        await store.update('newsletter_subscribers',row.id,{
          unsubscribe_token_hash:sha256(unsubToken),
          token_expires_at:new Date(nowFn()+48*3600_000).toISOString()});
        try{ const extra=await nlSend(email,'unsubscribe',unsubToken);
          return json(200,{...generic,...extra}); }
        catch{ return err(503,'Confirmation email could not be sent. Try again later, or email mhkh3200@gmail.com.'); }
      }
      if(method==='POST'&&path==='/api/reports'){
        if(await throttled(req,'report',10,3600_000)) return err(429,'too many reports');
        const v=await store.get('vendors',Number(body.vendor_id));
        const types=['wrong_phone','closed','moved','wrong_price','wrong_info','other'];
        if(!v||!isPublicVendor(v)||!types.includes(body.type)||str(body.message,1000).length<5) return err(400,'public vendor, report type and a message of 5+ characters required');
        if(body.menu_item_id){ const mi=await store.get('menu_items',Number(body.menu_item_id));
          if(!mi||Number(mi.vendor_id)!==Number(v.id)) return err(400,'menu item does not belong to this vendor'); }
        const row=await store.insert('listing_reports',{vendor_id:v.id,menu_item_id:intIn(body.menu_item_id,1,2147483647),
          reporter_id:auth?.user.id||null,type:body.type,message:str(body.message,1000),status:'pending'});
        await notify('admin',null,'listing_report','Listing report: '+v.name,body.type,'#/admin?tab=reports');
        if(v.manager_id) await notify('manager',v.manager_id,'listing_report','A customer reported your listing',body.type,'#/manager?tab=reports');
        return json(201,{id:Number(row.id)});
      }

      // ---------- WhatsApp order intents (Zaiqa only) ----------
      if(method==='POST'&&path==='/api/order-intents'){
        if(!ORDERING) return err(410,'This is a directory only — contact the vendor by phone/WhatsApp. No orders are taken here.');
        if(auth&&auth.user.role!=='customer') return err(403,'Orders are for guest/customer accounts. Sign out or use a customer account to order.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        if(await throttled(req,'order_intent',20,3600_000)) return err(429,'too many order attempts, try later');
        const v=await store.get('vendors',Number(body.vendor_id));
        if(!v||!isPublicVendor(v)) return err(404,'vendor not found');
        if(Number(v.is_demo)) return err(409,'Sample listing — ordering is off.');
        const name=str(body.customer_name,100),phone=normalizePhonePK(body.customer_phone),
          address=str(body.delivery_address,500),instructions=str(body.instructions,500);
        const orderType=['delivery','pickup'].includes(body.order_type)?body.order_type:'delivery';
        if(!name||!isPhonePK(phone)||(orderType==='delivery'&&address.length<10)) return err(400,'name, valid Pakistani mobile (03xxxxxxxxx) and full delivery address required for delivery');
        // Idempotency: a double-tap / retry with the same client request
        // id returns the already-recorded order instead of creating a
        // second one. Scoped by vendor+phone so ids cannot be replayed
        // against someone else's order. Checked before open/items state
        // so a retry after closing still returns the original.
        const clientReqRaw=body.client_request_id===undefined||body.client_request_id===null?'':String(body.client_request_id);
        if(clientReqRaw&&!/^[A-Za-z0-9_-]{8,80}$/.test(clientReqRaw)) return err(400,'client_request_id invalid');
        const clientReqKey=clientReqRaw?sha256(v.id+'|'+phone+'|'+clientReqRaw):null;
        const orderReply=(row,trackingCode,duplicate)=>{
          let lines=[]; try{lines=JSON.parse(row.items_json||'[]')}catch{}
          const msg=[`Assalam o Alaikum ${v.name}, Zaiqa WhatsApp ticket ZQ-${row.id} — I want to order:`,
            ...lines.map(l=>`- ${l.name} x${l.qty} = PKR ${l.line_total_pkr}`),
            `Items: PKR ${Number(row.items_total_pkr)}`,`Delivery fee: PKR ${Number(row.delivery_fee_pkr)}`,`Grand total: PKR ${Number(row.grand_total_pkr)}`,
            `Payment: ${row.payment_method}${row.payment_method==='Cash on Delivery'?'':' (manual payment — vendor will confirm details; no online payment taken)'}`,
            `Name: ${row.customer_name}`,`Phone: ${row.customer_phone}`,`Address: ${row.delivery_address}`,
            row.instructions?`Instructions: ${row.instructions}`:'',`Order ref: ZQ-${row.id}`,`Zaiqa commission: Rs 0 (direct order)`].filter(Boolean).join('\n');
          const wa=isPhonePK(v.delivery_phone)
            ?`https://wa.me/92${normalizePhonePK(v.delivery_phone).slice(1)}?text=${encodeURIComponent(msg)}`:null;
          return {id:Number(row.id),reference:'ZQ-'+row.id,tracking_code:trackingCode,
            status:row.status,status_label:ORDER_STATUS_LABELS[row.status]||row.status,
            duplicate:!!duplicate,
            items_total_pkr:Number(row.items_total_pkr),delivery_fee_pkr:Number(row.delivery_fee_pkr),
            grand_total_pkr:Number(row.grand_total_pkr),whatsapp_url:wa,message:msg,
            note:duplicate
              ?'This order was already recorded — no second order was created. It is not confirmed until the restaurant replies on WhatsApp. Use the tracking code from your first attempt.'
              :'Order recorded — not confirmed yet. Open WhatsApp and press Send; the restaurant confirms availability, price and delivery there. Keep your reference and tracking code to check status.'};
        };
        if(clientReqKey){
          const existing=await store.find('order_intents',{client_request_id:clientReqKey});
          if(existing) return json(200,orderReply(existing,null,true));
        }
        if(orderType==='delivery'&&!Number(v.delivery_enabled)) return err(409,'This vendor has delivery disabled — choose pickup.');
        if(!isPhonePK(v.delivery_phone)) return err(409,'This vendor has no WhatsApp number listed yet — please call the restaurant.');
        const pub=await vendorPublic(v);
        if(!pub.open_now) return err(409,'Vendor is closed right now (Pakistan time).');
        const methodPay=str(body.payment_method,50)||'Cash on Delivery';
        if(!pub.payment_methods.includes(methodPay)) return err(400,'payment method not offered by this vendor');
        if(!Array.isArray(body.items)||!body.items.length||body.items.length>50) return err(400,'items required');
        const merged=new Map();
        for(const it of body.items){
          if(!it||typeof it!=='object') return err(400,'each item needs menu_item_id and qty');
          const q0=intIn(it.qty,1,50); if(!q0) return err(400,'quantity must be 1-50');
          merged.set(Number(it.menu_item_id),(merged.get(Number(it.menu_item_id))||0)+q0);
        }
        if([...merged.values()].reduce((a,b)=>a+b,0)>100) return err(400,'order is too large — please call the restaurant for bulk orders');
        const menuRows=store.listIn
          ?await store.listIn('menu_items','id',[...merged.keys()],{limit:100})
          :await Promise.all([...merged.keys()].map(id=>store.get('menu_items',id)));
        const menuById=new Map(menuRows.filter(Boolean).map(m=>[Number(m.id),m]));
        const lines=[]; let itemsTotal=0;
        for(const [mid,qty] of merged){ const it={menu_item_id:mid,qty};
          if(qty>50) return err(400,'quantity must be 1-50 per dish');
          const item=menuById.get(Number(it.menu_item_id));
          if(!item||Number(item.vendor_id)!==Number(v.id)) return err(400,'menu item does not belong to this vendor');
          if(!Number(item.available)) return err(409,item.name+' is unavailable');
          const lineTotal=Number(item.price_pkr)*qty; itemsTotal+=lineTotal;
          lines.push({menu_item_id:Number(item.id),name:item.name,price_pkr:Number(item.price_pkr),qty,line_total_pkr:lineTotal});
        }
        if(itemsTotal<Number(v.min_order_pkr||0)) return err(409,`Minimum order is PKR ${Number(v.min_order_pkr)} (your items: PKR ${itemsTotal}).`);
        const fee=orderType==='pickup'?0:Number(v.delivery_fee_pkr||0), grand=itemsTotal+fee;
        const trackingCode=randToken(6).toUpperCase();
        let row;
        try{
          // One transaction: lock the vendor + dishes (id order, so two
          // orders cannot deadlock each other), re-validate that nothing
          // changed since the checks above (closed / suspended / dish
          // made unavailable / price edited), then insert. A concurrent
          // change now yields an honest 409 instead of an order recorded
          // against stale state. Notifications stay AFTER commit: a
          // failed notify insert inside the transaction would poison it.
          row=await tx(async(st)=>{
            const fresh=st.getForUpdate?await st.getForUpdate('vendors',v.id):await st.get('vendors',v.id);
            if(!fresh||!isPublicVendor(fresh)||Number(fresh.is_demo)
              ||(orderType==='delivery'&&!Number(fresh.delivery_enabled))||!isPhonePK(fresh.delivery_phone))
              throw Object.assign(new Error('This restaurant just became unavailable — please refresh and try again.'),{status:409});
            const hours=await st.list('vendor_hours',{vendor_id:v.id},{order:'day_of_week ASC',limit:14});
            if(!Number(fresh.open)||!openNowInfo(hours,nowFn()).open_now)
              throw Object.assign(new Error('Vendor is closed right now (Pakistan time).'),{status:409});
            for(const line of lines.slice().sort((a,b)=>a.menu_item_id-b.menu_item_id)){
              const item=st.getForUpdate?await st.getForUpdate('menu_items',line.menu_item_id)
                :await st.get('menu_items',line.menu_item_id);
              if(!item||Number(item.vendor_id)!==Number(v.id)||!Number(item.available)
                ||Number(item.price_pkr)!==line.price_pkr)
                throw Object.assign(new Error(line.name+' just changed — please refresh the menu and try again.'),{status:409});
            }
            return st.insert('order_intents',{vendor_id:v.id,customer_id:auth?.user.role==='customer'?auth.user.id:null,customer_name:name,customer_phone:phone,
              delivery_address:orderType==='pickup'?'Pickup from restaurant':address,instructions:(orderType==='pickup'?'PICKUP. ':'')+instructions,payment_method:methodPay,items_json:JSON.stringify(lines),
              items_total_pkr:itemsTotal,delivery_fee_pkr:fee,grand_total_pkr:grand,status:'sent_to_whatsapp',
              client_request_id:clientReqKey,
              tracking_token_hash:sha256(trackingCode),status_updated_at:new Date(nowFn()).toISOString()});
          });
        }catch(e){
          // Concurrent double-submit: unique client_request_id lost the
          // race — return the winner instead of a 500/second order.
          if(clientReqKey&&e&&e.code==='23505'){
            const existing=await store.find('order_intents',{client_request_id:clientReqKey});
            if(existing) return json(200,orderReply(existing,null,true));
          }
          throw e;
        }
        if(v.manager_id) await notify('manager',v.manager_id,'order_intent','New order ZQ-'+row.id,`PKR ${grand} from ${name}`,'#/manager?tab=orders&order='+row.id);
        await notifyStaff(v,'order_intent','New order ZQ-'+row.id,`PKR ${grand} from ${name}`,'#/manager?tab=orders&order='+row.id);
        await notify('admin',null,'order_intent','Order ZQ-'+row.id+' at '+v.name,`PKR ${grand}`,'#/admin?tab=orders&order='+row.id);
        if(auth?.user.role==='customer') await notify('customer',auth.user.id,'order_placed','Order ZQ-'+row.id+' recorded','Send it on WhatsApp to confirm — '+v.name,'#/account?order='+row.id);
        return json(201,orderReply(row,trackingCode,false));
      }

      if(method==='POST'&&path==='/api/order-track'){
        // Public tracking (v1.4.52): reference + private tracking code
        // ONLY. No phone/personal detail is asked, and the reply is
        // status-only (reference, restaurant, status, updated time) —
        // never name, phone, address, items, total or payment. Full
        // private details live in signed-in Profile -> My orders,
        // scoped to the owning customer. Legacy orders without a
        // tracking-code hash cannot be tracked publicly at all.
        if(await throttled(req,'order_track',20,3600_000)) return err(429,'too many tracking attempts, try later');
        const ref=str(body.reference,30).toUpperCase().replace(/^ZQ-/,'');
        const oid=intIn(ref,1,2147483647);
        const o=oid?await store.get('order_intents',oid):null;
        const codeOk=o&&o.tracking_token_hash&&safeEqual(sha256(String(body.tracking_code||'').trim().toUpperCase()),o.tracking_token_hash);
        if(!o||!codeOk)
          return err(404,'Order not found — check the reference and tracking code.');
        const v=await store.get('vendors',o.vendor_id);
        return json(200,{reference:'ZQ-'+o.id,vendor_name:v?.name||'Restaurant',status:o.status,status_label:ORDER_STATUS_LABELS[o.status]||o.status,
          status_updated_at:o.status_updated_at||o.created_at});
      }
      // ---------- auth ----------
      if(method==='POST'&&(path==='/api/auth/register-customer'||path==='/api/auth/register-manager')){
        const role=path.endsWith('manager')?'manager':'customer';
        if(role==='manager'&&!MANAGER_SELF_REGISTER)
          return err(410,'Restaurant registration is paused right now.');
        if(await throttled(req,'register',10,3600_000)) return err(429,'too many registrations from this connection');
        const name=str(body.name,100),email=str(body.email,200).toLowerCase(),pw=String(body.password||'');
        if(!name||!isEmail(email)||!validPw(pw)) return err(400,'name, valid email and password (8-128 chars) required');
        if(body.phone) return err(400,'Please register with your email.');
        // Admin can NEVER self-register: owner email only signs in.
        if(email&&email===adminEmail()) return err(409,'That email already has an account. Sign in instead.');
        // Existence checked BEFORE any email is sent (mail-bomb / quota guard).
        const existingUser=await store.find('users',{email});
        if(existingUser){
          if(Number(existingUser.setup_pending))
            return err(409,'That email was invited by Zaiqa or your manager — activate your setup code below instead of registering again. Code expired? Request a new setup code.');
          if(!Number(existingUser.verified))
            return err(409,'An unverified account with this email already exists. Enter the code we emailed in the verify form below, or request a new code.');
          return err(409,'An account with this email already exists. Sign in instead.');
        }
        if(!emailReady()) return err(503,'Registration is paused right now — please try again later.');
        // Manager registration data must include the authentic food
        // certificate (type + number + authority + expiry + file).
        // It starts pending; admin verification unlocks plan purchase.
        let cp=null;
        if(role==='manager'){ cp=certPayload(body,true); if(cp.error) return err(400,cp.error); }
        const salt=randToken(16);
        const user=await store.insert('users',{name,email,phone:null,contact_type:'email',role,
          password_hash:hashPassword(pw,salt),salt,verified:0,setup_pending:0,status:'active'});
        let cert=null;
        try{
          if(cp) cert=await saveCertificate(user.id,null,cp);
          const code=await setCode(user,'verify');
          const extra=await deliverCode(email,code,'verification');
          if(role==='manager'){
            await notify('admin',null,'manager_registered','New restaurant owner registered',name+' <'+email+'>','#/admin?tab=managers');
            await notify('admin',null,'certificate','Food certificate to verify',name+' — '+cp.cert_type+' '+cp.certificate_number,'#/admin?tab=approvals');
          }
          return json(201,{id:Number(user.id),role,needs_verification:true,next:'verify-code',home:role==='manager'?'#/manager-pending':'#/account',...extra,
            certificate:cert?{id:Number(cert.id),status:'pending',can_buy_plan:false}:undefined,
            note:role==='manager'
              ?'Enter the code sent to your email. Your food certificate is pending admin verification: 1 Add restaurant, 2 Admin verifies certificate, 3 Choose plan and pay, 4 Admin approval — then your restaurant goes public.'
              :'Enter the code sent to your email to finish registration.'});
        }catch(e){
          // No half-registration: remove cert/upload/blob + account.
          try{ if(cert&&cert.file_path){ const up=await store.find('uploads',{key:cert.file_path});
            let blobs; try{ blobs=opts.blobStore?await opts.blobStore():null; }catch{ blobs=null; }
            if(blobs&&blobs.delete) await blobs.delete(cert.file_path).catch(()=>{});
            if(up) await store.remove('uploads',up.id); }
            if(cert) await store.remove('certificates',cert.id);
          }catch{}
          await store.remove('users',user.id).catch(()=>{});
          if(e&&e.status===503) return err(503,e.message);
          return err(503,'Verification email could not be sent, so no account was created. Try again later.'); }
      }
      if(method==='POST'&&path==='/api/auth/verify'){
        if(await throttled(req,'verify_code',20,3600_000)) return err(429,'too many code attempts, try later');
        const email=str(body.email,200).toLowerCase();
        const user=await store.find('users',{email});
        if(!user||user.status!=='active'||!VALID_ROLES.includes(user.role)) return err(400,'invalid code');
        // Invited accounts must set their own password via the setup
        // form; plain verify would create a session on an account whose
        // password nobody knows and burn the setup code.
        if(Number(user.setup_pending))
          return err(403,'This account was invited — activate it with the setup form (email + setup code + your new password) on the Register page, not the verify form.');
        if(Number(user.verified)) return err(400,'invalid or expired code');
        if(!await checkCode(user,'verify',body.code)) return err(400,'invalid or expired code');
        await store.update('users',user.id,{verified:1});
        const s=await issueSession(user,req);
        return json(200,{user:await publicUserWithCert({...user,verified:1}),csrf_token:s.csrf},{'Set-Cookie':s.cookie});
      }
      if(method==='POST'&&path==='/api/auth/request-code'){
        if(await throttled(req,'request_code',10,3600_000)) return err(429,'too many code requests');
        const email=str(body.email,200).toLowerCase();
        const user=await store.find('users',{email});
        const generic={ok:true,note:'If an unverified account exists for that email, a new code was sent. Wait a minute between requests.'};
        if(user&&!Number(user.verified)&&user.status==='active'){
          if(!emailReady()) return err(503,'Email codes are paused right now — please try again later.');
          // Per-account cooldown: resend spam must not mail-bomb the
          // account owner or keep invalidating their current code.
          // Codes live 10 minutes, so issue time = expiry - 600s.
          const expMs=user.verification_expires_at?new Date(user.verification_expires_at).getTime():0;
          if(expMs&&nowFn()-(expMs-600_000)<60_000) return json(200,generic);
          const code=await setCode(user,'verify');
          try{ const extra=await deliverCode(email,code,Number(user.setup_pending)?'setup':'verification');
            return json(200,{...generic,...extra}); }
          catch{ return err(503,'Code email could not be sent. Try again later.'); }
        }
        return json(200,generic);
      }
      if(method==='POST'&&path==='/api/auth/manager-setup'){
        if(await throttled(req,'manager_setup',20,3600_000)) return err(429,'too many setup attempts, try later');
        const email=str(body.email,200).toLowerCase(),pw=String(body.password||'');
        if(!validPw(pw)) return err(400,'password must be 8-128 chars');
        const user=await store.find('users',{email});
        if(!user||!['manager','staff','customer'].includes(user.role)||!Number(user.setup_pending)||user.status!=='active')
          return err(400,'invalid setup code');
        if(!await checkCode(user,'verify',body.code)) return err(400,'invalid or expired setup code — request a new setup code and try again');
        const salt=randToken(16);
        await store.update('users',user.id,{password_hash:hashPassword(pw,salt),salt,verified:1,setup_pending:0});
        return json(200,{ok:true,role:user.role,home:'#/login',next:'#/login',note:'Password set. Sign in now — you will land on your '+user.role+' home.'});
      }
      if(method==='POST'&&path==='/api/auth/admin-setup'){
        // One-time bootstrap: browser sets a generated ADMIN_SETUP_TOKEN
        // env (>=32 chars); Hashir enters token + his chosen password in
        // password fields (Secure Vault fill works, unlike Vercel text
        // env field). Hash stored in DB; setup permanently disabled after.
        if(await throttled(req,'admin_setup',10,3600_000)) return err(429,'too many setup attempts, try later');
        if(await adminSetupDone()) return err(410,'Admin setup is already complete and disabled. Sign in instead.');
        if(!isEmail(adminEmail())||!setupTokenOk()) return err(503,'Admin setup is not available right now.');
        const email=str(body.email,200).toLowerCase(),pw=String(body.password||'');
        if(email!==adminEmail()) return err(400,'Use the admin email address.');
        if(!validPw(pw)) return err(400,'Admin password must be 8-128 chars.');
        if(!safeEqual(sha256(String(body.token||'')),sha256(String(env.ADMIN_SETUP_TOKEN))))
          return err(401,'invalid setup token');
        const owner=await ensureOwner(); if(!owner) return err(503,'Admin setup is not available right now.');
        const salt=randToken(16);
        const updated=await store.update('users',owner.id,{name:env.ADMIN_NAME||owner.name||'Owner',
          password_hash:hashPassword(pw,salt),salt,verified:1,status:'active',
          login_code_hash:null,login_code_expires_at:null,reset_token_hash:null,reset_expires_at:null});
        await store.insert('app_settings',{key:'admin_setup_done',value:new Date(nowFn()).toISOString()});
        await store.removeWhere('sessions',{user_id:owner.id});
        await audit(updated,'admin_setup_completed','user',owner.id);
        const sess=await issueSession(updated,req);
        return json(200,{ok:true,user:publicUser(updated),csrf_token:sess.csrf,
          note:'Admin password set. Setup is now disabled.'},{'Set-Cookie':sess.cookie});
      }
      if(method==='POST'&&path==='/api/auth/login'){
        if(await throttled(req,'login',30,900_000)) return err(429,'too many sign-in attempts, wait 15 minutes');
        await ensureOwner();
        const email=str(body.email,200).toLowerCase();
        const user=await store.find('users',{email});
        const pwIn=String(body.password||'');
        let pwOk=pwIn.length<=128&&!!user&&safeEqual(hashPassword(pwIn,user.salt),user.password_hash);
        if(!pwOk&&user&&user.role==='owner'&&email===adminEmail()&&!(await adminSetupDone())
          &&String(env.ADMIN_PASSWORD||'').length>=12&&safeEqual(pwIn,String(env.ADMIN_PASSWORD))) pwOk=true;
        if(!user) hashPassword(pwIn.slice(0,128),'zaiqa-dummy-salt'); // same work, no timing leak
        if(!user||!pwOk) return err(401,'invalid email or password');
        if(user.status!=='active'||!VALID_ROLES.includes(user.role)) return err(403,'account suspended');
        if(!Number(user.verified)) return err(403,Number(user.setup_pending)
          ?'activate your setup code first — Register page, setup form (email + setup code + new password). Code expired? Request a new setup code there.'
          :'email not verified yet — enter the code we emailed, or request a new code below');
        // OTP when email delivery exists; until Brevo is set, password-only
        // sign-in (otherwise no dashboard could ever open). Setup/admin-
        // created accounts are verified by the owner who created them.
        const needsOtp=emailReady()&&(OTP_ALL_ROLES||['owner','manager','staff'].includes(user.role));
        if(needsOtp){
          // Resend cooldown: a code issued <60s ago stays valid and
          // is NOT replaced/emailed again (double-tap and resend
          // spam must not invalidate the code in the inbox or
          // mail-bomb the account owner). After 60s a fresh code
          // replaces the old one, which then stops working.
          const expMs=user.login_code_expires_at?new Date(user.login_code_expires_at).getTime():0;
          const issuedAgoMs=expMs?nowFn()-(expMs-600_000):Infinity;
          if(user.login_code_hash&&expMs>nowFn()&&issuedAgoMs<60_000)
            return json(200,{needs_login_code:true,email,resend_cooldown:true,
              retry_after_seconds:Math.max(1,Math.ceil((60_000-issuedAgoMs)/1000)),
              code_expires_in_seconds:Math.max(1,Math.floor((expMs-nowFn())/1000)),
              note:'A login code was already sent to your email — enter that code. You can request a new one in a minute.'});
          const code=await setCode(user,'login');
          try{ const extra=await deliverCode(email,code,'login');
            return json(200,{needs_login_code:true,email,code_expires_in_seconds:600,resend_after_seconds:60,...extra,note:'Enter the code sent to your email.'});
          }catch{ return err(503,'Login code email could not be sent. Try again later.'); }
        }
        const s=await issueSession(user,req);
        return json(200,{user:await publicUserWithCert(user),csrf_token:s.csrf},{'Set-Cookie':s.cookie});
      }
      if(method==='POST'&&path==='/api/auth/login-verify'){
        if(await throttled(req,'login_verify',20,900_000)) return err(429,'too many code attempts, wait 15 minutes');
        const email=str(body.email,200).toLowerCase();
        const user=await store.find('users',{email});
        if(!user||user.status!=='active'||!Number(user.verified)||Number(user.setup_pending)
          ||!VALID_ROLES.includes(user.role)) return err(400,'invalid code');
        if(!await checkCode(user,'login',body.code)) return err(400,'invalid or expired code');
        const s=await issueSession(user,req);
        return json(200,{user:await publicUserWithCert(user),csrf_token:s.csrf},{'Set-Cookie':s.cookie});
      }
      if(method==='GET'&&path==='/api/auth/me')
        return json(200,{user:auth?await publicUserWithCert(auth.user):null,csrf_token:auth?auth.session.csrf_token:null});
      if(method==='POST'&&path==='/api/auth/logout'){
        // Idempotent and CSRF-exempt (see authExempt): a stale form
        // token or an already-expired/suspended session must never
        // trap the browser in a signed-in loop. The presented token
        // is revoked server-side and the cookie always cleared.
        await revokePresentedSession(req);
        return json(200,{ok:true,home:'#/'},{'Set-Cookie':clearSessionCookie(req)});
      }
      if(method==='POST'&&path==='/api/auth/forgot-password'){
        if(await throttled(req,'forgot_password',5,3600_000)) return err(429,'too many reset requests, try again later');
        const email=str(body.email,200).toLowerCase();
        if(!isEmail(email)) return err(400,'valid email required');
        if(!emailReady()) return err(503,'Password reset is paused right now — please try again later.');
        const user=await store.find('users',{email});
        const generic={ok:true,note:'If an account exists for that email, a password reset link was sent. It expires in 30 minutes.'};
        if(!user||user.status!=='active'||!Number(user.verified)) return json(200,generic);
        // Per-account cooldown: a reset link issued <60s ago stays
        // valid; resubmits neither mail-bomb nor invalidate it.
        const resetExpMs=user.reset_expires_at?new Date(user.reset_expires_at).getTime():0;
        if(user.reset_token_hash&&resetExpMs>nowFn()&&nowFn()-(resetExpMs-1800_000)<60_000)
          return json(200,generic);
        const token=randToken(32);
        await store.update('users',user.id,{reset_token_hash:sha256(token),
          reset_expires_at:new Date(nowFn()+1800_000).toISOString(),reset_attempts:0});
        const base=String(env.APP_URL||env.PUBLIC_URL||'https://zaiqa-vercel.vercel.app').replace(/\/$/,'');
        const link=`${base}/#/reset-password?email=${encodeURIComponent(email)}&token=${token}`;
        try{
          if(localDevCodes) return json(200,{...generic,dev_token:token,dev_link:link});
          await sendEmail(email,'Reset your Zaiqa password',
            `Reset your Zaiqa password using this link (expires in 30 minutes):\n${link}\n\nIf you did not request it, ignore this email — your password stays unchanged.`);
          return json(200,generic);
        }catch{ await store.update('users',user.id,{reset_token_hash:null,reset_expires_at:null});
          return err(503,'Reset email could not be sent. Try again later.'); }
      }
      if(method==='POST'&&path==='/api/auth/reset-password'){
        if(await throttled(req,'reset_password',10,3600_000)) return err(429,'too many reset attempts, try again later');
        const email=str(body.email,200).toLowerCase(),token=String(body.token||''),pw=String(body.new_password||body.password||'');
        if(!validPw(pw)) return err(400,'new password must be 8-128 chars');
        const user=isEmail(email)?await store.find('users',{email}):null;
        const fail=async()=>{ if(user&&user.reset_token_hash){ const a=Number(user.reset_attempts||0)+1;
            await store.update('users',user.id,{reset_attempts:a,...(a>=5?{reset_token_hash:null,reset_expires_at:null}:{})}); }
          return err(400,'invalid or expired reset link — request a new one'); };
        if(!user||user.status!=='active'||!user.reset_token_hash||!user.reset_expires_at
          ||new Date(user.reset_expires_at).getTime()<=nowFn()||Number(user.reset_attempts||0)>=5) return fail();
        if(!safeEqual(sha256(token),user.reset_token_hash)) return fail();
        const salt=randToken(16);
        await store.update('users',user.id,{password_hash:hashPassword(pw,salt),salt,verified:1,
          reset_token_hash:null,reset_expires_at:null,reset_attempts:0,
          login_code_hash:null,login_code_expires_at:null});
        await store.removeWhere('sessions',{user_id:user.id});
        await audit(user,'password_reset','user',user.id);
        return json(200,{ok:true,note:'Password reset. Sign in with your new password.'});
      }
      if(method==='POST'&&path==='/api/auth/change-password'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        if(await throttled(req,'change_password',10,3600_000)) return err(429,'too many attempts, try later');
        const cur=String(body.current_password||''),next=String(body.new_password||'');
        if(!validPw(next)) return err(400,'new password must be 8-128 chars');
        if(!safeEqual(hashPassword(cur,auth.user.salt),auth.user.password_hash)) return err(401,'current password is wrong');
        const salt=randToken(16);
        await store.update('users',auth.user.id,{password_hash:hashPassword(next,salt),salt});
        await store.removeWhere('sessions',{user_id:auth.user.id});
        const s=await issueSession(auth.user,req);
        return json(200,{ok:true,csrf_token:s.csrf},{'Set-Cookie':s.cookie});
      }

      if(method==='POST'&&path==='/api/auth/delete-account'){
        // Store requirement (Play/App Store): in-app account deletion for
        // every self-registered/created role. Password + typed DELETE
        // (CSRF enforced above; NOT auth-exempt). Managers can self-delete
        // too: their listings are unassigned to the owner and taken
        // offline (never destroyed, never left public without a manager,
        // staff access removed) and their payments/certificates/uploads
        // are deleted with the account. Only the owner is refused: it is
        // env-bootstrapped, so in-app deletion would just recreate it.
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        if(await throttled(req,'delete_account',5,3600_000)) return err(429,'too many attempts, try later');
        if(auth.user.role==='owner') return err(409,'The owner account cannot be deleted in the app. It is controlled by server configuration.');
        if(String(body.confirm||'')!=='DELETE') return err(400,'Type DELETE to confirm account deletion.');
        if(!safeEqual(hashPassword(String(body.password||''),auth.user.salt),auth.user.password_hash))
          return err(401,'password is wrong — account not deleted');
        const uid=auth.user.id, email=auth.user.email, role=auth.user.role;
        // Contact/newsletter rows are keyed by email, not account id.
        if(email){
          await store.removeWhere('contact_messages',{email});
          await store.removeWhere('newsletter_subscribers',{email});
        }
        const gone=await deleteUserCascade(auth.user);
        // Audit the deletion without keeping who it was.
        await audit(null,'account_deleted','user',null,
          'role='+role+' listings_unassigned='+gone.listings_unassigned);
        if(role==='manager'&&gone.listings_unassigned)
          await notify('admin',null,'manager_deleted',
            'Manager account deleted — listing(s) unassigned and offline',
            gone.listings_unassigned+' listing(s) need a new manager or closure.','#/admin?tab=vendors');
        const managerNote=role==='manager'
          ? ' Your listing(s) were unassigned and taken offline (not deleted, not public) for the Zaiqa owner to reassign or close, staff access to them was removed, and your payments, certificates and uploads were deleted. Email mhkh3200@gmail.com to ask for a listing record to be removed.'
          : '';
        return json(200,{ok:true,deleted:true,role,
          listings_unassigned:gone.listings_unassigned,listings_offline:gone.listings_offline,
          note:'Your account and linked personal data are deleted and all sessions revoked.'+managerNote+' Guest order records are not linked to accounts and signed-in order records are not auto-deleted (link removed); contact us with your order reference and phone number to request their deletion. WhatsApp messages already sent to a restaurant cannot be recalled by Zaiqa.'},
          {'Set-Cookie':clearSessionCookie(req)});
      }

      if(method==='GET'&&path==='/api/account/orders'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        if(auth.user.role!=='customer') return err(403,'customer account required',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        const rows=await store.list('order_intents',{customer_id:auth.user.id},{order:'id DESC',limit:100});
        const out=[];
        for(const r of rows){ const v=await store.get('vendors',r.vendor_id);
          let items=[]; try{items=JSON.parse(r.items_json||'[]')}catch{}
          const reviewed=(await store.list('reviews',{order_id:r.id},{limit:10})).some(x=>x.status!=='deleted');
          out.push({id:Number(r.id),reference:'ZQ-'+r.id,vendor_id:Number(r.vendor_id),vendor_name:v?.name||'Restaurant',
            items,grand_total_pkr:Number(r.grand_total_pkr),payment_method:r.payment_method,status:r.status,status_label:ORDER_STATUS_LABELS[r.status]||r.status,
            created_at:r.created_at,status_updated_at:r.status_updated_at||r.created_at,
            can_review:r.status==='delivered'&&!reviewed}); }
        return json(200,{orders:out});
      }
      if(method==='PATCH'&&path==='/api/auth/profile'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        const patch={};
        if(body.name!==undefined){ const name=str(body.name,100); if(name.length<2) return err(400,'name required'); patch.name=name; }
        if(body.phone!==undefined){ const phone=normalizeContactPhone(body.phone);
          if(phone===null) return err(400,'Enter a valid contact number: Pakistani mobile 03xxxxxxxxx or international +923001234567.');
          if(phone){ const other=await store.find('users',{phone});
            if(other&&Number(other.id)!==Number(auth.user.id)) return err(409,'That contact number is already used by another account.'); }
          patch.phone=phone||null; }
        if(body.theme_preference!==undefined){ if(!['dark','light','system'].includes(body.theme_preference)) return err(400,'theme must be dark, light or system'); patch.theme_preference=body.theme_preference; }
        if(body.location_enabled!==undefined){ const b=boolIn(body.location_enabled); if(b===null) return err(400,'location_enabled must be true or false'); patch.location_enabled=b; }
        if(body.notifications_enabled!==undefined){ const b=boolIn(body.notifications_enabled); if(b===null) return err(400,'notifications_enabled must be true or false'); patch.notifications_enabled=b; }
        if(body.language_preference!==undefined){ if(!['en','ur'].includes(body.language_preference)) return err(400,'language must be en or ur'); patch.language_preference=body.language_preference; }
        if(body.ai_enabled!==undefined){ const b=boolIn(body.ai_enabled); if(b===null) return err(400,'ai_enabled must be true or false'); patch.ai_enabled=b; }
        if(!Object.keys(patch).length) return err(400,'nothing to save');
        const u=await store.update('users',auth.user.id,patch);
        return json(200,{ok:true,user:await publicUserWithCert(u)});
      }
      // ---------- saved / reviews / notifications ----------
      if(method==='GET'&&path==='/api/saved'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        if(auth.user.role!=='customer') return err(403,'Saved places are for customer accounts.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        const rows=await store.list('saved_vendors',{user_id:auth.user.id},{limit:500});
        const vs=store.listIn?await store.listIn('vendors','id',rows.map(r=>r.vendor_id),{limit:500})
          :await Promise.all(rows.map(r=>store.get('vendors',r.vendor_id)));
        const byId=new Map(vs.filter(Boolean).map(v=>[Number(v.id),v]));
        const ordered=rows.map(r=>byId.get(Number(r.vendor_id))).filter(v=>v&&isPublicVendor(v));
        return json(200,{vendors:await vendorsPublic(ordered)});
      }
      const savedMatch=/^\/api\/saved\/(\d+)$/.exec(path);
      if((savedMatch||path==='/api/saved')&&(method==='POST'||method==='DELETE')){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        if(auth.user.role!=='customer') return err(403,'Saved places are for customer accounts.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        const vid=savedMatch?Number(savedMatch[1]):Number(body.vendor_id);
        if(!vid) return err(400,'vendor_id required');
        if(method==='POST'){ const sv=await store.get('vendors',vid); if(!sv||!isPublicVendor(sv)) return err(404,'vendor not found');
          if(!await store.find('saved_vendors',{user_id:auth.user.id,vendor_id:vid}))
          await store.insert('saved_vendors',{user_id:auth.user.id,vendor_id:vid}); }
        else await store.removeWhere('saved_vendors',{user_id:auth.user.id,vendor_id:vid});
        return json(200,{ok:true});
      }
      if(method==='POST'&&path==='/api/reviews'){
        if(!auth) return err(401,'sign in to review',{code:'sign_in_required',home:'#/login'});
        if(auth.user.role!=='customer') return err(403,'Reviews are for customer accounts only.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        if(await throttled(req,'review',10,3600_000)) return err(429,'too many reviews');
        const v=await store.get('vendors',Number(body.vendor_id));
        if(!v||!isPublicVendor(v)) return err(404,'vendor not found');
        if(Number(v.is_demo)) return err(409,'SAMPLE listings cannot be reviewed.');
        const scores={}; for(const k of ['food','hygiene','value_rating','overall']){
          scores[k]=intIn(body[k],1,5); if(!scores[k]) return err(400,k+' must be 1-5'); }
        const comment=str(body.comment,1000); if(comment.length<10) return err(400,'comment must be 10+ characters');
        const deliveryScore=body.delivery===undefined||body.delivery===null||body.delivery===''?null:intIn(body.delivery,1,5);
        if(body.delivery!==undefined&&body.delivery!==null&&body.delivery!==''&&!deliveryScore) return err(400,'delivery must be 1-5');
        const orderId=intIn(body.order_id,1,2147483647);
        if(!orderId) return err(409,'Reviews are for delivered orders — place an order, wait until it is marked delivered, then review it from My orders.');
        const order=await store.get('order_intents',orderId);
        if(!order||Number(order.customer_id)!==Number(auth.user.id)||Number(order.vendor_id)!==Number(v.id))
          return err(403,'That order does not belong to your account at this restaurant.');
        if(order.status!=='delivered') return err(409,'You can review after this order is marked delivered (current status: '+order.status+').');
        if((await store.list('reviews',{order_id:order.id},{limit:10})).length>0)
          return err(409,'You already reviewed this order.');
        let photoUrl='',photoStatus='none';
        const photoKey=str(body.photo_key,300), photoIn=str(body.photo_url,500);
        if(photoKey||photoIn){
          const key=photoKey||decodeURIComponent(photoIn.split('key=')[1]||'');
          const up=key?await store.find('uploads',{key}):null;
          if(!up||up.kind!=='review'||Number(up.owner_id)!==Number(auth.user.id))
            return err(400,'food photo upload not found — upload the photo first');
          photoUrl='/api/uploads?key='+encodeURIComponent(key); photoStatus='pending';
        }
        const row=await store.insert('reviews',{vendor_id:v.id,customer_id:auth.user.id,...scores,
          delivery:deliveryScore,comment,status:'active',flag_score:0,order_id:order.id,verified_order:1,photo_url:photoUrl,photo_status:photoStatus});
        if(v.manager_id) await notify('manager',v.manager_id,'review','New review for '+v.name,comment.slice(0,120),'#/manager?tab=reviews&review='+row.id);
        await notify('customer',auth.user.id,'review_posted','Your review for '+v.name+' is live',photoStatus==='pending'?'Your food photo shows after Zaiqa checks it.':comment.slice(0,120),'#/vendor/'+v.id+'?review='+row.id);
        return json(201,{id:Number(row.id),verified_order:true,photo_status:photoStatus,note:photoStatus==='pending'?'Review saved. Your food photo shows after Zaiqa checks it.':'Review saved.'});
      }
      // Review reply: the restaurant manager (own listing) or Zaiqa
      // admin replies to a customer comment; the customer is notified
      // and the reply shows under their review on the restaurant page.
      const replyMatch=/^\/api\/reviews\/(\d+)\/reply$/.exec(path);
      if(method==='POST'&&replyMatch){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        if(!['owner','manager'].includes(auth.user.role)) return err(403,'Only the restaurant or Zaiqa can reply to a review.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        const r=await store.get('reviews',Number(replyMatch[1]));
        if(!r||r.status==='deleted') return err(404,'review not found');
        const v=await store.get('vendors',r.vendor_id);
        if(auth.user.role==='manager'&&(!v||Number(v.manager_id)!==Number(auth.user.id)))
          return err(404,'review not found');
        const reply=str(body.reply,1000);
        if(reply.length<2) return err(400,'reply is required');
        const field=auth.user.role==='owner'?'admin_reply':'manager_reply';
        await store.update('reviews',r.id,{[field]:reply});
        if(r.customer_id) await notify('customer',r.customer_id,'review_reply',
          (auth.user.role==='owner'?'Zaiqa replied to your review':(v?v.name:'The restaurant')+' replied to your review'),
          reply.slice(0,160),'#/vendor/'+r.vendor_id+'?review='+r.id);
        await audit(auth.user,'review_reply','review',r.id,auth.user.role);
        return json(200,{ok:true,id:Number(r.id),[field]:reply});
      }
      const flagMatch=/^\/api\/reviews\/(\d+)\/flag$/.exec(path);
      if(method==='POST'&&flagMatch){
        if(!auth) return err(401,'sign in to report a review',{code:'sign_in_required',home:'#/login'});
        if(await throttled(req,'flag',10,3600_000)) return err(429,'too many flags');
        const r=await store.get('reviews',Number(flagMatch[1]));
        if(!r||r.status==='deleted') return err(404,'review not found');
        if(r.status==='flagged') return err(409,'This review is already hidden while Zaiqa checks it.');
        if(Number(r.customer_id)===Number(auth.user.id)) return err(409,'You cannot report your own review.');
        if(await store.find('review_flags',{review_id:r.id,reporter_id:auth.user.id}))
          return err(409,'You already reported this review.');
        await store.insert('review_flags',{review_id:r.id,reporter_id:auth.user.id,reason:str(body.reason,300)});
        // One report must not hide a review (competitor/revenge flag):
        // it stays public until REVIEW_FLAG_THRESHOLD distinct signed-in
        // reporters flag it, then it hides pending admin restore/delete.
        const flagCount=await storeCount('review_flags',{review_id:r.id});
        const hide=flagCount>=REVIEW_FLAG_THRESHOLD;
        await store.update('reviews',r.id,{status:hide?'flagged':r.status,flag_score:flagCount});
        if(hide){ await notify('admin',null,'review_flag','Review hidden after '+flagCount+' reports','review '+r.id,'#/admin?tab=reviews&review='+r.id);
          if(r.customer_id) await notify('customer',r.customer_id,'review_hidden','Your review is hidden while Zaiqa checks it','Reports were received — Zaiqa will restore or remove it.','#/account');
          const rv=await store.get('vendors',r.vendor_id);
          if(rv&&rv.manager_id) await notify('manager',rv.manager_id,'review_hidden','A review for '+rv.name+' was hidden','Hidden after customer reports, pending Zaiqa check.','#/manager?tab=reviews&review='+r.id); }
        return json(200,{ok:true,hidden:hide,flag_count:flagCount,
          note:hide?'Thanks — this review is now hidden while Zaiqa checks it.'
                   :'Thanks — reported. It stays visible unless more customers report it or Zaiqa removes it.'});
      }
      if(method==='GET'&&path==='/api/notifications'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        const mineRows=await store.list('notifications',{user_id:auth.user.id},{order:'id DESC',limit:100});
        const adminRows=auth.user.role==='owner'
          ?(await store.list('notifications',{audience:'admin',user_id:null},{order:'id DESC',limit:100}))
          :[];
        const seen=new Set(); const mine=[...mineRows,...adminRows]
          .filter(n=>!seen.has(n.id)&&seen.add(n.id))
          .sort((a,b)=>Number(b.id)-Number(a.id)).slice(0,100);
        // True unread total, not just the latest-100 page: the badge
        // must stay honest past 100 unread (shown as 99+).
        let unread=await store.count('notifications',{user_id:auth.user.id,is_read:0});
        if(auth.user.role==='owner')
          unread+=await store.count('notifications',{audience:'admin',user_id:null,is_read:0});
        return json(200,{notifications:mine.map(n=>({id:Number(n.id),type:n.type,title:n.title,body:n.body,
          link:safeNotifLink(n.link),is_read:!!Number(n.is_read),created_at:n.created_at})),
          unread});
      }
      const notifReadOne=/^\/api\/notifications\/(\d+)\/read$/.exec(path);
      if(method==='POST'&&notifReadOne){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        const n=await store.get('notifications',Number(notifReadOne[1]));
        const mineN=n&&(Number(n.user_id)===Number(auth.user.id)
          ||(auth.user.role==='owner'&&n.audience==='admin'&&!n.user_id));
        if(!mineN) return err(404,'notification not found');
        if(!Number(n.is_read)) await store.update('notifications',n.id,{is_read:1});
        return json(200,{ok:true,id:Number(n.id),link:safeNotifLink(n.link)});
      }
      if(method==='POST'&&path==='/api/notifications/read'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        // One bulk UPDATE per audience, not one query per notification.
        if(store.updateAll){
          await store.updateAll('notifications',{user_id:auth.user.id,is_read:0},{is_read:1});
          if(auth.user.role==='owner')
            await store.updateAll('notifications',{audience:'admin',user_id:null,is_read:0},{is_read:1});
        } else {
          for(const n of await store.list('notifications',{user_id:auth.user.id,is_read:0},{limit:1000}))
            await store.update('notifications',n.id,{is_read:1});
          if(auth.user.role==='owner')
            for(const n of await store.list('notifications',{audience:'admin',user_id:null,is_read:0},{limit:1000}))
              await store.update('notifications',n.id,{is_read:1});
        }
        return json(200,{ok:true});
      }

      // ---------- uploads (Postgres blobs, private) ----------
      // Orphan control: an upload that is never attached (form
      // abandoned, dish deleted, photo replaced) must not sit in the
      // database forever. Referenced keys are collected from every
      // table that can point at an upload; unreferenced own uploads
      // older than 7 days are pruned opportunistically on new upload,
      // and owners can delete an unattached upload explicitly.
      const uploadKeyOf=(u)=>{ const x=String(u||'');
        if(x.startsWith('/api/uploads?key=')) { try{return decodeURIComponent(x.slice(17).split('&')[0]);}catch{return '';} }
        if(x.startsWith('/api/uploads/')) { try{return decodeURIComponent(x.slice(13));}catch{return '';} }
        return ''; };
      async function referencedUploadKeys(){
        const keys=new Set(); const add=(u)=>{ const k=uploadKeyOf(u); if(k) keys.add(k); };
        for(const v of await store.list('vendors',{},{all:true})){ add(v.primary_image_url); add(v.banner_url); }
        for(const m of await store.list('menu_items',{},{all:true})) add(m.image_url);
        for(const g of await store.list('gallery_items',{},{all:true})) add(g.url);
        for(const r of await store.list('reviews',{},{all:true})) add(r.photo_url);
        for(const pay of await store.list('payments',{},{all:true})) if(pay.proof_path) keys.add(pay.proof_path);
        for(const c of await store.list('certificates',{},{all:true})) if(c.file_path) keys.add(c.file_path);
        for(const q of await store.list('vendor_update_requests',{},{all:true})){
          try{ const f=JSON.parse(q.fields_json||'{}');
            add(f.primary_image_url); add(f.banner_url); }catch{} }
        return keys;
      }
      async function deleteUploadRow(up){
        let blobs; try{ blobs=opts.blobStore?await opts.blobStore():null; }catch{ blobs=null; }
        if(blobs&&blobs.delete) { try{ await blobs.delete(up.key); }catch{} }
        await store.remove('uploads',up.id).catch(()=>{});
      }
      async function pruneOwnOrphanUploads(ownerId){
        try{
          const mine=(await store.list('uploads',{owner_id:ownerId},{limit:1000}))
            .filter(u=>u.created_at&&new Date(u.created_at).getTime()<nowFn()-7*86400_000);
          if(!mine.length) return 0;
          const refs=await referencedUploadKeys(); let n=0;
          for(const up of mine){ if(n>=20) break;
            if(!refs.has(up.key)){ await deleteUploadRow(up); n++; } }
          return n;
        }catch{ return 0; }
      }
      async function cleanupReplacedUpload(oldUrl){
        const key=uploadKeyOf(oldUrl); if(!key) return;
        try{ const refs=await referencedUploadKeys();
          if(refs.has(key)) return;
          const up=await store.find('uploads',{key});
          if(up&&(auth.user.role==='owner'||Number(up.owner_id)===Number(auth.user.id)))
            await deleteUploadRow(up);
        }catch{}
      }
      if(method==='POST'&&path==='/api/uploads'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        if(await throttled(req,'upload',30,3600_000)) return err(429,'too many uploads, try later');
        const myRecent=(await store.list('uploads',{owner_id:auth.user.id},{order:'id DESC',limit:100}))
          .filter(u=>u.created_at&&new Date(u.created_at).getTime()>nowFn()-3600_000).length;
        if(myRecent>=30) return err(429,'Upload limit reached for this hour — try again later.');
        const kinds=['proof','certificate','gallery','menu','vendor','review'];
        if(!kinds.includes(body.kind)) return err(400,'kind must be one of '+kinds.join(', '));
        if(body.kind==='review'&&auth.user.role!=='customer')
          return err(403,'Food photos are uploaded by customer accounts with their review.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        if(body.kind!=='review'&&!['owner','manager','staff'].includes(auth.user.role))
          return err(403,'Only restaurant accounts can upload files.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        if(['proof','certificate'].includes(body.kind)&&auth.user.role==='staff')
          return err(403,'Staff cannot upload payment proofs or certificates.',{code:'wrong_role',role:auth.user.role,home:roleHome(auth.user.role)});
        const b64=String(body.content_base64||'').replace(/\s/g,'');
        if(!b64||b64.length>7_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)||b64.length%4===1)
          return err(400,'file missing, over 5MB, or not valid image data');
        const bytes=Buffer.from(b64,'base64');
        if(bytes.length>5_000_000) return err(413,'file over 5MB');
        const magic=(arr,off=0)=>arr.every((b,i)=>bytes[off+i]===b);
        let mime=null;
        if(magic([0x89,0x50,0x4e,0x47])) mime='image/png';
        else if(magic([0xff,0xd8,0xff])) mime='image/jpeg';
        else if(magic([0x25,0x50,0x44,0x46])) mime='application/pdf';
        else if(bytes.length>12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP') mime='image/webp';
        if(!mime) return err(400,'only PNG, JPEG, WebP or PDF files');
        if(['gallery','menu','vendor','review'].includes(body.kind)&&mime==='application/pdf')
          return err(400,'images only for gallery/menu/vendor');
        // Gallery/review photos are pending approval: private to
        // owner+admin until approved, never public-by-URL beforehand.
        const visibility=['proof','certificate'].includes(body.kind)?'private'
          :['gallery','review'].includes(body.kind)?'pending':'public';
        const key=`${body.kind}/${auth.user.id}/${randToken(16)}`;
        let blobs; try{ blobs=opts.blobStore?await opts.blobStore():null; }catch{ blobs=null; }
        if(!blobs) return err(503,'File storage is not available right now — please try again later.');
        await blobs.set(key,bytes,{metadata:{mime,kind:body.kind}});
        try{
          await store.insert('uploads',{key,owner_id:auth.user.id,kind:body.kind,mime,visibility,size_bytes:bytes.length});
        }catch(e){ // no orphan blob without its metadata row
          if(blobs.delete) { try{ await blobs.delete(key); }catch{} }
          throw e;
        }
        await pruneOwnOrphanUploads(auth.user.id);
        return json(201,{key,url:'/api/uploads?key='+encodeURIComponent(key),mime,visibility});
      }
      const uploadMatch=/^\/api\/uploads\/(.+)$/.exec(path);
      if(method==='GET'&&(uploadMatch||(path==='/api/uploads'&&url.searchParams.get('key')))){
        const key=uploadMatch?decodeURIComponent(uploadMatch[1]):url.searchParams.get('key');
        const meta=await store.find('uploads',{key});
        if(!meta) return err(404,'file not found');
        if(meta.visibility!=='public'&&!(auth&&(auth.user.role==='owner'||Number(auth.user.id)===Number(meta.owner_id))))
          return err(403,'private file');
        let blobs; try{ blobs=opts.blobStore?await opts.blobStore():null; }catch{ blobs=null; }
        if(!blobs) return err(503,'File storage unavailable.');
        const data=await blobs.get(key,{type:'arrayBuffer'});
        if(!data) return err(404,'file not found');
        // Proofs/certificates/pending photos: never cached anywhere.
        // Approved gallery/review photos: browser-private short cache
        // only, so a later rejection/deletion is not served for a day
        // from a shared cache. Menu/vendor art is public.
        const cacheControl=meta.visibility!=='public'?'private, no-store'
          :['gallery','review'].includes(meta.kind)?'private, max-age=300, must-revalidate'
          :'public, max-age=86400';
        return new Response(data,{status:200,headers:{'Content-Type':meta.mime,
          'X-Content-Type-Options':'nosniff','Content-Disposition':'inline',
          'Cache-Control':cacheControl,'Vary':'Cookie, Authorization'}});
      }

      if(method==='DELETE'&&path==='/api/uploads'){
        if(!auth) return err(401,'sign in first',{code:'sign_in_required',home:'#/login'});
        const key=str(body.key||url.searchParams.get('key'),300);
        const meta=key?await store.find('uploads',{key}):null;
        if(!meta||!(auth.user.role==='owner'||Number(meta.owner_id)===Number(auth.user.id)))
          return err(404,'file not found');
        if((await referencedUploadKeys()).has(key))
          return err(409,'This file is still used by a listing, dish, photo, payment or certificate — remove it there first.');
        await deleteUploadRow(meta);
        return json(200,{ok:true,deleted:true});
      }
      const uploadOwned=async(url)=>{ const key=decodeURIComponent(String(url).split('key=')[1]||String(url).replace('/api/uploads/',''));
        const up=await store.find('uploads',{key}); return up&&(auth.user.role==='owner'||Number(up.owner_id)===Number(auth.user.id))?up:null; };
      // ---------- manager ----------
      const myVendors=async()=>{ if(auth.user.role==='owner') return store.list('vendors',{},{limit:500});
        const own=await store.list('vendors',{manager_id:auth.user.id},{limit:500});
        const assigns=await store.list('staff_assignments',{staff_id:auth.user.id},{limit:500});
        const assigned=store.listIn?await store.listIn('vendors','id',assigns.map(a=>a.vendor_id),{limit:500})
          :await Promise.all(assigns.map(a=>store.get('vendors',a.vendor_id)));
        const seen=new Set(); return [...own,...assigned.filter(Boolean)].filter(v=>!seen.has(Number(v.id))&&seen.add(Number(v.id))); };
      const canManage=async(vid)=>{ const vs=await myVendors(); return vs.find(v=>Number(v.id)===Number(vid))||null; };
      const ownVendor=async(vid)=>{ const v=await store.get('vendors',Number(vid));
        return v&&(auth.user.role==='owner'||Number(v.manager_id)===Number(auth.user.id))?v:null; };


      if(method==='GET'&&path==='/api/manager/ai'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const v=await ownVendor(url.searchParams.get('vendor_id'));
        if(!v) return err(404,'vendor not found');
        const [menu,orders,reviews]=await Promise.all([
          store.list('menu_items',{vendor_id:v.id},{limit:500}),
          store.list('order_intents',{vendor_id:v.id},{order:'id DESC',limit:1000}),
          store.list('reviews',{vendor_id:v.id},{order:'id DESC',limit:500})]);
        return json(200,{ok:true,model:AI_MODEL,
          insights:managerInsights({vendor:v,menu,orders,reviews,now:nowFn()}),
          privacy:'Only your restaurant\'s orders/reviews/menu. Customer names, phones and addresses are not used or shown.'});
      }
      if(method==='POST'&&path==='/api/manager/ai-description'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        if(await throttled(req,'ai_description',60,3600_000)) return err(429,'too many description drafts');
        const v=body.vendor_id?await ownVendor(body.vendor_id):null;
        if(body.vendor_id&&!v) return err(404,'vendor not found');
        const name=str(body.name,120);
        if(name.length<2) return err(400,'dish name required');
        const price=body.price_pkr==null||body.price_pkr===''?null:intIn(body.price_pkr,0,1000000);
        if(body.price_pkr!=null&&body.price_pkr!==''&&price===null) return err(400,'price invalid');
        return json(200,{ok:true,...menuDescription({name,
          category:str(body.category,60),price_pkr:price,
          ingredients:str(body.ingredients,200),vendorCategory:v?.category||''})});
      }
      if(method==='GET'&&path==='/api/manager/onboarding'){
        { const g=roleGate('restaurant owner sign-in required','manager'); if(g) return g; }
        const vs=await store.list('vendors',{manager_id:auth.user.id},{limit:100});
        const pays=await store.list('payments',{manager_id:auth.user.id},{order:'id DESC',limit:200});
        const v=vs.find(x=>isPublicVendor(x))||vs[0]||null;
        const certState=await foodCertState(auth.user.id,v?v.id:null);
        const activePlan=!!(v&&v.subscription_expires_at&&new Date(v.subscription_expires_at).getTime()>nowFn());
        const pendingDays=v?Number(v.subscription_pending_days||0):0;
        const approved=!!(v&&v.approved_at&&['approved','pending_update'].includes(v.status));
        const payPending=pays.some(x=>x.status==='pending');
        const payApproved=pays.some(x=>x.status==='approved')||activePlan||pendingDays>0;
        const pub=vs.some(x=>isPublicVendor(x));
        const st=(done,current,waiting)=>done?'done':waiting?'waiting':current?'current':'todo';
        const steps=[
          {key:'food_certificate',label_en:'Food certificate verified',label_ur:'فوڈ سرٹیفکیٹ کی تصدیق',status:st(certState.can_buy_plan,certState.status!=='pending',certState.status==='pending'),
           hint_en:certState.message,hint_ur:'پلان خریدنے سے پہلے ایڈمن آپ کے اصل فوڈ سرٹیفکیٹ کی تصدیق کرے گا۔'},
          {key:'add_restaurant',label_en:'Add restaurant',label_ur:'ریسٹورنٹ شامل کریں',status:st(vs.length>0,certState.can_buy_plan,false),
           hint_en:vs.length?'Restaurant added: '+(v?v.name:''):certState.can_buy_plan?'Open Restaurant dashboard and add your restaurant name, city and WhatsApp number.':'Locked on the pending page until admin verifies your food certificate (at most 2 working days).',
           hint_ur:vs.length?'ریسٹورنٹ شامل ہو گیا ہے۔':'ریسٹورنٹ ڈیش بورڈ کھول کر نام، شہر اور واٹس ایپ نمبر شامل کریں۔'},
          {key:'choose_plan',label_en:'Choose plan',label_ur:'پلان منتخب کریں',status:st(pays.length>0||activePlan,certState.can_buy_plan&&vs.length>0,false),
           hint_en:certState.can_buy_plan?'Pick a listing plan in your dashboard.':'Locked until admin verifies your food certificate.',hint_ur:'اپنے ڈیش بورڈ میں لسٹنگ پلان منتخب کریں۔'},
          {key:'pay_admin',label_en:'Pay admin',label_ur:'ایڈمن کو ادائیگی کریں',status:st(payApproved,vs.length>0,payPending&&!payApproved),
           hint_en:payPending&&!payApproved?'Payment submitted — admin is checking it.':'Pay by JazzCash/Easypaisa/Bank and submit the reference. Admin checks it before your plan starts.',
           hint_ur:payPending&&!payApproved?'ادائیگی جمع ہو گئی ہے — ایڈمن چیک کر رہا ہے۔':'جاز کیش/ایزی پیسہ/بینک سے ادائیگی کر کے حوالہ جمع کریں۔'},
          {key:'admin_approval',label_en:'Admin approval',label_ur:'ایڈمن کی منظوری',status:st(approved,false,vs.length>0&&!approved),
           hint_en:approved?'Approved by admin.':vs.length?'Waiting for admin to approve your restaurant. You cannot approve it yourself.':'Admin approves after you add your restaurant.',
           hint_ur:approved?'ایڈمن نے منظور کر لیا ہے۔':'ایڈمن کی منظوری کا انتظار ہے۔'},
          {key:'public',label_en:'Restaurant public',label_ur:'ریسٹورنٹ پبلک',status:st(pub,false,vs.length>0&&!pub),
           hint_en:pub?'Your restaurant is public and can take orders.':pendingDays>0?('Plan paid: '+pendingDays+' day(s) banked — the clock starts only when admin approves your restaurant.'):'Public only after admin approval AND an active plan.',
           hint_ur:pub?'آپ کا ریسٹورنٹ پبلک ہے اور آرڈر لے سکتا ہے۔':'پبلک صرف ایڈمن منظوری اور فعال پلان کے بعد ہوگا۔'}];
        const next=steps.find(x=>x.status==='current')||steps.find(x=>x.status==='waiting')||null;
        return json(200,{role:'manager',steps,next_step:next?next.key:null,is_public:pub,food_certificate:{status:certState.status,can_buy_plan:certState.can_buy_plan,message:certState.message,approval_time:certState.approval_time,submitted_at:certState.submitted_at,approval_due_date:certState.approval_due_date},
          vendor:v?{id:Number(v.id),name:v.name,status:v.status,subscription_plan:v.subscription_plan||null,
            subscription_expires_at:v.subscription_expires_at||null,
            subscription_pending_days:pendingDays,is_public:isPublicVendor(v)}:null});
      }
      if(method==='GET'&&path==='/api/manager/vendors'){
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        const vs=await myVendors();
        const pubs=await vendorsPublic(vs,true);
        const galleryRows=store.listIn&&vs.length
          ?await store.listIn('gallery_items','vendor_id',vs.map(v=>v.id),{order:'id DESC',limit:5000}):[];
        const out=await Promise.all(vs.map(async(v,i)=>({...pubs[i],status:v.status,is_sample:!!Number(v.is_demo),is_public:isPublicVendor(v),
          subscription_plan:v.subscription_plan,subscription_started_at:v.subscription_started_at||null,subscription_expires_at:v.subscription_expires_at,subscription_pending_days:Number(v.subscription_pending_days||0),
          food_certificate:await foodCertState(v.manager_id||auth.user.id,v.id).then(x=>({status:x.status,can_buy_plan:x.can_buy_plan,message:x.message})),
          gallery_all:galleryRows.filter(g=>Number(g.vendor_id)===Number(v.id))
            .map(g=>({id:Number(g.id),url:g.url,caption:g.caption||'',status:g.status}))})));
        return json(200,{vendors:out});
      }
      if(method==='POST'&&path==='/api/manager/vendors'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const name=str(body.name,120),category=str(body.category,60);
        const locRow=await publishedLocation(body.city);
        if(!name||!CATEGORIES.includes(category)||!locRow)
          return err(400,'name, valid category and a published location (city) required — choose from the location list');
        const city=locRow.name;
        if(body.delivery_phone&&!isPhonePK(body.delivery_phone)) return err(400,'delivery phone must be a Pakistani mobile (03xxxxxxxxx)');
        for(const k of ['google_maps_url','primary_image_url','banner_url']){
          if(!body[k]) continue;
          if(k!=='google_maps_url'&&String(body[k]).startsWith('/api/uploads')){
            if(!await uploadOwned(body[k])) return err(400,k+' upload not found — upload the photo first');
          } else if(safeHttpUrl(body[k])===null) return err(400,k+' must be an http(s) URL'); }
        const feeIn=intIn(body.delivery_fee_pkr??0,0,1000000), minIn=intIn(body.min_order_pkr??0,0,1000000);
        if(feeIn===null) return err(400,'delivery_fee_pkr invalid');
        if(minIn===null) return err(400,'min_order_pkr invalid');
        const coordsIn=coordPair(body);
        if(coordsIn===false) return err(400,'latitude/longitude must be a valid pair (latitude -90 to 90, longitude -180 to 180), or both blank');
        const delivIn=body.delivery_enabled===undefined?0:boolIn(body.delivery_enabled);
        const halalIn=body.halal_declared===undefined?0:boolIn(body.halal_declared);
        if(delivIn===null||halalIn===null) return err(400,'delivery_enabled/halal_declared must be true or false');
        if(auth.user.role==='manager'&&!isPhonePK(body.delivery_phone))
          return err(400,'A real delivery / WhatsApp phone (03xxxxxxxxx) is required to submit your restaurant.');
        let slug=slugify(name),n=1;
        while(await store.find('vendors',{slug})) slug=slugify(name)+'-'+(++n);
        let v=null;
        for(let attempt=0;attempt<5&&!v;attempt++){
          try{
            // Vendor + its 7 opening-hour rows in one transaction: a
            // failure halfway must not leave a listing with no hours.
            v=await tx(async(st)=>{
              const row=await st.insert('vendors',{manager_id:auth.user.id,name,slug,category,city,
          area:str(body.area,100),address:str(body.address,300),description:str(body.description,1000),
          delivery_phone:body.delivery_phone?normalizePhonePK(body.delivery_phone):'',
          google_maps_url:safeHttpUrl(body.google_maps_url)||'',primary_image_url:publicImgUrl(body.primary_image_url),
          banner_url:publicImgUrl(body.banner_url),status:'pending',open:1,
          delivery_enabled:delivIn,delivery_fee_pkr:feeIn,
          min_order_pkr:minIn,delivery_time:str(body.delivery_time,60),
          halal_declared:halalIn,halal_verified:0,
          latitude:coordsIn?coordsIn.latitude:null,longitude:coordsIn?coordsIn.longitude:null,
          payment_methods:'Cash on Delivery',is_demo:0});
              for(let d=0;d<7;d++) await st.insert('vendor_hours',{vendor_id:row.id,day_of_week:d,open_time:'11:00',close_time:'23:00',closed:0});
              return row;
            });
          }catch(e){
            // Concurrent same-name signup took the slug: pick the next.
            if(e&&e.code==='23505'&&attempt<4){ slug=slugify(name)+'-'+(++n); continue; }
            throw e;
          }
        }
        // Attach the registration certificate to the first restaurant.
        for(const c of await store.list('certificates',{manager_id:auth.user.id},{limit:100}))
          if(c.vendor_id==null) await store.update('certificates',c.id,{vendor_id:v.id});
        await notify('admin',null,'vendor_pending','New vendor awaiting approval',name,'#/admin?tab=approvals');
        return json(201,{id:Number(v.id),slug,status:'pending',
          note:'Your listing is with the Zaiqa team for review.'});
      }
      const mgrVendor=/^\/api\/manager\/vendors\/(\d+)$/.exec(path);
      if(method==='PATCH'&&mgrVendor){
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        const v=await canManage(mgrVendor[1]); if(!v) return err(404,'vendor not found');
        if(auth.user.role==='staff'&&Object.keys(body).some(k=>k!=='open'))
          return err(403,'Staff can only open/close the restaurant and update orders and dish availability.');
        const patch={}; const sensitivePatch={};
        const coordsPatch=coordPair(body,v);
        if(coordsPatch===false) return err(400,'latitude/longitude must be a valid pair (latitude -90 to 90, longitude -180 to 180), or both blank to clear');
        if(coordsPatch) Object.assign(patch,coordsPatch);
        for(const k of EDITABLE) if(body[k]!==undefined&&k!=='latitude'&&k!=='longitude'){
          if(k==='payment_methods'){ const parts=String(body[k]).split(',').map(s=>s.trim()).filter(Boolean);
            if(!parts.length||parts.some(p=>!VENDOR_PAYMENT_METHODS.includes(p))) return err(400,'invalid payment method');
            patch[k]=parts.join(', '); }
          else if(['open','delivery_enabled','halal_declared'].includes(k)){ const b=boolIn(body[k]); if(b===null) return err(400,k+' must be true or false'); patch[k]=b; }
          else if(['delivery_fee_pkr','min_order_pkr'].includes(k)){ const n=intIn(body[k],0,1000000);
            if(n===null) return err(400,k+' invalid'); patch[k]=n; }
          else patch[k]=str(body[k],k==='description'?1000:300);
        }
        if(patch.category!==undefined&&!CATEGORIES.includes(patch.category)) return err(400,'invalid category');
        if(patch.city!==undefined){
          if(String(patch.city).toLowerCase()===String(v.city||'').toLowerCase()) patch.city=v.city;
          else { const locRow=await publishedLocation(patch.city);
            if(!locRow) return err(400,'Choose a published location (city) from the list');
            patch.city=locRow.name; }
        }
        for(const k of SENSITIVE) if(body[k]!==undefined&&String(body[k])!==String(v[k]||'')){
          // Name/phone can never be blanked by an update request (that
          // would silently un-name / un-phone a live restaurant on
          // approval); image/maps links may be cleared with ''.
          if(k==='name'&&str(body[k],120).length<2) return err(400,'restaurant name cannot be blank');
          if(k==='delivery_phone'&&!isPhonePK(body[k])) return err(400,'delivery phone must be 03xxxxxxxxx');
          if(k.endsWith('_url')&&body[k]){
            if(k!=='google_maps_url'&&String(body[k]).startsWith('/api/uploads')){
              if(!await uploadOwned(body[k])) return err(400,k+' upload not found — upload the photo first');
            } else if(safeHttpUrl(body[k])===null) return err(400,k+' must be http(s)'); }
          sensitivePatch[k]=k==='delivery_phone'?normalizePhonePK(body[k]):str(body[k],500);
        }
        if(Object.keys(patch).length) await store.update('vendors',v.id,patch);
        let updateRequest=null;
        if(Object.keys(sensitivePatch).length&&auth.user.role!=='owner'){
          const row=await store.insert('vendor_update_requests',{vendor_id:v.id,manager_id:auth.user.id,
            fields_json:JSON.stringify(sensitivePatch),status:'pending'});
          updateRequest=Number(row.id);
          await notify('admin',null,'update_request','Vendor update awaiting approval',v.name,'#/admin?tab=approvals');
        } else if(Object.keys(sensitivePatch).length) await store.update('vendors',v.id,sensitivePatch);
        return json(200,{ok:true,update_request_id:updateRequest,
          note:updateRequest?'Name/phone/links changes need admin approval and are not live yet.':undefined});
      }
      const menuMatch=/^\/api\/manager\/vendors\/(\d+)\/menu(?:\/(\d+))?$/.exec(path);
      if(menuMatch&&['POST','PATCH','DELETE'].includes(method)){
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        const v=await canManage(menuMatch[1]); if(!v) return err(404,'vendor not found');
        if(auth.user.role==='staff'&&method!=='PATCH') return err(403,'Staff can only change dish availability.');
        if(auth.user.role==='staff'&&Object.keys(body).some(k=>!['menu_item_id','available'].includes(k)))
          return err(403,'Staff can only change dish availability.');
        if(method==='POST'){
          const name=str(body.name,120),price=intIn(body.price_pkr,0,1000000);
          if(!name||price===null) return err(400,'dish name and price_pkr required');
          const availIn=body.available===undefined?1:boolIn(body.available);
          if(availIn===null) return err(400,'available must be true or false');
          if(String(body.image_url||'').startsWith('/api/uploads')&&!await uploadOwned(body.image_url)) return err(400,'dish photo upload not found — upload the photo first');
          const row=await store.insert('menu_items',{vendor_id:v.id,name,description:str(body.description,500),
            price_pkr:price,category:str(body.category,60),image_url:(String(body.image_url||'').startsWith('/api/uploads')?str(body.image_url,500):safeHttpUrl(body.image_url)||''),
            available:availIn});
          if(availIn) await notifySavers(v,'saved_offer','New at '+v.name,name+' — PKR '+price.toLocaleString(),'#/vendor/'+v.id+'?dish='+row.id);
          return json(201,{id:Number(row.id)});
        }
        const item=await store.get('menu_items',Number(menuMatch[2]||body.menu_item_id));
        if(!item||Number(item.vendor_id)!==Number(v.id)) return err(404,'menu item not found');
        if(method==='DELETE'){ const oldImg=item.image_url; await store.remove('menu_items',item.id); await cleanupReplacedUpload(oldImg); return json(200,{ok:true}); }
        const patch={};
        if(body.name!==undefined){ patch.name=str(body.name,120); if(!patch.name) return err(400,'dish name required'); }
        if(body.image_url!==undefined){ if(body.image_url&&safeHttpUrl(body.image_url)===null&&!String(body.image_url).startsWith('/api/uploads')) return err(400,'image must be an upload or http(s) URL'); if(String(body.image_url||'').startsWith('/api/uploads')&&!await uploadOwned(body.image_url)) return err(400,'dish photo upload not found'); patch.image_url=str(body.image_url,500); }
        if(body.price_pkr!==undefined){ const p=intIn(body.price_pkr,0,1000000); if(p===null) return err(400,'price invalid'); patch.price_pkr=p; }
        if(body.description!==undefined) patch.description=str(body.description,500);
        if(body.category!==undefined) patch.category=str(body.category,60);
        if(body.available!==undefined){ const b=boolIn(body.available); if(b===null) return err(400,'available must be true or false'); patch.available=b; }
        const oldImg=item.image_url;
        await store.update('menu_items',item.id,patch);
        if(patch.image_url!==undefined&&patch.image_url!==oldImg) await cleanupReplacedUpload(oldImg);
        if(patch.price_pkr!==undefined&&patch.price_pkr<Number(item.price_pkr)
          &&(patch.available===undefined?Number(item.available):patch.available))
          await notifySavers(v,'saved_offer','Price drop at '+v.name,(patch.name||item.name)+' now PKR '+patch.price_pkr.toLocaleString()+' (was PKR '+Number(item.price_pkr).toLocaleString()+')','#/vendor/'+v.id+'?dish='+item.id);
        return json(200,{ok:true});
      }
      const hoursMatch=/^\/api\/manager\/vendors\/(\d+)\/hours$/.exec(path);
      if(method==='PUT'&&hoursMatch){
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        if(auth.user.role==='staff') return err(403,'Staff cannot change opening hours.');
        const v=await canManage(hoursMatch[1]); if(!v) return err(404,'vendor not found');
        if(!Array.isArray(body.hours)||body.hours.length!==7) return err(400,'hours for all 7 days required');
        if(body.hours.some(h=>!h||typeof h!=='object')||new Set(body.hours.map(h=>Number(h.day_of_week))).size!==7) return err(400,'hours must cover each day of the week exactly once');
        const closedIn=(v)=>{ const x=typeof v==='string'?v.trim().toLowerCase():v;
          return x===true||x===1||x==='1'||x==='true'?1
          :x===false||x===0||x==='0'||x==='false'||x===null||x===undefined?0:null; };
        for(const h of body.hours){
          if(intIn(h.day_of_week,0,6)===null) return err(400,'day_of_week 0-6');
          if(closedIn(h.closed)===null) return err(400,'closed must be true or false');
          if(!closedIn(h.closed)&&(clockMins(h.open_time)===null||clockMins(h.open_time)>=1440||clockMins(h.close_time)===null))
            return err(400,'open_time/close_time must be HH:MM (open cannot be 24:00; close may be 24:00 or past midnight, e.g. 02:00)');
        }
        // Delete + re-insert atomically: readers never see a vendor
        // with zero/partial hours, and a failed insert keeps old hours.
        await tx(async(st)=>{
          await st.removeWhere('vendor_hours',{vendor_id:v.id});
          for(const h of body.hours) await st.insert('vendor_hours',{vendor_id:v.id,
            day_of_week:Number(h.day_of_week),open_time:closedIn(h.closed)?null:h.open_time,
            close_time:closedIn(h.closed)?null:h.close_time,closed:closedIn(h.closed)});
        });
        return json(200,{ok:true});
      }
      const galleryMatch=/^\/api\/manager\/vendors\/(\d+)\/gallery$/.exec(path);
      if(method==='POST'&&galleryMatch){
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        if(auth.user.role==='staff') return err(403,'Staff cannot submit gallery photos.');
        const v=await canManage(galleryMatch[1]); if(!v) return err(404,'vendor not found');
        const url=str(body.url,500);
        if(url.startsWith('/api/uploads')){
          const key=decodeURIComponent(url.split('key=')[1]||url.replace('/api/uploads/',''));
          const _up=await uploadOwned(url); if(!_up) return err(400,'gallery photo upload not found — upload the photo first'); if(!['gallery','vendor','menu','photo','image'].includes(String(_up.kind||''))) return err(400,'Only gallery photos can be submitted here — private certificates and payment proofs cannot become public.');
        } else if(safeHttpUrl(url)===null) return err(400,'gallery URL must be an upload or http(s) URL');
        const row=await store.insert('gallery_items',{vendor_id:v.id,url,caption:str(body.caption,200),status:'pending'});
        await notify('admin',null,'gallery','Gallery photo awaiting approval',v.name,'#/admin?tab=approvals');
        return json(201,{id:Number(row.id),status:'pending'});
      }
      if(method==='POST'&&path==='/api/manager/payments'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const v=await ownVendor(body.vendor_id); if(!v) return err(404,'vendor not found');
        if(Number(v.is_demo)) return err(409,'Sample listings cannot buy a plan.');
        if(auth.user.role==='manager'){
          const certState=await foodCertState(auth.user.id,v.id);
          if(!certState.can_buy_plan) return json(403,{error:certState.message,code:'food_certificate_required',food_certificate:{status:certState.status,can_buy_plan:false}});
        }
        const plan=await store.find('plans',{name:str(body.plan,60),published:1});
        if(!plan) return err(400,'unknown or unpublished plan');
        if(!PAYMENT_METHODS.includes(body.method)) return err(400,'invalid payment method');
        const reference=str(body.reference_text,200);
        if(!reference) return err(400,'payment reference is required for manual verification');
        // Indexed LOWER(reference_text) lookup, not a full payments scan.
        const dupRows=store.listLower?await store.listLower('payments','reference_text',reference,10)
          :await store.list('payments',{},{limit:5000});
        const dup=dupRows.find(p=>String(p.reference_text||'').toLowerCase()===reference.toLowerCase()
          &&['pending','approved'].includes(p.status));
        if(dup) return err(409,'That payment reference was already submitted.');
        if(body.proof_key){ const up=await store.find('uploads',{key:body.proof_key});
          if(!up||Number(up.owner_id)!==Number(auth.user.id)||up.kind!=='proof') return err(400,'proof upload not found'); }
        const row=await store.insert('payments',{manager_id:auth.user.id,vendor_id:v.id,plan:plan.name,
          plan_days:Number(plan.days),amount_pkr:Number(plan.price_pkr),method:body.method,reference_text:reference,
          note:str(body.note,500),proof_path:body.proof_key||null,status:'pending'});
        await audit(auth.user,'payment_submitted','payment',row.id,plan.name);
        await notify('admin',null,'payment','Subscription payment to verify',`${v.name} — ${plan.name} PKR ${plan.price_pkr}`,'#/admin?tab=payments&payment='+row.id);
        return json(201,{id:Number(row.id),amount_pkr:Number(plan.price_pkr),plan_days:Number(plan.days),status:'pending',
          note:planClockRunning(v)
            ?'We\'ll confirm your payment and start your plan.'
            :'We\'ll confirm your payment. Your plan days are banked and the clock starts only when Zaiqa approves your restaurant — you lose no paid days while waiting.'});
      }
      if(method==='GET'&&path==='/api/manager/payments'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const rows=auth.user.role==='owner'?await store.list('payments',{},{order:'id DESC',limit:1000})
          :await store.list('payments',{manager_id:auth.user.id},{order:'id DESC',limit:1000});
        return json(200,{payments:rows.map(p=>({id:Number(p.id),vendor_id:p.vendor_id?Number(p.vendor_id):null,
          plan:p.plan,plan_days:p.plan_days?Number(p.plan_days):null,amount_pkr:Number(p.amount_pkr),method:p.method,reference_text:p.reference_text,
          note:p.note||'',admin_note:p.admin_note||'',status:p.status,created_at:p.created_at,decided_at:p.decided_at||null}))});
      }
      if(method==='GET'&&path==='/api/manager/order-intents'){
        if(!ORDERING) return err(410,'Directory only — no order intents.');
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        // Query per vendor, never "latest 200 platform-wide then
        // filter": at scale other restaurants' orders pushed this
        // manager's own orders out of the window entirely.
        let vs=await myVendors();
        const wantVendor=intIn(url.searchParams.get('vendor_id'),1,2147483647);
        if(wantVendor){ vs=vs.filter(v=>Number(v.id)===wantVendor);
          if(!vs.length) return err(404,'vendor not found'); }
        const limit=Math.min(200,Math.max(1,intIn(url.searchParams.get('limit'),1,200)||100));
        const before=intIn(url.searchParams.get('before_id'),1,2147483647);
        let rows=[];
        for(const v of vs)
          rows.push(...await store.list('order_intents',{vendor_id:v.id},{order:'id DESC',limit:limit+1,beforeId:before||undefined})); // cursor in DB query
        rows.sort((a,b)=>Number(b.id)-Number(a.id));
        if(before) rows=rows.filter(r=>Number(r.id)<before);
        const page=rows.slice(0,limit);
        return json(200,{order_intents:page.map(r=>({...stripOrderSecrets(r),status_label:ORDER_STATUS_LABELS[r.status]||r.status})),
          next_before_id:rows.length>limit&&page.length?Number(page[page.length-1].id):null});
      }
      const mgrOrder=/^\/api\/manager\/order-intents\/(\d+)$/.exec(path);
      if(method==='PATCH'&&mgrOrder){
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        const o=await store.get('order_intents',Number(mgrOrder[1])); if(!o) return err(404,'order not found');
        const v=await canManage(o.vendor_id); if(!v) return err(404,'order not found');
        const next=str(body.status,30).toLowerCase();
        if(next===o.status) return json(200,{ok:true,id:Number(o.id),reference:'ZQ-'+o.id,status:next,status_label:ORDER_STATUS_LABELS[next]||next});
        if(!(ORDER_TRANSITIONS[o.status]||[]).includes(next))
          return err(409,'Order cannot move from '+o.status+' to '+(next||'(blank)')+'.');
        const updated=await store.updateWhere('order_intents',o.id,
          {status:next,status_updated_at:new Date(nowFn()).toISOString()},{status:o.status});
        if(!updated) return err(409,'Order status just changed — refresh and try again.');
        await audit(auth.user,'order_status','order_intent',o.id,o.status+' -> '+next);
        if(o.customer_id) await notify('customer',o.customer_id,'order_status','Order ZQ-'+o.id+' is now '+next.replace(/_/g,' '),v.name,'#/account?order='+o.id);
        return json(200,{ok:true,id:Number(o.id),reference:'ZQ-'+o.id,status:next,status_label:ORDER_STATUS_LABELS[next]||next});
      }
      if(method==='POST'&&path==='/api/manager/certificates'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const v=body.vendor_id?await ownVendor(body.vendor_id):null;
        if(body.vendor_id&&!v) return err(404,'vendor not found');
        const cp=certPayload(body,!body.file_key);
        if(cp.error) return err(400,cp.error);
        let fileKey=null;
        if(body.file_key){ const up=await store.find('uploads',{key:body.file_key});
          if(!up||Number(up.owner_id)!==Number(auth.user.id)||up.kind!=='certificate') return err(400,'certificate upload not found');
          fileKey=body.file_key; }
        let row;
        try{ row=await saveCertificate(auth.user.id,v?v.id:null,cp,fileKey); }
        catch(e){ return err(e.status||500,e.message||'certificate could not be saved'); }
        await notify('admin',null,'certificate','Food certificate to verify',(v?v.name:auth.user.name)+' — '+cp.cert_type+' '+cp.certificate_number,'#/admin?tab=approvals');
        return json(201,{id:Number(row.id),status:'pending',can_buy_plan:false,
          note:'Submitted for admin verification. Plan purchase unlocks only after admin approves this authentic food certificate. The file stays private (you + Zaiqa admin).'});
      }
      if(method==='GET'&&path==='/api/manager/certificates'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const rows=auth.user.role==='owner'?await store.list('certificates',{},{order:'id DESC',limit:1000})
          :await store.list('certificates',{manager_id:auth.user.id},{order:'id DESC',limit:1000});
        const out=[];
        for(const c of rows){ const v=c.vendor_id?await store.get('vendors',c.vendor_id):null;
          out.push({id:Number(c.id),vendor_id:c.vendor_id?Number(c.vendor_id):null,
            vendor_name:v?.name||null,cert_type:c.cert_type,certificate_number:c.certificate_number||'',issuing_authority:c.issuing_authority||'',expires_at:c.expires_at||null,expired:certExpired(c),status:c.status,
            admin_note:c.admin_note||'',created_at:c.created_at,decided_at:c.decided_at||null,
            file_url:c.file_path?'/api/uploads?key='+encodeURIComponent(c.file_path):null}); }
        return json(200,{certificates:out});
      }
      if(method==='GET'&&path==='/api/manager/update-requests'){
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        let rows=[]; // per-vendor query, same scale fix as orders
        for(const v of await myVendors())
          rows.push(...await store.list('vendor_update_requests',{vendor_id:v.id},{order:'id DESC',limit:200}));
        rows.sort((a,b)=>Number(b.id)-Number(a.id));
        return json(200,{update_requests:rows.slice(0,200)});
      }
      if(method==='GET'&&path==='/api/manager/reports'){
        { const g=roleGate('manager sign-in required','owner','manager','staff'); if(g) return g; }
        let rows=[]; // per-vendor query, same scale fix as orders
        for(const v of await myVendors())
          rows.push(...await store.list('listing_reports',{vendor_id:v.id},{order:'id DESC',limit:200}));
        rows.sort((a,b)=>Number(b.id)-Number(a.id));
        return json(200,{reports:rows.slice(0,200)});
      }
      if(method==='POST'&&path==='/api/manager/staff'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const v=await ownVendor(body.vendor_id); if(!v) return err(404,'vendor not found');
        const email=str(body.email,200).toLowerCase(),name=str(body.name,100);
        if(!name||!isEmail(email)) return err(400,'staff name and email required');
        if(await store.find('users',{email})) return err(409,'account already exists for that email');
        if(!emailReady()) return err(503,'Setup emails are paused right now — please try again later.');
        const salt=randToken(16);
        const staff=await store.insert('users',{name,email,phone:null,contact_type:'email',role:'staff',
          password_hash:hashPassword(randToken(24),salt),salt,verified:0,setup_pending:1,status:'active'});
        await store.insert('staff_assignments',{staff_id:staff.id,vendor_id:v.id});
        await notify('staff',staff.id,'staff_added','You were added to '+v.name,'Set your password from the emailed setup code, then sign in.','#/manager?tab=orders');
        const code=await setCode(staff,'verify');
        try{ const extra=await deliverCode(email,code,'staff setup');
          return json(201,{id:Number(staff.id),...extra,note:'Staff member sets their password with the emailed setup code.'});
        }catch{ await store.removeWhere('staff_assignments',{staff_id:staff.id}); await store.remove('users',staff.id); return err(503,'Setup email could not be sent; no account created.'); }
      }

      if(method==='GET'&&path==='/api/manager/staff'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const v=await ownVendor(url.searchParams.get('vendor_id')); if(!v) return err(404,'vendor not found');
        const out=[];
        for(const a of await store.list('staff_assignments',{vendor_id:v.id},{limit:500})){
          const u=await store.get('users',a.staff_id); if(!u) continue;
          out.push({id:Number(u.id),name:u.name,email:u.email,status:u.status,
            verified:!!Number(u.verified),setup_pending:!!Number(u.setup_pending),
            assigned_at:a.created_at||null});
        }
        return json(200,{staff:out,vendor_id:Number(v.id)});
      }
      if(method==='DELETE'&&path==='/api/manager/staff'){
        { const g=roleGate('manager sign-in required','owner','manager'); if(g) return g; }
        const v=await ownVendor(body.vendor_id); if(!v) return err(404,'vendor not found');
        const staffId=intIn(body.staff_id,1,2147483647); if(!staffId) return err(400,'staff_id required');
        const assignment=await store.find('staff_assignments',{vendor_id:v.id,staff_id:staffId});
        if(!assignment) return err(404,'that staff member is not assigned to this restaurant');
        await store.removeWhere('staff_assignments',{vendor_id:v.id,staff_id:staffId});
        const u=await store.get('users',staffId);
        const remaining=await storeCount('staff_assignments',{staff_id:staffId});
        // Sessions die at once; with no restaurant left the account is
        // suspended so a revoked login cannot be reused anywhere.
        await store.removeWhere('sessions',{user_id:staffId});
        let suspended=false;
        if(u&&u.role==='staff'&&remaining===0){ await store.update('users',staffId,{status:'suspended'}); suspended=true; }
        await audit(auth.user,'staff_revoked','user',staffId,'vendor='+v.id+' suspended='+suspended);
        if(u) await notify('staff',staffId,'staff_revoked','Staff access removed','Your access to '+v.name+' was removed by the manager.','#/account');
        return json(200,{ok:true,revoked:true,account_suspended:suspended,
          note:suspended?'Staff access revoked and the account suspended (no restaurant left).'
                        :'Staff access to this restaurant revoked; their other restaurant access is unchanged.'});
      }

      // ---------- admin (owner) ----------
      if(path.startsWith('/api/admin/')){
        { const g=roleGate('owner sign-in required','owner'); if(g) return g; }

        if(method==='GET'&&path==='/api/admin/ai'){
          const [reviews,orders,reports,payments]=await Promise.all([
            store.list('reviews',{},{order:'id DESC',limit:2000}),
            store.list('order_intents',{},{order:'id DESC',limit:2000}),
            store.list('listing_reports',{},{order:'id DESC',limit:1000}),
            store.list('payments',{},{order:'id DESC',limit:1000})]);
          let aiEvents=0; try{ aiEvents=await storeCount('ai_events'); }catch{}
          return json(200,{ok:true,model:AI_MODEL,
            training_signals:{orders:orders.length,
              delivered_orders:orders.filter(o=>o.status==='delivered').length,
              reviews:reviews.length,active_reviews:reviews.filter(r=>r.status==='active').length,
              reports:reports.length,payments:payments.length,opted_in_ai_events:aiEvents},
            risks:riskSignals({reviews,orders,reports,payments,now:nowFn()}),
            note:'Risk signals are evidence for your review only. Zaiqa AI never auto-suspends, deletes or rejects anything.'});
        }
        if(method==='GET'&&path==='/api/admin/vendors'){
          const vs=await store.list('vendors',{},{order:'id DESC',limit:500});
          const pubs=await vendorsPublic(vs,true); const out=[];
          vs.forEach((v,i)=>out.push({...pubs[i],status:v.status,is_demo:!!Number(v.is_demo),
            manager_id:v.manager_id?Number(v.manager_id):null,subscription_plan:v.subscription_plan,
            subscription_started_at:v.subscription_started_at||null,subscription_expires_at:v.subscription_expires_at,subscription_pending_days:Number(v.subscription_pending_days||0),approved_at:v.approved_at,is_public:isPublicVendor(v),
            delivery_phone:v.delivery_phone||''}));
          return json(200,{vendors:out});
        }
        const adminVendor=/^\/api\/admin\/vendors\/(\d+)\/(approve|reject|suspend|mark-real|verify-halal|assign-manager|assign-staff|assign-plan)$/.exec(path);
        if(method==='POST'&&adminVendor){
          const v=await store.get('vendors',Number(adminVendor[1])); if(!v) return err(404,'vendor not found');
          const action=adminVendor[2];
          let auditDetails='', assignedPlan=null, markedReal=null;
          if(['reject','suspend'].includes(action)&&str(body.reason,300).length<3) return err(400,'a reason is required');
          if(action==='approve'&&!Number(v.is_demo)&&(!v.manager_id||!isPhonePK(v.delivery_phone)))
            return err(409,'Assign a manager and a real delivery phone before approving a real restaurant.');
          if(action==='approve'){ const planPatch=approvePlanPatch(v);
            await store.update('vendors',v.id,{status:'approved',approved_at:v.approved_at||new Date(nowFn()).toISOString(),rejection_reason:null,suspension_reason:null,...planPatch});
            auditDetails='plan_patch='+JSON.stringify(planPatch); }
          else if(action==='reject') await store.update('vendors',v.id,{status:'rejected',rejection_reason:str(body.reason,300)});
          else if(action==='suspend') await store.update('vendors',v.id,{status:'suspended',suspension_reason:str(body.reason,300)});
          else if(action==='verify-halal'){
            if(Number(v.is_demo)) return err(409,'SAMPLE listings cannot be halal-verified.');
            await store.update('vendors',v.id,{halal_verified:1,halal_declared:1}); }
          else if(action==='assign-manager'){
            const mgr=await store.get('users',Number(body.manager_id));
            if(!mgr||mgr.role!=='manager') return err(400,'manager not found');
            await store.update('vendors',v.id,{manager_id:mgr.id}); }
          else if(action==='assign-staff'){
            if(body.staff_id==null||Number(body.staff_id)===0){
              await store.removeWhere('staff_assignments',{vendor_id:v.id});
            } else {
              const st=await store.get('users',Number(body.staff_id));
              if(!st||st.role!=='staff') return err(400,'staff account not found');
              if(st.status&&st.status!=='active') return err(409,'staff account is not active');
              const existing=await store.list('staff_assignments',{staff_id:st.id,vendor_id:v.id},{limit:1});
              if(!existing.length) await store.insert('staff_assignments',{staff_id:st.id,vendor_id:v.id});
            } }
          else if(action==='assign-plan'){
            if(!Number(v.is_demo)&&v.manager_id){
              const mgr=await store.get('users',v.manager_id);
              if(mgr&&mgr.role==='manager'){
                const certState=await foodCertState(mgr.id,v.id);
                if(!certState.can_buy_plan) return json(409,{error:'Cannot assign a plan yet: '+certState.message,code:'food_certificate_required',food_certificate:{status:certState.status,can_buy_plan:false}});
              }
            }
            // Direct admin assignment is for a payment already verified
            // outside Payments, or a complimentary plan. A reason is
            // required and audited so it can never silently bypass payment.
            const reason=str(body.reason,300);
            if(reason.length<5) return err(400,'A reason is required (for example: payment verified in bank, or complimentary plan).');
            if(Number(v.is_demo)) return err(409,'SAMPLE listings are a public exception and do not need a plan.');
            if(!v.manager_id) return err(409,'Assign a manager before assigning a plan.');
            if(['suspended','rejected'].includes(v.status)) return err(409,'Approve the restaurant before assigning a plan.');
            const plan=body.plan_id!=null&&Number(body.plan_id)>0
              ? await store.get('plans',Number(body.plan_id))
              : await store.find('plans',{name:str(body.plan,60)});
            if(!plan) return err(400,'Choose a published plan.');
            if(!Number(plan.published)) return err(409,'That plan is unpublished — publish it in Plans first.');
            const days=Number(plan.days);
            if(!Number.isInteger(days)||days<1||days>3650) return err(409,'That plan has invalid days — fix it in Plans first.');
            const applied=await applyPlanDays(v,plan.name,days);
            assignedPlan={plan:plan.name,plan_id:Number(plan.id),days,
              clock_started:applied.clock_started,
              subscription_pending_days:applied.subscription_pending_days,
              subscription_started_at:applied.subscription_started_at,
              subscription_expires_at:applied.subscription_expires_at,
              note:applied.clock_started?'Plan clock started.':'Plan days banked — clock starts when the restaurant is approved.',
              is_public:isPublicVendor({...v,subscription_plan:plan.name,
                subscription_started_at:applied.subscription_started_at,
                subscription_expires_at:applied.subscription_expires_at})};
            auditDetails=`plan=${plan.name} days=${days} clock_started=${applied.clock_started} pending_days=${applied.subscription_pending_days} expires=${applied.subscription_expires_at} reason=${reason}`;
          }
          else if(action==='mark-real'){
            // One guided conversion: seeded SAMPLE rows have no manager,
            // no phone and a SAMPLE name, so requiring those to be fixed
            // elsewhere first made Mark-as-real always fail. Accept and
            // validate them here, then flip is_demo atomically.
            const reason=str(body.reason,300);
            const name=str(body.name,120)||v.name;
            const phone=body.delivery_phone?normalizePhonePK(body.delivery_phone):v.delivery_phone;
            const managerId=body.manager_id!=null&&Number(body.manager_id)>0?Number(body.manager_id):(v.manager_id?Number(v.manager_id):null);
            if(!managerId) return err(409,'Choose the real manager account ID before marking this listing real.');
            const mgr=await store.get('users',managerId);
            if(!mgr||mgr.role!=='manager'||(mgr.status&&mgr.status!=='active'))
              return err(409,'Manager ID must be an active manager account (see Accounts).');
            if(!isPhonePK(phone)) return err(409,'Enter the real delivery / WhatsApp phone (03xxxxxxxxx) to mark this listing real.');
            if(/^(sample|test|testing|demo|dummy)\b/i.test(name))
              return err(409,'Enter the real restaurant name — it cannot start with SAMPLE/TEST.');
            if(reason.length<5) return err(400,'Tell us how you verified it is real (5+ characters).');
            let slug=slugify(name),n=1;
            while(true){ const clash=await store.find('vendors',{slug});
              if(!clash||Number(clash.id)===Number(v.id)) break; slug=slugify(name)+'-'+(++n); }
            const description=body.description!==undefined?str(body.description,1000)
              :(/^sample\b/i.test(String(v.description||''))?'':v.description);
            await store.update('vendors',v.id,{is_demo:0,name,slug,manager_id:managerId,
              delivery_phone:phone,description,halal_verified:0});
            for(const m of await store.list('menu_items',{vendor_id:v.id},{limit:500}))
              if(/^sample\b/i.test(m.name)) await store.update('menu_items',m.id,
                {name:m.name.replace(/^sample\s*[—-]?\s*/i,'').trim()||m.name,
                 description:/^sample\b/i.test(String(m.description||''))?'':m.description});
            const after=await store.get('vendors',v.id);
            markedReal={is_sample:false,is_demo:false,name,slug,manager_id:managerId,
              delivery_phone:phone,is_public:!!isPublicVendor(after),
              next_step:isPublicVendor(after)?'Restaurant is public.':'Assign/verify an active plan, then it becomes public.'};
            auditDetails='marked real: '+reason; }
          await audit(auth.user,'vendor_'+action,'vendor',v.id,auditDetails);
          const freshV=await store.get('vendors',v.id);
          if(freshV&&freshV.manager_id) await notify('manager',freshV.manager_id,'vendor_status',action==='assign-plan'?('Plan assigned: '+assignedPlan.plan):('Listing '+action),v.name,
            action==='assign-plan'?'#/manager?tab=payments':'#/manager?tab=overview');
          if(action==='assign-staff'&&body.staff_id) await notify('staff',Number(body.staff_id),'staff_added','You were added to '+v.name,'Sign in to see orders and menu availability.','#/manager?tab=orders');
          if(action==='approve') await notifySavers(freshV,'saved_offer',v.name+' is on Zaiqa','Your saved restaurant is approved and listed.','#/vendor/'+v.id);
          return json(200,{ok:true,...(assignedPlan||{}),...(markedReal||{})});
        }
        if(method==='GET'&&path==='/api/admin/users'){
          const users=await store.list('users',{},{order:'id DESC',limit:1000});
          const out=[]; for(const u of users) out.push({...await publicUserWithCert(u),status:u.status,created_at:u.created_at});
          return json(200,{users:out});
        }
        const adminUser=/^\/api\/admin\/users\/(\d+)\/(suspend|activate)$/.exec(path);
        if(method==='POST'&&adminUser){
          const u=await store.get('users',Number(adminUser[1])); if(!u) return err(404,'user not found');
          if(u.role==='owner') return err(409,'owner cannot be suspended');
          await store.update('users',u.id,{status:adminUser[2]==='suspend'?'suspended':'active'});
          if(adminUser[2]==='suspend') await store.removeWhere('sessions',{user_id:u.id});
          await audit(auth.user,'user_'+adminUser[2],'user',u.id);
          return json(200,{ok:true});
        }
        if(method==='POST'&&path==='/api/admin/accounts'){
          const role=str(body.role,20),email=str(body.email,200).toLowerCase(),
            name=str(body.name,100),pw=String(body.password||'');
          if(!['manager','staff','customer'].includes(role)) return err(400,'role must be manager, staff or customer');
          if(!name||!isEmail(email)) return err(400,'name and valid email required');
          if(pw&&!validPw(pw)) return err(400,'password must be 8-128 chars, or leave it blank to email a setup code');
          if(email===adminEmail()) return err(409,'That email is the admin account.');
          if(await store.find('users',{email})) return err(409,'account already exists for that email');
          let vendor=null;
          if(body.vendor_id){ vendor=await store.get('vendors',Number(body.vendor_id));
            if(!vendor) return err(400,'vendor not found'); }
          // No password required: admin invites, person sets own password
          // with emailed setup code (Register page setup form).
          if(!pw&&!emailReady()) return err(503,'Setup emails are paused right now — no account created. Try again later.');
          const salt=randToken(16);
          const u=await store.insert('users',{name,email,phone:null,contact_type:'email',role,
            password_hash:hashPassword(pw||randToken(24),salt),salt,verified:pw?1:0,setup_pending:pw?0:1,status:'active'});
          if(role==='staff'&&vendor) await store.insert('staff_assignments',{staff_id:u.id,vendor_id:vendor.id});
          if(role==='manager'&&vendor) await store.update('vendors',vendor.id,{manager_id:u.id});
          await audit(auth.user,'account_created','user',u.id,'role='+role+(pw?'':' setup_code_emailed'));
          if(pw) return json(201,{id:Number(u.id),user:await publicUserWithCert(u),
            note:'Account created and verified. They sign in with the password you set.'});
          const code=await setCode(u,'verify');
          try{ const extra=await deliverCode(email,code,role+' setup');
            return json(201,{id:Number(u.id),user:await publicUserWithCert(u),setup_pending:true,...extra,
              note:'Account created. A setup code was emailed — they set their own password on the Register page, then sign in. No password was set by admin.'});
          }catch{ await store.remove('users',u.id); return err(503,'Setup email could not be sent; no account created.'); }
        }
        if(method==='POST'&&path==='/api/admin/accounts/delete-test'){
          const scope=body.scope==='all_non_owner'?'all_non_owner':'test';
          const confirm=scope==='all_non_owner'?'DELETE ALL NON-OWNER ACCOUNTS':'DELETE TEST ACCOUNTS';
          if(String(body.confirm||'')!==confirm) return err(400,'Type '+confirm+' to confirm.');
          const all=await store.list('users',{},{all:true}); // delete-test scope: every account
          const targets=all.filter(u=>scope==='all_non_owner'?u.role!=='owner':isTestAccount(u));
          const counts={manager:0,staff:0,customer:0};
          for(const u of targets){ if(counts[u.role]!==undefined)counts[u.role]++;
            await deleteUserCascade(u); }
          await audit(auth.user,'accounts_deleted',null,null,scope+' '+JSON.stringify(counts));
          return json(200,{ok:true,deleted:targets.length,counts,scope,
            note:'Listings were kept, unassigned and taken offline; owner account untouched.'});
        }
        const adminDeleteUser=/^\/api\/admin\/users\/(\d+)$/.exec(path);
        if(method==='DELETE'&&adminDeleteUser){
          const u=await store.get('users',Number(adminDeleteUser[1]));
          if(!u) return err(404,'user not found');
          if(u.role==='owner') return err(409,'owner account cannot be deleted');
          if(String(body.confirm||'')!=='DELETE') return err(400,'Type DELETE to confirm.');
          const gone=await deleteUserCascade(u);
          await audit(auth.user,'account_deleted','user',null,'role='+u.role+' listings_unassigned='+gone.listings_unassigned+' reason='+str(body.reason,300));
          return json(200,{ok:true,deleted:1,role:u.role,listings_unassigned:gone.listings_unassigned,listings_offline:gone.listings_offline,
            note:'Account deleted, sessions revoked. Listings kept unassigned and offline, not deleted.'});
        }
        if(method==='POST'&&path==='/api/admin/managers'){
          const email=str(body.email,200).toLowerCase(),name=str(body.name,100);
          if(!name||!isEmail(email)) return err(400,'manager name and email required');
          if(await store.find('users',{email})) return err(409,'account already exists for that email');
          if(!emailReady()) return err(503,'Setup emails are paused right now — please try again later.');
          const salt=randToken(16);
          const mgr=await store.insert('users',{name,email,phone:null,contact_type:'email',role:'manager',
            password_hash:hashPassword(randToken(24),salt),salt,verified:0,setup_pending:1,status:'active'});
          const code=await setCode(mgr,'verify');
          try{ const extra=await deliverCode(email,code,'manager setup');
            await audit(auth.user,'manager_created','user',mgr.id);
            return json(201,{id:Number(mgr.id),...extra,note:'Manager sets their password with the emailed setup code.'});
          }catch{ await store.remove('users',mgr.id); return err(503,'Setup email could not be sent; no account created.'); }
        }
        if(method==='GET'&&path==='/api/admin/payments'){
          const rows=await store.list('payments',{},{order:'id DESC',limit:1000});
          return json(200,{payments:rows.map(p=>({id:Number(p.id),manager_id:Number(p.manager_id),
            vendor_id:p.vendor_id?Number(p.vendor_id):null,plan:p.plan,amount_pkr:Number(p.amount_pkr),
            plan_days:p.plan_days?Number(p.plan_days):null,method:p.method,reference_text:p.reference_text,note:p.note||'',proof_path:p.proof_path,status:p.status,
            created_at:p.created_at,decided_at:p.decided_at}))});
        }
        const adminPay=/^\/api\/admin\/payments\/(\d+)\/(approve|reject)$/.exec(path);
        if(method==='POST'&&adminPay){
          const p=await store.get('payments',Number(adminPay[1])); if(!p) return err(404,'payment not found');
          const target=adminPay[2]==='approve'?'approved':'rejected';
          if(target==='approved'&&p.status==='pending'){
            const pv=p.vendor_id?await store.get('vendors',p.vendor_id):null;
            const mgrId=pv&&pv.manager_id?pv.manager_id:p.manager_id;
            const mgr=mgrId?await store.get('users',mgrId):null;
            if(mgr&&mgr.role==='manager'){
              const certState=await foodCertState(mgr.id,p.vendor_id);
              if(!certState.can_buy_plan) return json(409,{error:'Cannot approve this plan payment yet: '+certState.message,code:'food_certificate_required',food_certificate:{status:certState.status,can_buy_plan:false}});
            }
          }
          if(target==='rejected'&&str(body.note||body.reason,300).length<3) return err(400,'a rejection reason is required');
          // Idempotent + atomic: only a pending payment can be decided,
          // exactly once, and the plan days land in the SAME transaction
          // — a crash between the two writes can no longer leave an
          // approved payment whose days were never applied (or applied
          // twice on retry). The vendor row is locked while its banked
          // days / expiry are read-modify-written.
          const outcome=await tx(async(st)=>{
            const updated=await st.updateWhere('payments',p.id,
              {status:target,admin_note:str(body.note||body.reason,300),decided_at:new Date(nowFn()).toISOString()},
              {status:'pending'});
            if(!updated) return {updated:null,applied:null};
            let applied=null;
            if(target==='approved'&&p.vendor_id){
              const plan=await st.find('plans',{name:p.plan});
              const v=st.getForUpdate?await st.getForUpdate('vendors',p.vendor_id)
                :await st.get('vendors',p.vendor_id);
              if(plan&&v) applied=await applyPlanDays(v,p.plan,Number(p.plan_days||plan.days),st);
            }
            return {updated,applied};
          });
          if(!outcome.updated) return err(409,`This payment was already ${p.status} — it cannot be decided again, and the subscription was not changed.`);
          const applied=outcome.applied;
          await audit(auth.user,'payment_'+target,'payment',p.id,
            applied?('clock_started='+applied.clock_started+' pending_days='+applied.subscription_pending_days):'');
          await notify('manager',p.manager_id,'payment','Subscription payment '+target,
            applied&&!applied.clock_started?p.plan+' — days banked, clock starts on restaurant approval':p.plan,'#/manager?tab=payments&payment='+p.id);
          return json(200,{ok:true,status:target,
            clock_started:applied?applied.clock_started:null,
            subscription_pending_days:applied?applied.subscription_pending_days:null,
            subscription_expires_at:applied?applied.subscription_expires_at:null,
            note:applied&&!applied.clock_started
              ?'Payment verified. Plan days are banked — the clock starts when the restaurant is approved.'
              :undefined});
        }
        if(method==='GET'&&path==='/api/admin/locations'){
          const counts=await locationCounts();
          return json(200,{locations:sortLocations(await ensureLocations()).map(l=>publicLocation(l,counts))});
        }
        if(method==='POST'&&path==='/api/admin/locations'){
          const name=cleanLocName(body.name);
          if(!locNameOk(name)) return err(400,'Location name must be 2-60 letters (spaces, hyphen, apostrophe allowed). “All Pakistan” is built in and cannot be added.');
          const rows=await ensureLocations();
          if(rows.some(l=>String(l.name).toLowerCase()===name.toLowerCase()))
            return err(409,'That location already exists.');
          const sortIn=body.sort_order===undefined?100:intIn(body.sort_order,0,100000);
          if(sortIn===null) return err(400,'sort_order must be a whole number 0-100000');
          const pubIn=body.published===undefined?1:boolIn(body.published);
          if(pubIn===null) return err(400,'published must be true or false');
          const coordsIn=coordPair(body);
          if(coordsIn===false) return err(400,'latitude/longitude must be a valid pair (latitude -90 to 90, longitude -180 to 180), or both blank');
          const row=await store.insert('locations',{name,sort_order:sortIn,published:pubIn,
            latitude:coordsIn?coordsIn.latitude:null,longitude:coordsIn?coordsIn.longitude:null});
          await audit(auth.user,'location_created','location',row.id,name);
          return json(201,{id:Number(row.id),location:publicLocation(row,await locationCounts())});
        }
        const adminLoc=/^\/api\/admin\/locations\/(\d+)$/.exec(path);
        if(method==='PATCH'&&adminLoc){
          const loc=await store.get('locations',Number(adminLoc[1]));
          if(!loc) return err(404,'location not found');
          const patch={};
          if(body.name!==undefined){
            const name=cleanLocName(body.name);
            if(!locNameOk(name)) return err(400,'Location name must be 2-60 letters (spaces, hyphen, apostrophe allowed). “All Pakistan” is built in.');
            const rows=await ensureLocations();
            if(rows.some(l=>Number(l.id)!==Number(loc.id)&&String(l.name).toLowerCase()===name.toLowerCase()))
              return err(409,'That location already exists.');
            patch.name=name;
          }
          if(body.sort_order!==undefined){ const n=intIn(body.sort_order,0,100000);
            if(n===null) return err(400,'sort_order must be a whole number 0-100000'); patch.sort_order=n; }
          if(body.published!==undefined){ const b=boolIn(body.published);
            if(b===null) return err(400,'published must be true or false'); patch.published=b; }
          const coordsPatch=coordPair(body,loc);
          if(coordsPatch===false) return err(400,'latitude/longitude must be a valid pair (latitude -90 to 90, longitude -180 to 180), or both blank to clear');
          if(coordsPatch) Object.assign(patch,coordsPatch);
          if(!Object.keys(patch).length) return err(400,'Nothing to update.');
          patch.updated_at=new Date(nowFn()).toISOString();
          const renamed=patch.name&&patch.name!==loc.name;
          await store.update('locations',loc.id,patch);
          let vendorsUpdated=0;
          if(renamed){
            for(const v of await store.list('vendors',{},{all:true}))
              if(String(v.city||'').toLowerCase()===String(loc.name).toLowerCase()){
                await store.update('vendors',v.id,{city:patch.name}); vendorsUpdated++; }
          }
          await audit(auth.user,'location_updated','location',loc.id,
            JSON.stringify(patch)+(renamed?' vendors_updated='+vendorsUpdated:''));
          const after=await store.get('locations',loc.id);
          return json(200,{ok:true,vendors_updated:vendorsUpdated,
            location:publicLocation(after,await locationCounts())});
        }
        if(method==='DELETE'&&adminLoc){
          const loc=await store.get('locations',Number(adminLoc[1]));
          if(!loc) return err(404,'location not found');
          const used=(await store.list('vendors',{},{all:true}))
            .filter(v=>String(v.city||'').toLowerCase()===String(loc.name).toLowerCase());
          if(used.length) return err(409,`Cannot delete ${loc.name}: ${used.length} restaurant(s) use this location. Move them to another location first, or unpublish it to hide it from the selector.`);
          await store.remove('locations',loc.id);
          await audit(auth.user,'location_deleted','location',loc.id,loc.name);
          return json(200,{ok:true,deleted:loc.name});
        }
        if(method==='GET'&&path==='/api/admin/plans')
          return json(200,{plans:await store.list('plans',{},{order:'price_pkr ASC',limit:100})});
        if(method==='POST'&&path==='/api/admin/plans'){
          const name=str(body.name,60),days=intIn(body.days,1,3650),price=intIn(body.price_pkr,0,10000000);
          if(!name||days===null||price===null) return err(400,'plan name, days and price_pkr required');
          if(await store.find('plans',{name})) return err(409,'plan already exists');
          const pubIn=body.published===undefined?1:boolIn(body.published);
          if(pubIn===null) return err(400,'published must be true or false');
          const row=await store.insert('plans',{name,days,price_pkr:price,description:str(body.description,300),published:pubIn});
          await audit(auth.user,'plan_created','plan',row.id,name);
          if(pubIn) for(const m of await store.list('users',{role:'manager',status:'active'},{limit:500}))
            await notify('manager',m.id,'plan_offer','New Zaiqa plan: '+name,days+' days — PKR '+price.toLocaleString(),'#/offers');
          return json(201,{id:Number(row.id)});
        }
        const adminPlan=/^\/api\/admin\/plans\/(\d+)$/.exec(path);
        if(method==='PATCH'&&adminPlan){
          const p=await store.get('plans',Number(adminPlan[1])); if(!p) return err(404,'plan not found');
          const patch={};
          if(body.days!==undefined){ const d=intIn(body.days,1,3650); if(d===null) return err(400,'days invalid'); patch.days=d; }
          if(body.price_pkr!==undefined){ const pr=intIn(body.price_pkr,0,10000000); if(pr===null) return err(400,'price invalid'); patch.price_pkr=pr; }
          if(body.published!==undefined){ const b=boolIn(body.published); if(b===null) return err(400,'published must be true or false'); patch.published=b; }
          if(body.description!==undefined) patch.description=str(body.description,300);
          await store.update('plans',p.id,patch); await audit(auth.user,'plan_updated','plan',p.id,JSON.stringify(patch));
          if(patch.published===1&&!Number(p.published))
            for(const m of await store.list('users',{role:'manager',status:'active'},{limit:500}))
              await notify('manager',m.id,'plan_offer','New Zaiqa plan: '+p.name,Number(patch.days||p.days)+' days — PKR '+Number(patch.price_pkr??p.price_pkr).toLocaleString(),'#/offers');
          return json(200,{ok:true});
        }
        if(method==='GET'&&path==='/api/admin/update-requests')
          return json(200,{update_requests:await store.list('vendor_update_requests',{},{order:'id DESC',limit:1000})});
        const adminUpd=/^\/api\/admin\/update-requests\/(\d+)\/(approve|reject)$/.exec(path);
        if(method==='POST'&&adminUpd){
          const r=await store.get('vendor_update_requests',Number(adminUpd[1]));
          if(!r) return err(404,'request not found');
          const target=adminUpd[2]==='approve'?'approved':'rejected';
          let clean={};
          if(target==='approved'){ let f; try{ f=JSON.parse(r.fields_json); }catch{ return err(409,'update request data is invalid — ask the manager to submit it again'); }
            for(const k of SENSITIVE) if(f[k]!==undefined) clean[k]=str(f[k],500);
            if(clean.name!==undefined&&clean.name.trim().length<2) return err(409,'requested name is blank — reject this request and ask the manager to submit it again');
            if(clean.delivery_phone!==undefined&&!isPhonePK(clean.delivery_phone)) return err(409,'requested phone is not a valid Pakistani mobile');
            for(const k of ['google_maps_url','primary_image_url','banner_url'])
              if(clean[k]&&safeHttpUrl(clean[k])===null&&!clean[k].startsWith('/api/uploads')) return err(409,'requested link is not a valid URL'); }
          const updated=await tx(async(st)=>{
            const u=await st.updateWhere('vendor_update_requests',r.id,
              {status:target,admin_note:str(body.note||body.reason,300),decided_at:new Date(nowFn()).toISOString()},{status:'pending'});
            if(u&&target==='approved'&&Object.keys(clean).length)
              await st.update('vendors',r.vendor_id,clean);
            return u;
          });
          if(!updated) return err(409,'already decided');
          await audit(auth.user,'update_request_'+target,'vendor_update_request',r.id);
          await notify('manager',r.manager_id,'update_request','Vendor update '+target,'','#/manager?tab=requests');
          return json(200,{ok:true});
        }
        if(method==='GET'&&path==='/api/admin/audit-log'){
          const rows=await store.list('audit_log',{},{order:'id DESC',limit:200});
          return json(200,{log:rows.map(a=>({id:Number(a.id),actor_id:a.actor_id?Number(a.actor_id):null,
            actor_role:a.actor_role,action:a.action,target_type:a.target_type,
            target_id:a.target_id?Number(a.target_id):null,details:a.details||'',created_at:a.created_at}))});
        }
        if(method==='GET'&&path==='/api/admin/reviews'){
          const rows=await store.list('reviews',{},{order:'id DESC',limit:200}); const out=[];
          for(const r of rows){ const v=await store.get('vendors',r.vendor_id); const c=await store.get('users',r.customer_id);
            out.push({...r,flag_count:Number(r.flag_score||0),vendor_name:v?.name||('Vendor #'+r.vendor_id),customer_name:c?.name||('Customer #'+r.customer_id)}); }
          return json(200,{reviews:out});
        }
        const adminReview=/^\/api\/admin\/reviews\/(\d+)\/(delete|restore)$/.exec(path);
        if(method==='POST'&&adminReview){
          const r=await store.get('reviews',Number(adminReview[1])); if(!r) return err(404,'review not found');
          if(adminReview[2]==='restore'){
            // Restore is a clean slate: flags cleared so the same
            // reporters cannot instantly re-hide a review Zaiqa kept.
            await store.removeWhere('review_flags',{review_id:r.id});
            await store.update('reviews',r.id,{status:'active',flag_score:0});
          } else await store.update('reviews',r.id,{status:'deleted'});
          await audit(auth.user,'review_'+adminReview[2],'review',r.id,str(body.reason,300));
          const rv2=await store.get('vendors',r.vendor_id);
          if(r.customer_id) await notify('customer',r.customer_id,'review_'+adminReview[2],
            adminReview[2]==='restore'?'Your review is back':'Your review was removed by Zaiqa',
            rv2?rv2.name:'',adminReview[2]==='restore'?'#/vendor/'+r.vendor_id+'?review='+r.id:'#/account');
          if(rv2&&rv2.manager_id) await notify('manager',rv2.manager_id,'review_'+adminReview[2],
            'Review '+(adminReview[2]==='restore'?'restored':'removed')+' for '+rv2.name,'','#/manager?tab=reviews&review='+r.id);
          return json(200,{ok:true});
        }
        const adminReviewPhoto=/^\/api\/admin\/reviews\/(\d+)\/(photo-approve|photo-reject)$/.exec(path);
        if(method==='POST'&&adminReviewPhoto){
          const r=await store.get('reviews',Number(adminReviewPhoto[1])); if(!r) return err(404,'review not found');
          if(!r.photo_url||r.photo_status!=='pending') return err(409,'no pending food photo on this review');
          const st=adminReviewPhoto[2]==='photo-approve'?'approved':'rejected';
          await store.update('reviews',r.id,{photo_status:st});
          if(String(r.photo_url||'').startsWith('/api/uploads')){
            const key=decodeURIComponent(String(r.photo_url).split('key=')[1]||String(r.photo_url).replace('/api/uploads/',''));
            const up=key?await store.find('uploads',{key}):null;
            const want=st==='approved'?'public':'pending';
            if(up&&['gallery','vendor','menu','photo','image','review'].includes(String(up.kind||''))&&up.visibility!==want) await store.update('uploads',up.id,{visibility:want});
          }
          await audit(auth.user,'review_photo_'+st,'review',r.id);
          if(r.customer_id) await notify('customer',r.customer_id,'review_photo','Your review photo was '+st,
            st==='approved'?'It now shows with your review.':'It will not show publicly.','#/vendor/'+r.vendor_id+'?review='+r.id);
          return json(200,{ok:true,photo_status:st});
        }
        const adminGallery=/^\/api\/admin\/gallery\/(\d+)\/(approve|reject)$/.exec(path);
        if(method==='POST'&&adminGallery){
          const g=await store.get('gallery_items',Number(adminGallery[1])); if(!g) return err(404,'gallery item not found');
          await store.update('gallery_items',g.id,{status:adminGallery[2]==='approve'?'approved':'rejected'});
          if(String(g.url||'').startsWith('/api/uploads')){
            const key=decodeURIComponent(String(g.url).split('key=')[1]||String(g.url).replace('/api/uploads/',''));
            const up=key?await store.find('uploads',{key}):null;
            const want=adminGallery[2]==='approve'?'public':'pending';
            if(up&&up.visibility!==want) await store.update('uploads',up.id,{visibility:want});
          }
          await audit(auth.user,'gallery_'+adminGallery[2],'gallery_item',g.id);
          const gv=await store.get('vendors',g.vendor_id);
          if(gv&&gv.manager_id) await notify('manager',gv.manager_id,'gallery','Gallery photo '+adminGallery[2]+'d',gv.name,'#/manager?tab=gallery');
          return json(200,{ok:true});
        }
        if(method==='GET'&&path==='/api/admin/gallery')
          return json(200,{gallery:await store.list('gallery_items',{},{order:'id DESC',limit:1000})});
        if(method==='GET'&&path==='/api/admin/certificates'){
          const rows=await store.list('certificates',{},{order:'id DESC',limit:1000}); const out=[];
          for(const c of rows){ const v=c.vendor_id?await store.get('vendors',c.vendor_id):null;
            const m=c.manager_id?await store.get('users',c.manager_id):null;
            out.push({id:Number(c.id),manager_id:c.manager_id?Number(c.manager_id):null,
              manager_name:m?.name||null,manager_email:m?.email||null,
              vendor_id:c.vendor_id?Number(c.vendor_id):null,vendor_name:v?.name||null,
              cert_type:c.cert_type,certificate_number:c.certificate_number||'',issuing_authority:c.issuing_authority||'',expires_at:c.expires_at||null,expired:certExpired(c),status:c.status,admin_note:c.admin_note||'',
              created_at:c.created_at,decided_at:c.decided_at||null,
              file_url:c.file_path?'/api/uploads?key='+encodeURIComponent(c.file_path):null}); }
          return json(200,{certificates:out});
        }
        const adminCert=/^\/api\/admin\/certificates\/(\d+)\/(approve|reject)$/.exec(path);
        if(method==='POST'&&adminCert){
          const c=await store.get('certificates',Number(adminCert[1]));
          if(!c) return err(404,'certificate not found');
          if(adminCert[2]==='reject'&&str(body.note||body.reason,300).length<3)
            return err(400,'a rejection reason is required');
          if(adminCert[2]==='approve'&&(!isFoodCert(c)||!c.file_path||!c.certificate_number||!c.issuing_authority||certExpired(c)))
            return err(409,'Cannot approve: an authentic food certificate needs type, number, issuing authority, future expiry and the uploaded file. Ask the manager to re-upload.');
          const updated=await store.updateWhere('certificates',c.id,
            {status:adminCert[2]==='approve'?'approved':'rejected',
             admin_note:str(body.note||body.reason,300),
             decided_at:new Date(nowFn()).toISOString()},{status:'pending'});
          if(!updated) return err(409,'already decided');
          await audit(auth.user,'certificate_'+adminCert[2],'certificate',c.id,c.cert_type+' '+(c.certificate_number||''));
          await notify('manager',c.manager_id,'certificate','Food certificate '+updated.status,updated.status==='approved'?'Verified by admin — you can now buy a plan.':(str(body.note||body.reason,300)||c.cert_type),updated.status==='approved'?'#/manager?tab=payments':'#/manager-pending');
          return json(200,{ok:true});
        }
        if(method==='GET'&&path==='/api/admin/reports')
          return json(200,{reports:await store.list('listing_reports',{},{order:'id DESC',limit:1000})});
        const adminReport=/^\/api\/admin\/reports\/(\d+)\/(resolve|dismiss)$/.exec(path);
        if(method==='POST'&&adminReport){
          const r=await store.get('listing_reports',Number(adminReport[1])); if(!r) return err(404,'report not found');
          const target=adminReport[2]==='resolve'?'resolved':'dismissed';
          const updated=await store.updateWhere('listing_reports',r.id,{status:target},{status:'pending'});
          if(!updated) return err(409,'already handled');
          await audit(auth.user,'report_'+target,'listing_report',r.id,str(body.note||body.reason,300));
          if(r.reporter_id) await notify('customer',r.reporter_id,'listing_report','Your listing report was '+target,'Thanks for helping keep Zaiqa accurate.','#/vendor/'+r.vendor_id);
          return json(200,{ok:true,status:target});
        }
        if(method==='GET'&&path==='/api/admin/contacts')
          return json(200,{contacts:await store.list('contact_messages',{},{order:'id DESC',limit:1000})});
        const adminContactDel=/^\/api\/admin\/contacts\/(\d+)$/.exec(path);
        if(method==='DELETE'&&adminContactDel){
          const c=await store.get('contact_messages',Number(adminContactDel[1]));
          if(!c) return err(404,'message not found');
          await store.remove('contact_messages',c.id);
          await audit(auth.user,'contact_deleted','contact_message',c.id);
          return json(200,{ok:true});}
        if(method==='GET'&&path==='/api/admin/order-intents'){
          if(!ORDERING) return err(410,'Directory only — no order intents.');
          return json(200,{order_intents:(await store.list('order_intents',{},{order:'id DESC',limit:200})).map(r=>({...stripOrderSecrets(r),status_label:ORDER_STATUS_LABELS[r.status]||r.status}))});
        }
        if(method==='GET'&&path==='/api/admin/export'){
          const tables=['vendors','menu_items','vendor_hours','gallery_items','reviews','payments',
            'certificates','vendor_update_requests','listing_reports','contact_messages',
            'newsletter_subscribers','order_intents','plans','locations','saved_vendors','staff_assignments','uploads'];
          const out={app:'zaiqa',exported_at:new Date(nowFn()).toISOString(),
            note:'Password hashes, salts, codes and sessions are excluded. Accounts return without passwords: owner from env, managers re-created, customers re-register. Upload file blobs (bytes) are NOT included — only uploads metadata rows; back up blob storage separately.'};
          for(const t of tables){ try{ out[t]=await store.list(t,{},{all:true}); }catch{ out[t]=[]; } } // export: complete or it is data loss
          out.newsletter_subscribers=(out.newsletter_subscribers||[]).map(({token_hash,unsubscribe_token_hash,...r})=>r);
          out.order_intents=(out.order_intents||[]).map(stripOrderSecrets);
          out.users=(await store.list('users',{},{all:true})).map(u=>({id:Number(u.id),name:u.name,email:u.email,
            phone:u.phone,role:u.role,verified:Number(u.verified),status:u.status,created_at:u.created_at}));
          await audit(auth.user,'export','app',null);
          return json(200,out,{'Content-Disposition':'attachment; filename="zaiqa-export.json"'});
        }
        return err(404,'not found');
      }
      return err(404,'not found');
    }catch(e){
      if(e&&e.status) return err(e.status,e.message);
      if(e&&e.code==='23505') return err(409,'That already exists — refresh and try again.');
      // Database missing/unmigrated/unreachable is a setup state, not a
      // mystery 500: say so honestly (no connection details leaked).
      const dbDown=e&&(/DATABASE_URL not set/.test(e.message||'')
        ||['42P01','42703','28P01','3D000','ECONNREFUSED','ENOTFOUND','ETIMEDOUT','ECONNRESET'].includes(e.code)
        ||/relation .* does not exist|password authentication failed|database .* does not exist/i.test(e.message||''));
      console.error(e);
      if(dbDown) return err(503,'Zaiqa is temporarily unavailable — please try again in a little while.');
      return err(500,'server error');
    }
  }
  return handle;
}
