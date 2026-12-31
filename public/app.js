// Zaiqa v2 SPA — original Railway frontend ported to Vercel staging
// (2026-12-12), adapted to the Vercel/Neon API in lib/core.mjs:
// csrf via /api/auth/me, plans array, ratings/payment/hours field
// normalisation, manager/staff via /api/manager/vendors/*, uploads
// via /api/uploads. SAMPLE labelling + WhatsApp ordering rules kept.
// Only the look changed: rebuilt in the "Tap. Order. Eat." reel's design language
// (green gradient header, mint hero, circular categories, deal cards,
// delivery rail, restaurant grid, map-first vendor sheet, bottom nav).
// No code copied from the reel — this is an original implementation.
let csrfToken = null, me = null, vendorsCache = [];
const state = { q: '', cat: '', city: '', sort: '', openOnly: false };
try{ state.city = localStorage.getItem('zaiqa-city')||''; const ss=JSON.parse(sessionStorage.getItem('zaiqa-search-state')||'null'); if(ss){ state.q=String(ss.q||'').slice(0,100); state.cat=String(ss.cat||'').slice(0,60); state.sort=['rating','reviews','name'].includes(ss.sort)?ss.sort:''; state.openOnly // distance needs live GPS fix, never restored
=!!ss.openOnly; } }catch(e){}
function persistSearchState(){ try{ sessionStorage.setItem('zaiqa-search-state',JSON.stringify({q:state.q,cat:state.cat,sort:state.sort,openOnly:state.openOnly})); }catch(e){} }
let scrollToResults=false, allVendorsCache=null;
let savedIds = new Set();
const cart = {};
let cartVendorId = null, cartVendorName = '';
// Cart persists in localStorage so an app update restart (and any
// reload) keeps the user's cart exactly as it was.
function saveCart(){ try{ localStorage.setItem('zaiqa-cart',JSON.stringify({vendorId:cartVendorId,vendorName:cartVendorName,items:cart})); }catch(e){} updateCartNav(); }
function updateCartNav(){ const n=Object.values(cart).reduce((a,b)=>a+b,0); document.querySelectorAll('.cart-count').forEach(el=>el.textContent=n?' ('+n+')':''); }
try{ const savedCart=JSON.parse(localStorage.getItem('zaiqa-cart')||'null');
  if(savedCart&&savedCart.items){ cartVendorId=savedCart.vendorId||null; cartVendorName=savedCart.vendorName||'';
    for(const [k,v] of Object.entries(savedCart.items)){ const q=Math.min(20,Math.max(0,Number(v)||0)); if(q) cart[k]=q; } } }catch(e){}

// ---- Professional account settings (v1.4.7): theme / language /
// location persist on device for guests and in DB when signed in.
const prefs={theme:'system',language:'en',location:true,notifications:true,ai:true};
try{ prefs.theme=localStorage.getItem('zaiqa-theme')||'system';
  prefs.language=localStorage.getItem('zaiqa-language')||'en';
  prefs.location=localStorage.getItem('zaiqa-location')!=='off';
  prefs.notifications=localStorage.getItem('zaiqa-notifications')!=='off'; }catch(e){}
function applyTheme(){ if(!['light','dark','system'].includes(prefs.theme)) prefs.theme='system';
  const dark=prefs.theme==='dark'||(prefs.theme==='system'&&window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.documentElement.dataset.themePref=prefs.theme;
  const m=document.querySelector('meta[name="theme-color"]'); if(m)m.setAttribute('content',dark?'#12251a':'#2e7d32');
  paintThemeBtn(); }
function paintThemeBtn(){ const btn=document.getElementById('themeBtn'); if(!btn) return;
  const label={light:'Light',dark:'Dark',system:'System'}[prefs.theme]||'System';
  btn.setAttribute('aria-label','Theme: '+label+'. Change theme'); btn.title='Theme: '+label;
  document.querySelectorAll('[data-theme-choice]').forEach(row=>{
    const on=row.dataset.themeChoice===prefs.theme;
    row.classList.toggle('selected',on); row.setAttribute('aria-checked',on?'true':'false');
    const chk=row.querySelector('.theme-check'); if(chk) chk.textContent=on?'✓':''; });
  const sel=document.querySelector('select[name="theme_preference"]'); if(sel&&sel.value!==prefs.theme) sel.value=prefs.theme; }
function closeThemeMenu(focusBack){ const menu=document.getElementById('themeMenu');
  if(menu) menu.hidden=true;
  const btn=document.getElementById('themeBtn');
  if(btn){ btn.setAttribute('aria-expanded','false'); if(focusBack) btn.focus(); } }
window.setTheme=(value)=>{ if(!['light','dark','system'].includes(value)) return;
  prefs.theme=value; if(me)prefsSyncedFor=String(me.id||me.email||''); savePrefsLocal(); applyTheme(); closeThemeMenu(true);
  if(me&&meServerVerified){ me.theme_preference=value;
    api('PATCH','/api/auth/profile',{theme_preference:value}).catch(()=>{ /* device choice stays saved; account sync retries next Settings save */ }); } };
if(window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{ if(prefs.theme==='system')applyTheme(); });
window.addEventListener('storage',e=>{ if(e.key==='zaiqa-theme'&&['light','dark','system'].includes(e.newValue)){prefs.theme=e.newValue;applyTheme();} if(e.key==='zaiqa-language'){prefs.language=e.newValue||'en';applyLanguage();} });
const NAV_UR={home:'ہوم',saved:'محفوظ',cart:'کارٹ',track:'آرڈرز',search:'تلاش',login:'لاگ ان',register:'رجسٹر',profile:'پروفائل',offers:'ریسٹورنٹس کے لیے',download:'ایپ انسٹال کریں'};
const NAV_EN={home:'Home',saved:'Saved',cart:'Cart',track:'Orders',search:'Search',login:'Login',register:'Register',profile:'Profile',offers:'For restaurants',download:'Download app'};
// ---- Role home (v1.4.40): after login each account lands on its own
// home — customer account, manager dashboard, staff dashboard or
// admin dashboard — with only that role's tools in sequence. The
// server sends the same home in user.home; role UI still needs the
// live server-verified session (refreshMe), never a saved copy.
const ROLE_LABELS={customer:'Customer',manager:'Manager',staff:'Staff',owner:'Admin'};
function roleLabelOf(user){ const r=typeof user==='string'?user:(user&&user.role); return ROLE_LABELS[r]||r||'Guest'; }
function managerPending(user){ return !!(user&&typeof user==='object'&&user.role==='manager'&&user.certificate_approved!==true); }
function roleHomeHash(user){ if(managerPending(user)) return '#/manager-pending';
  const r=typeof user==='string'?user:(user&&user.role);
  const own=r==='owner'?'#/admin':(r==='manager'||r==='staff')?'#/manager':'#/account';
  // Server home is honoured only when it is this role's own home —
  // a stale/tampered home can never route a customer into a
  // dashboard (or an admin into a customer page) and loop.
  if(user&&typeof user==='object'&&user.home===own) return user.home;
  return own; }
function roleHomeLabel(user){ const r=typeof user==='string'?user:(user&&user.role);
  return r==='owner'?'Admin dashboard':managerPending(user)?'Approval pending':r==='manager'?'Manager dashboard':r==='staff'?'Staff dashboard':'My account'; }
function roleBadgeHtml(user){ const u=user||me; if(!u) return '';
  return `<span class="role-badge role-${esc(u.role)}">${esc(roleLabelOf(u))}</span>`; }
function wrongRolePanel(areaLabel){
  return `<h1>${esc(areaLabel)}</h1><div class="panel"><p>You are signed in as <b>${esc(me.name)}</b> ${roleBadgeHtml()} — this area is not part of your ${esc(roleLabelOf(me).toLowerCase())} account, so it stays hidden.</p><p><a class="btn" href="${roleHomeHash(me)}">Go to ${esc(roleHomeLabel(me))}</a> <a class="btn" href="#/account" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Profile &amp; settings</a></p></div>`; }
function applyLanguage(){ const ur=prefs.language==='ur';
  document.documentElement.lang=ur?'ur':'en'; document.documentElement.dir=ur?'rtl':'ltr';
  document.querySelectorAll('[data-bnav]').forEach(a=>{ const k=a.dataset.bnav; const dict=ur?NAV_UR:NAV_EN; if(!dict[k])return;
    const lbl=a.querySelector('[data-bnav-label]')||a.querySelector('span:last-child'); if(!lbl)return;
    lbl.innerHTML=dict[k]+(k==='cart'?'<span class="cart-count"></span>':''); });
  updateCartNav(); }
function paintLocation(){ const name=state.city||'All Pakistan';
  const ct=document.getElementById('deliverCityText');
  if(ct){ ct.textContent=name; ct.title=name; }
  const btn=document.getElementById('deliverCityBtn');
  if(btn){ btn.setAttribute('aria-label','Choose location, currently '+name); btn.title='Location: '+name; } }
function applyPrefs(){ applyTheme(); applyLanguage(); paintLocation();
  if(!prefs.location&&state.city){ state.city=''; try{localStorage.removeItem('zaiqa-city');}catch(e){} }
  paintLocation(); }
function savePrefsLocal(){ try{ localStorage.setItem('zaiqa-theme',prefs.theme);
  localStorage.setItem('zaiqa-language',prefs.language);
  localStorage.setItem('zaiqa-location',prefs.location?'on':'off');
  localStorage.setItem('zaiqa-notifications',prefs.notifications?'on':'off'); }catch(e){} }
let prefsSyncedFor=null;
function syncPrefsFromUser(force){ if(!me)return;
  const key=String(me.id||me.email||'');
  if(!force&&prefsSyncedFor===key)return; prefsSyncedFor=key;
  if(force&&me.theme_preference)prefs.theme=me.theme_preference; else if(!localStorage.getItem('zaiqa-theme')&&me.theme_preference)prefs.theme=me.theme_preference;
  if(me.language_preference)prefs.language=me.language_preference;
  if(me.location_enabled!==undefined)prefs.location=!!me.location_enabled;
  if(me.notifications_enabled!==undefined)prefs.notifications=!!me.notifications_enabled;
  if(me.ai_enabled!==undefined)prefs.ai=!!me.ai_enabled;
  savePrefsLocal(); applyPrefs(); }
applyPrefs();

// ---- Offline requirements (v1.4.20) -------------------------------------
// Guest/new user offline: cached home, restaurants, menus, plans,
// download/help, cached search and a local cart draft. Login, register,
// payment and approvals need internet; an order can only be saved as a
// queued intent, never shown as placed.
// Permanent CUSTOMER offline: their own cached profile, saved
// places, cart and last orders/track snapshot. Manager/staff/admin
// dashboards are NEVER cached or restored offline (security fix
// v1.4.24): they need a live server session + role, every time. Safe edits and
// order intents queue as drafts and sync on reconnect. Approvals,
// payments and order-status changes are blocked offline, always.
// Snapshots live only on this device, are stamped, and are cleared on
// logout / account deletion / a different account signing in.
let meServerVerified=false; // true only when /api/auth/me answered live (not offline snapshot)
const OFF_SNAP_KEY='zaiqa-offline-snapshot-v1';
const OFF_QUEUE_KEY='zaiqa-offline-queue-v1';
let offOnline = navigator.onLine !== false;
let offSyncing = false;
function offLoad(key, fallback){ try{ const v=JSON.parse(localStorage.getItem(key)||'null'); return v==null?fallback:v; }catch(e){ return fallback; } }
function offSave(key, value){ try{ localStorage.setItem(key, JSON.stringify(value)); }catch(e){ /* storage full: offline copy is best-effort */ } }
function offSnapshot(){ const s=offLoad(OFF_SNAP_KEY,null); return (s&&typeof s==='object')?s:{at:0,public:{},private:null,track:null}; }
function offQueue(){ const q=offLoad(OFF_QUEUE_KEY,[]); const fresh=(Array.isArray(q)?q:[]).filter(x=>Date.now()-(x.at||0)<7*24*3600*1000); if(fresh.length!==(Array.isArray(q)?q.length:0)) offSave(OFF_QUEUE_KEY,fresh); return fresh; }
function offOwnerKey(user){ const u=user||me; return u?String(u.id||u.email||''):''; }
function offStamp(at){
  if(!at) return 'not saved yet';
  const d=new Date(at); if(isNaN(d)) return 'not saved yet';
  return d.toLocaleString('en-PK',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
}
function offStaleNote(at){
  if(!at) return 'Nothing was saved on this device yet — connect once to save an offline copy.';
  const age=Date.now()-at;
  if(age>24*3600*1000) return '⚠ This saved copy is over a day old — prices, hours and status may have changed. Connect to refresh before relying on it.';
  if(age>3600*1000) return '⚠ Saved over an hour ago — prices, hours and status may have changed since.';
  return 'Saved copy from this device. Prices, hours and status are confirmed when you reconnect.';
}
function offRoleLabel(){
  if(!me) return 'Guest';
  return {customer:'Customer',manager:'Manager',staff:'Staff',owner:'Admin'}[me.role]||me.role;
}
function offBannerHtml(){
  const snap=offSnapshot(); const q=offQueue();
  const at=(snap.private&&snap.private.at)||snap.at||0;
  if(offOnline){
    if(!q.length) return '';
    return `<b>Back online — ${q.length} saved draft${q.length===1?'':'s'} waiting to sync.</b> <span>${esc(offStaleNote(at))}</span> <button type="button" class="small" onclick="syncOfflineQueue()">Sync now</button>`;
  }
  const who=me?('Signed in as '+offRoleLabel()+' — showing your saved profile'+(me.role==='customer'?', saved places, cart and last orders' :'')+'.')
    :'Guest — showing saved restaurants, menus, plans and help. Login, register and payment need internet.';
  return `<b>📴 You are offline.</b> <span>${esc(who)} Last updated: <b>${esc(offStamp(at))}</b>. ${esc(offStaleNote(at))}${q.length?(' '+q.length+' draft'+(q.length===1?'':'s')+' saved on this device will sync when you reconnect — nothing is placed, paid or approved yet.'):''}</span>`;
}
function renderOfflineBanner(){
  let bar=document.getElementById('offlineBanner');
  if(!bar){ bar=document.createElement('div'); bar.id='offlineBanner'; bar.setAttribute('role','status'); bar.setAttribute('aria-live','polite');
    const main=document.querySelector('main')||document.body; main.parentNode.insertBefore(bar, main); }
  const html=offBannerHtml();
  bar.innerHTML=html; bar.hidden=!html;
  document.body.classList.toggle('is-offline', !offOnline);
  applyOfflineGuards();
}
// Decision buttons must never work offline, even from a cached
// dashboard: approvals, payments, order-status changes, deletes,
// password/account changes and uploads all need a live server check.
const OFF_FORBIDDEN_TEXT=/^(approve|reject|suspend|unsuspend|activate|verify|mark|assign|delete|remove staff|revoke|pay|submit payment|change password|delete my account|log in|login|register|create account|send code|verify &|reset password|forgot)/i;
function applyOfflineGuards(){
  if(offOnline){ document.querySelectorAll('[data-offline-disabled]').forEach(btn=>{btn.disabled=false;delete btn.dataset.offlineDisabled;btn.removeAttribute('title');btn.textContent=btn.textContent.replace(/ \(needs internet\)$/,'');});
    document.querySelectorAll('#app input[type="file"]').forEach(inp=>{inp.disabled=false;inp.removeAttribute('title');}); return; }
  document.querySelectorAll('#app button, #app input[type="submit"]').forEach(btn=>{
    const label=(btn.textContent||btn.value||'').trim();
    const oc=btn.getAttribute('onclick')||'';
    const forbidden=OFF_FORBIDDEN_TEXT.test(label)
      || /adminVendor|adminPay|adminUpd|adminReport|adminReview|adminCert|adminGallery|adminUser|adminVerify|adminMark|adminAssign|adminDelete|adminPlan|mgrOrderNext|orderNext\(|revokeStaff/.test(oc);
    if(forbidden && !btn.disabled){ btn.disabled=true; btn.dataset.offlineDisabled='1';
      btn.title='Needs internet — approvals, payments and status changes cannot be done offline.';
      if(!/\(offline\)/.test(label)) btn.textContent=label+' (needs internet)'; }
  });
  document.querySelectorAll('#app input[type="file"]').forEach(inp=>{ inp.disabled=true; inp.title='Uploads need internet.'; });
}
new MutationObserver(()=>{ if(!offOnline) applyOfflineGuards(); }).observe(document.documentElement,{childList:true,subtree:true});
function offClearPrivate(){
  const snap=offSnapshot(); snap.private=null; snap.track=null; offSave(OFF_SNAP_KEY,snap);
  try{ localStorage.removeItem(OFF_QUEUE_KEY); }catch(e){}
  renderOfflineBanner();
}
function offStorePublic(patch){
  const snap=offSnapshot(); snap.public=Object.assign({},snap.public,patch); snap.at=Date.now(); offSave(OFF_SNAP_KEY,snap);
}
function offStorePrivate(patch){
  if(!me || me.role!=='customer') return; // privileged data never cached
  const snap=offSnapshot(); const key=offOwnerKey();
  if(!snap.private || snap.private.ownerKey!==key) snap.private={ownerKey:key,role:me.role};
  snap.private=Object.assign({},snap.private,patch,{ownerKey:key,role:me.role,at:Date.now()});
  offSave(OFF_SNAP_KEY,snap);
}
function offPurgePrivileged(){
  // One-time + ongoing purge: any manager/staff/admin profile or
  // dashboard data saved by older versions is deleted from this
  // device and never written again.
  const snap=offSnapshot(); let dirty=false;
  if(snap.private && (snap.private.role!=='customer' || snap.private.dashboard)){ snap.private=null; snap.track=null; dirty=true; }
  if(dirty) offSave(OFF_SNAP_KEY,snap);
}
offPurgePrivileged();
function offPrivateData(){
  offPurgePrivileged();
  const snap=offSnapshot();
  if(snap.private && Date.now()-(snap.private.at||0)>24*3600*1000){ snap.private=null; snap.track=null; offSave(OFF_SNAP_KEY,snap); return null; }
  // Customer snapshot only, and only for that same signed-in customer
  // (or the offline customer restore in /api/auth/me below). A guest
  // or a different account never receives another user's private data.
  if(!snap.private || snap.private.role!=='customer') return null;
  if(me && snap.private.ownerKey!==offOwnerKey()) return null;
  return snap.private;
}
function offStripPrivate(data){
  const drop=/^(customer_phone|customer_address|delivery_address|phone|address|email|tracking_token_hash|tracking_code|reporter|contact|proof_url|file_url|admin_note)$/;
  if(Array.isArray(data)) return data.map(offStripPrivate);
  if(data&&typeof data==='object'){ const o={}; for(const [k,v] of Object.entries(data)){ if(!drop.test(k)) o[k]=offStripPrivate(v); } return o; }
  return data;
}
// Which mutations may queue as drafts, and which are blocked outright.
function offQueueKind(method, path){
  if(method==='POST' && path==='/api/order-intents') return 'order';
  if(method==='POST' && path==='/api/saved') return 'saved';
  if(method==='DELETE' && path==='/api/saved') return 'saved';
  if(method==='PATCH' && path==='/api/auth/profile') return 'profile';
  if(method==='POST' && path==='/api/notifications/read') return 'notifications';
  if(method==='POST' && /^\/api\/notifications\/\d+\/read$/.test(path)) return 'notifications';
  if(method==='POST' && (path==='/api/contact'||path==='/api/reports'||path==='/api/newsletter')) return 'message';
  if(method==='POST' && path==='/api/reviews') return 'review';
  if(/^\/api\/manager\/vendors\/\d+$/.test(path) && method==='PATCH') return 'manager-edit';
  if(/^\/api\/manager\/vendors\/\d+\/menu$/.test(path) && (method==='POST'||method==='PATCH')) return 'manager-edit';
  if(/^\/api\/manager\/vendors\/\d+\/hours$/.test(path) && method==='PUT') return 'manager-edit';
  if(path==='/api/manager/vendors' && method==='POST') return 'manager-edit';
  return null;
}
function offBlockedReason(method, path){
  if(path.indexOf('/api/auth/')===0) return 'Login, register and password changes need internet — your saved copy stays on this device meanwhile.';
  if(path.indexOf('/api/admin/')===0) return 'Admin area needs internet and a live sign-in — it is never shown from a saved copy.';
  if(/payments|certificates|gallery|staff|uploads/.test(path)) return 'Payments, certificates, photos and staff changes need internet and a live check — nothing was submitted.';
  if(/order-intents/.test(path)) return 'Order status changes need internet — customers must never see a status the server has not recorded.';
  if(method==='DELETE') return 'Deleting needs internet so it really happens — nothing was deleted offline.';
  return 'This needs internet — nothing was sent. Your saved copy and cart draft stay on this device.';
}
function offJsonResponse(data, status){
  return new Response(JSON.stringify(data),{status:status||200,headers:{'Content-Type':'application/json','X-Zaiqa-Offline':'1'}});
}
function offQueueDraft(method, path, body){
  const kind=offQueueKind(method,path);
  if(!kind) return null;
  if(kind==='review' && body && body.photo_key) return null; // photo reviews need a live upload check
  const q=offQueue();
  const id=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():('zq-off-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10));
  // Same order draft tapped twice = one queued intent, not two orders.
  if(kind==='order' && body && body.client_request_id && q.some(x=>x.kind==='order'&&x.body&&x.body.client_request_id===body.client_request_id)){
    return {queued:true,duplicate:true,note:'This order draft is already saved on this device — it will be sent once when you reconnect. It is NOT placed yet.'};
  }
  q.push({id,at:Date.now(),kind,method,path,body:body||{},ownerKey:offOwnerKey()});
  offSave(OFF_QUEUE_KEY,q); renderOfflineBanner();
  const notes={
    order:'📴 Saved as an order draft on this device — NOT placed yet. It will be sent to Zaiqa when you reconnect, then you confirm with the restaurant on WhatsApp.',
    'manager-edit':'📴 Saved as a draft on this device — it will sync when you reconnect. Customers still see the live listing until then.',
    saved:'📴 Saved on this device — will sync when you reconnect.',
    profile:'📴 Settings draft saved on this device — will sync when you reconnect.',
    review:'📴 Review draft saved on this device — will sync when you reconnect.',
    message:'📴 Message draft saved on this device — will sync when you reconnect.',
    notifications:'📴 Will sync when you reconnect.'
  };
  return {queued:true,note:notes[kind]||notes.saved,user:me||undefined,vendors:undefined};
}
function offCachedVendors(params){
  const snap=offSnapshot(); const pub=snap.public||{};
  let list=Array.isArray(pub.vendors)?pub.vendors.slice():[];
  const details=pub.vendorDetails||{};
  const q=(params.get('q')||'').toLowerCase(), cat=params.get('category')||'', city=params.get('city')||'';
  if(city) list=list.filter(v=>String(v.city||'').toLowerCase()===city.toLowerCase());
  if(cat) list=list.filter(v=>String(v.category||'').toLowerCase()===cat.toLowerCase());
  if(q) list=list.filter(v=>{
    const menu=((details[v.id]&&details[v.id].vendor&&details[v.id].vendor.menu)||v.menu||[]);
    const hitMenu=menu.filter(m=>String(m.name||'').toLowerCase().includes(q));
    v=Object.assign({},v,{matched_dishes:hitMenu.map(m=>({name:m.name,price:m.price_pkr}))});
    const hay=[v.name,v.category,v.city,v.area,v.description].join(' ').toLowerCase();
    return hay.includes(q)||hitMenu.length>0;
  }).map(v=>{
    const menu=((details[v.id]&&details[v.id].vendor&&details[v.id].vendor.menu)||[]);
    return Object.assign({},v,{matched_dishes:menu.filter(m=>String(m.name||'').toLowerCase().includes(q)).map(m=>({name:m.name,price:m.price_pkr}))});
  });
  return {vendors:list,offline:true,last_updated:snap.at||0};
}
function offCachedGet(path, params){
  const snap=offSnapshot(); const pub=snap.public||{}; const priv=offPrivateData();
  if(path==='/api/vendors') return offCachedVendors(params);
  if(path==='/api/categories'){
    if(pub.categories) return pub.categories;
    const list=Array.isArray(pub.vendors)?pub.vendors:[];
    const counts={}; list.forEach(v=>{ if(v.category) counts[v.category]=(counts[v.category]||0)+1; });
    return {categories:Object.keys(counts).sort(),counts,total:list.length,offline:true};
  }
  if(path==='/api/plans') return pub.plans||{plans:[],methods:[],offline:true};
  const vm=/^\/api\/vendors\/(\d+)$/.exec(path);
  if(vm){
    const det=(pub.vendorDetails||{})[vm[1]];
    if(det&&det.vendor) return {vendor:det.vendor,offline:true,last_updated:det.at||snap.at||0};
    const listed=(pub.vendors||[]).find(v=>String(v.id)===vm[1]);
    if(listed) return {vendor:Object.assign({menu:[],hours:[],reviews:[],gallery:[],certificates:[]},listed),offline:true,last_updated:snap.at||0,menu_not_saved:true};
    return null;
  }
  if(path==='/api/auth/me'){
    // Permanent CUSTOMER: restore their own saved profile offline.
    // Guest / manager / staff / admin: null — privileged accounts
    // must sign in live; a saved copy must never open a dashboard.
    if(priv&&priv.me&&priv.me.role==='customer') return {user:priv.me,csrf_token:null,offline:true,last_updated:priv.at||0};
    return {user:null,csrf_token:null,offline:true};
  }
  if(path.indexOf('/api/manager/')===0||path.indexOf('/api/admin/')===0) return null; // never cached, never restored
  if(path==='/api/health') return {ok:true,offline:true,email_codes_available:false};
  if(!priv) return null;
  if(path==='/api/saved'&&priv.saved) return priv.saved;
  if(path==='/api/account/orders'&&priv.orders) return priv.orders;
  if(path==='/api/notifications'&&priv.notifications) return priv.notifications;
  return null;
}
function offRememberGet(path, params, data){
  if(!data||typeof data!=='object') return;
  if(path==='/api/vendors' && !params.get('q') && !params.get('category') && !params.get('city') && Array.isArray(data.vendors)){
    offStorePublic({vendors:data.vendors});
    // Save menus too, so a guest who only opened Home can still browse
    // menus offline. Small directory: cap the prefetch.
    setTimeout(()=>data.vendors.slice(0,12).forEach(v=>{
      const snap=offSnapshot();
      if(snap.public&&snap.public.vendorDetails&&snap.public.vendorDetails[v.id]) return;
      offRawFetch('/api/vendors/'+v.id,{credentials:'include'}).then(r=>r.json()).then(j=>{
        if(j&&j.vendor){ const s=offSnapshot(); const det=Object.assign({},(s.public||{}).vendorDetails||{});
          det[v.id]={vendor:j.vendor,at:Date.now()}; offStorePublic({vendorDetails:det}); }
      }).catch(()=>{});
    }),1500);
    return;
  }
  if(path==='/api/categories'){ offStorePublic({categories:data}); return; }
  if(path==='/api/plans'){ offStorePublic({plans:data}); return; }
  const vm=/^\/api\/vendors\/(\d+)$/.exec(path);
  if(vm&&data.vendor){ const snap=offSnapshot(); const det=Object.assign({},(snap.public||{}).vendorDetails||{});
    det[vm[1]]={vendor:data.vendor,at:Date.now()}; offStorePublic({vendorDetails:det}); return; }
  if(path==='/api/auth/me'){
    if(data.user && data.user.role!=='customer'){
      // Privileged session: keep NOTHING private on this device.
      offPurgePrivileged(); const snap=offSnapshot();
      if(snap.private){ snap.private=null; snap.track=null; offSave(OFF_SNAP_KEY,snap); }
      return;
    }
    if(data.user){
      const prev=offPrivateData();
      if(prev&&prev.ownerKey&&prev.ownerKey!==String(data.user.id||data.user.email||'')) offClearPrivate();
      const keep={id:data.user.id,name:data.user.name,email:data.user.email,phone:data.user.phone,role:data.user.role,
        theme_preference:data.user.theme_preference,language_preference:data.user.language_preference,
        location_enabled:data.user.location_enabled,notifications_enabled:data.user.notifications_enabled};
      const snap=offSnapshot();
      snap.private=Object.assign({},(snap.private&&snap.private.ownerKey===String(keep.id||keep.email)?snap.private:{}),
        {ownerKey:String(keep.id||keep.email||''),role:keep.role,me:keep,at:Date.now()});
      offSave(OFF_SNAP_KEY,snap);
    } else { const snap=offSnapshot(); if(snap.private){ snap.private=null; snap.track=null; offSave(OFF_SNAP_KEY,snap); } }
    return;
  }
  if(!me) return;
  if(path==='/api/saved'){ offStorePrivate({saved:data}); return; }
  if(path==='/api/account/orders'){ offStorePrivate({orders:offStripPrivate(data)}); return; }
  if(path==='/api/notifications'){ offStorePrivate({notifications:offStripPrivate(data)}); return; }
  // Manager/admin responses are NEVER stored on the device.
}
const offRawFetch = window.fetch.bind(window);
window.fetch = async function(input, init){
  const urlStr=typeof input==='string'?input:(input&&input.url)||'';
  let url; try{ url=new URL(urlStr, location.origin); }catch(e){ return offRawFetch(input,init); }
  if(url.origin!==location.origin || url.pathname.indexOf('/api/')!==0) return offRawFetch(input,init);
  const method=String((init&&init.method)||(input&&input.method)||'GET').toUpperCase();
  const path=url.pathname;
  if(method==='GET'){
    if(!offOnline){
      const cached=offCachedGet(path,url.searchParams);
      if(cached) return offJsonResponse(cached);
      return offJsonResponse({error:'You are offline and this page was not saved on this device yet. Connect once to save it.'},503);
    }
    try{
      const res=await offRawFetch(input,init);
      if(res.headers&&res.headers.get('X-Zaiqa-Offline')){
        offOnline=false; renderOfflineBanner();
        const cached=offCachedGet(path,url.searchParams);
        if(cached) return offJsonResponse(cached);
        return res;
      }
      if(res.ok){ if(!offOnline){ offOnline=true; renderOfflineBanner(); }
        res.clone().json().then(j=>offRememberGet(path,url.searchParams,j)).catch(()=>{}); }
      return res;
    }catch(e){
      offOnline=false; renderOfflineBanner();
      const cached=offCachedGet(path,url.searchParams);
      if(cached) return offJsonResponse(cached);
      throw e;
    }
  }
  // Mutations
  let body=null;
  try{ body=init&&init.body?JSON.parse(init.body):null; }catch(e){ body=null; }
  if(path==='/api/order-track' && !offOnline){
    const snap=offSnapshot(); const priv=offPrivateData();
    const ref=body&&body.reference;
    const fromOrders=priv&&priv.orders&&Array.isArray(priv.orders.orders)
      ?priv.orders.orders.find(o=>String(o.reference)===String(ref)):null;
    if(snap.track&&String(snap.track.reference)===String(ref)) return offJsonResponse(Object.assign({},snap.track,{offline:true,last_updated:snap.track_at||snap.at||0}));
    if(fromOrders) return offJsonResponse(Object.assign({},fromOrders,{offline:true,last_updated:priv.at||0}));
    return offJsonResponse({error:'You are offline — live tracking needs internet. Your last saved order status is in Profile → My orders.'},503);
  }
  if(!offOnline){
    const queued=offQueueDraft(method,path,body);
    if(queued) return offJsonResponse(queued);
    return offJsonResponse({error:offBlockedReason(method,path)},503);
  }
  try{
    const res=await offRawFetch(input,init);
    if(res.ok && path==='/api/order-track'){ res.clone().json().then(j=>{ const s=offSnapshot(); s.track=j; s.track_at=Date.now(); offSave(OFF_SNAP_KEY,s); }).catch(()=>{}); }
    if(res.ok && (path==='/api/auth/logout'||path==='/api/auth/delete-account')) offClearPrivate();
    return res;
  }catch(e){
    // Connection dropped mid-action: queue safe drafts, block the rest.
    offOnline=false; renderOfflineBanner();
    const queued=offQueueDraft(method,path,body);
    if(queued) return offJsonResponse(queued);
    return offJsonResponse({error:offBlockedReason(method,path)},503);
  }
};
window.syncOfflineQueue=async function(){
  if(offSyncing||!offOnline) return;
  const q=offQueue(); if(!q.length){ renderOfflineBanner(); return; }
  offSyncing=true;
  const left=[]; let synced=0; const orderNotes=[];
  for(const item of q){
    // A draft belongs to the account that made it (guest drafts have no owner).
    if((item.ownerKey && me && item.ownerKey!==offOwnerKey()) || (!item.ownerKey && me && item.kind!=='message')){ left.push(item); continue; }
    try{
      if(!csrfToken && item.kind!=='order') await getCsrf().catch(()=>{});
      const res=await offRawFetch(item.path,{method:item.method,credentials:'include',
        headers:{'Content-Type':'application/json',...(csrfToken?{'X-CSRF-Token':csrfToken}:{})},
        body:JSON.stringify(item.body||{})});
      const j=await res.json().catch(()=>({}));
      if(!res.ok) throw new Error(j.error||('Sync failed ('+res.status+')'));
      synced++;
      if(item.kind==='order'){
        orderNotes.push(j.reference||'');
        for(const k of Object.keys(cart)) delete cart[k]; saveCart();
        try{ sessionStorage.removeItem('zaiqa-order-req'); }catch(e){}
      }
    }catch(e){ left.push(Object.assign({},item,{last_error:e.message})); }
  }
  offSave(OFF_QUEUE_KEY,left); offSyncing=false; renderOfflineBanner();
  if(synced) showToast('✓ '+synced+' offline draft'+(synced===1?'':'s')+' synced.'+(orderNotes.length?(' Order recorded '+(orderNotes[0]||'')+' — open Track order, then confirm with the restaurant on WhatsApp.'):'' ));
  if(left.length) showToast(left.length+' draft'+(left.length===1?'':'s')+' could not sync yet — kept safely on this device.');
  if(synced && typeof render==='function') render();
};
window.addEventListener('offline',()=>{ offOnline=false; renderOfflineBanner(); showToast('📴 Offline — showing your saved copy. Drafts will sync when you reconnect.'); });
window.addEventListener('online',()=>{ offOnline=true; renderOfflineBanner(); showToast('Back online — syncing saved drafts…'); syncOfflineQueue(); });
document.addEventListener('DOMContentLoaded',()=>{ renderOfflineBanner(); if(offOnline&&offQueue().length) syncOfflineQueue(); });
function offlinePanel(){
  if(offOnline && !offQueue().length) return '';
  const snap=offSnapshot(); const at=(snap.private&&snap.private.at)||snap.at||0; const q=offQueue();
  const lines=me
    ? (me.role==='customer'
      ? 'Offline you can see your profile, saved places, cart draft and last orders, search saved restaurants/menus, and save an order draft. It syncs on reconnect — never shown as placed before that.'
      : 'Manager, staff and admin dashboards need internet and a live sign-in — they are never shown from a saved copy. Menu/detail edits save as drafts and sync on reconnect.')
    : 'Offline as a guest you can browse saved restaurants, menus, plans, download and help, search the saved copy, and keep a cart draft. Login, register and payment need internet; an order can only be saved as a draft.';
  return `<div class="panel offline-panel"><h3>${offOnline?'Saved drafts waiting to sync':'You are offline — saved copy'}</h3><p>${esc(lines)}</p><p>Last updated ${esc(offStamp(at))}. ${esc(offStaleNote(at))}${q.length?(' '+q.length+' draft(s) waiting to sync.'):''}</p></div>`;
}


const DAY_NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const FALLBACK_IMG = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80';
// Generic category food photos (Unsplash, same licensed pattern as the
// category circles) — used ONLY as clearly-labelled illustrative art,
// never presented as a specific restaurant's own photo.
const CAT_HERO = {
  'Desi':'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=900&q=80',
  'BBQ':'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=80',
  'Karahi':'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=900&q=80',
  'Fast Food':'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80',
  'Sweets':'https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=900&q=80',
  'Chinese':'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&w=900&q=80',
  'Bakery':'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=900&q=80',
  'Beverages':'https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=900&q=80',
};
const CAT_PHOTOS = {
  'All': 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=200&q=80',
  'Desi': 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=200&q=80',
  'BBQ': 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=200&q=80',
  'Karahi': 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=200&q=80',
  'Fast Food': 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=200&q=80',
  'Sweets': 'https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=200&q=80',
  'Chinese': 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&w=200&q=80',
  'Bakery': 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=200&q=80',
  'Beverages': 'https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=200&q=80',
};
const DEAL_PHOTOS = {
  'Basic': 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80',
  'Premium': 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=800&q=80',
  'Featured': 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=800&q=80',
};
function encArg(s){return encodeURIComponent(String(s==null?'':s)).replace(/'/g,'%27').replace(/"/g,'%22')}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function safeUrl(u){ try{ const x=new URL(String(u||'')); return (x.protocol==='https:'||x.protocol==='http:')?x.href:''; }catch(e){ return ''; } }
function safeImgSrc(u){
  const x=String(u||'');
  if(x.startsWith('/api/uploads')||x.startsWith('/placeholder.svg')) return x;
  return safeUrl(x);
}
function imgTag(src, cls, alt, eager){
  const url=safeImgSrc(src)||FALLBACK_IMG;
  return `<img src="${esc(url)}" class="${cls||''}" alt="${esc(alt||'Food photo')}" width="800" height="520" loading="${eager?'eager':'lazy'}"${eager?' fetchpriority="high"':''} decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">`;
}
function halalBadge(v){
  if(v.halal_verified) return '<span class="badge halal">✓ Halal verified by Zaiqa</span>';
  if(v.halal_declared) return '<span class="badge">Halal — as listed by restaurant (not independently verified)</span>';
  return '<span class="badge warn">Halal status not verified</span>';
}
function trustPassportHtml(v){
  const certs=(v.certificates||[]).filter(c=>c&&c.cert_type);
  const rows=certs.length?certs.map(c=>`<li><b>${esc(c.cert_type)}</b> — approved by Zaiqa${c.issuing_authority?(' · '+esc(c.issuing_authority)):''}${c.expires_at?(' · expires '+esc(String(c.expires_at).slice(0,10))):''}${c.decided_at?(' · verified '+esc(String(c.decided_at).slice(0,10))):''}</li>`).join('')
    :'<li>No approved food certificate on public record yet — document itself stays private when submitted.</li>';
  return `<div class="trust-passport" aria-label="Trust Passport"><h3>🛡 Trust Passport</h3><ul>${rows}</ul>
  <p><span class="badge halal">Rs 0 order commission</span> <span class="badge">Direct Price Promise</span></p>
  <p class="muted">Zaiqa takes no cut from your order. Menu price should match the counter price — if it does not, report the listing and we will check the badge.</p></div>`;
}
function dishMeta(m){
  const t=String((m.name||'')+' '+(m.description||'')).toLowerCase();
  const servesMatch=t.match(/serves?\s*(\d+)(?:\s*[-–]\s*(\d+))?/)||t.match(/(\d+)\s*(?:logon|persons?|people)\s*(?:ke liye|for)?/);
  const serves=servesMatch?Number(servesMatch[2]||servesMatch[1]):null;
  const spice=/extra spicy|very spicy|tez mirchi/.test(t)?'Extra spicy':/spicy|mirchi|masala/.test(t)?'Spicy':/mild|kam mirchi/.test(t)?'Mild':null;
  const bits=[];
  if(serves) bits.push('Serves '+serves);
  if(spice) bits.push(spice);
  if(serves&&Number(m.price_pkr)>0) bits.push('≈ PKR '+Math.round(Number(m.price_pkr)/serves)+' per person');
  return bits.length?('<br><span class="dish-meta">'+bits.map(esc).join(' · ')+'</span>'):'';
}
function budgetFinderHtml(list){
  return `<section class="panel budget-finder" aria-label="Budget Dastarkhwan Finder"><h2>Budget Dastarkhwan Finder</h2>
  <p class="muted">“Rs 1,500 mein 4 log” — enter budget and people. We show places whose dishes start within your per-person budget. Delivery fee is confirmed by the restaurant.</p>
  <form class="budget-form" onsubmit="budgetFind(event)" novalidate><label>Budget (PKR)<input id="budgetAmt" type="number" min="100" max="1000000" step="50" value="1500" required oninput="budgetStale()"></label>
  <label>People<input id="budgetPeople" type="number" min="1" max="50" step="1" value="4" required oninput="budgetStale()"></label>
  <button class="btn" type="submit">Find my dastarkhwan</button></form><div id="budgetOut" aria-live="polite"></div></section>`;
}
window.budgetStale=()=>{ const out=document.getElementById('budgetOut');
  if(out&&out.innerHTML) out.innerHTML='<p class="muted" role="status">Budget changed — select Find my dastarkhwan for fresh results.</p>'; };
window.budgetFind=async(e)=>{ e.preventDefault();
  const amtEl=document.getElementById('budgetAmt'), pplEl=document.getElementById('budgetPeople');
  const budget=Number(amtEl.value), people=Number(pplEl.value);
  const out0=document.getElementById('budgetOut');
  const bad=(el,msg)=>{ el.setAttribute('aria-invalid','true'); if(out0)out0.innerHTML='<p class="err" role="alert">'+msg+'</p>'; el.focus(); };
  amtEl.removeAttribute('aria-invalid'); pplEl.removeAttribute('aria-invalid');
  if(!Number.isFinite(budget)||budget<100||budget>1000000) return bad(amtEl,'Enter a budget between PKR 100 and PKR 1,000,000.');
  if(!Number.isInteger(people)||people<1||people>50) return bad(pplEl,'Enter people between 1 and 50.');
  const per=Math.floor(budget/people);
  const out=document.getElementById('budgetOut');
  out.innerHTML='<p class="muted" role="status">Finding places within PKR '+per.toLocaleString()+' per person…</p>';
  let pool=(allVendorsCache&&allVendorsCache.length?allVendorsCache:vendorsCache)||[];
  // Pool on a city-filtered home is only that city; Budget Finder must
  // search all Pakistan, so fetch the full catalogue when cache is thin.
  // Always try the full catalogue first: a city-filtered cache with
  // one real place silently limited Budget Finder to that city.
  // Offline/fetch failure keeps the cached pool (honest fallback).
  try{ const j=await fetch('/api/vendors').then(r=>r.json());
    const all=(j.vendors||[]).map(normalizeVendor); if(all.length){ pool=all; allVendorsCache=all; } }catch(err){}
  const priced=pool.filter(v=>v.price_from_pkr!=null&&Number(v.price_from_pkr)>0);
  const fits=priced.filter(v=>!v.is_sample&&Number(v.price_from_pkr)<=per&&Number(v.min_order_pkr||0)<=budget)
    .sort((a,b)=>Number(a.price_from_pkr)-Number(b.price_from_pkr)).slice(0,6);
  // No real restaurant fits yet (today: only SAMPLE listings exist).
  // Never a dead zero: show fitting SAMPLE previews, clearly labelled
  // preview-only/ordering-off, plus the closest starting price.
  const sampleFits=priced.filter(v=>v.is_sample&&Number(v.price_from_pkr)<=per)
    .sort((a,b)=>Number(a.price_from_pkr)-Number(b.price_from_pkr)).slice(0,6);
  const closest=priced.slice().sort((a,b)=>Number(a.price_from_pkr)-Number(b.price_from_pkr))[0];
  const row=v=>'<p><a href="#/vendor/'+v.id+'"><b>'+esc(v.name)+'</b></a> · '+esc(v.city||'')+' · dishes from PKR '+Number(v.price_from_pkr).toLocaleString()+' · estimated '+people+' × from-price = PKR '+(Number(v.price_from_pkr)*people).toLocaleString()+(v.is_sample?' · <b>Sample preview — ordering off</b>':'')+'</p>';
  out.innerHTML='<p><b>PKR '+per.toLocaleString()+' per person</b> for '+people+' people (PKR '+budget.toLocaleString()+' total).</p>'
    +(fits.length?fits.map(row).join('')
    :sampleFits.length?'<p class="muted">No real restaurant is listed within that budget yet — these sample previews fit, so you can see how it will work. Ordering is off for samples.</p>'+sampleFits.map(row).join('')
    :closest?'<p class="muted">Nothing starts within PKR '+per.toLocaleString()+' per person yet. Closest listed starting price is PKR '+Number(closest.price_from_pkr).toLocaleString()+' at '+esc(closest.name)+' — try about PKR '+(Number(closest.price_from_pkr)*people).toLocaleString()+' for '+people+' people.</p>'
    :'<p class="muted">No priced places are listed yet. <a href="#/offers">Own a restaurant? List it</a> so budget search can find you.</p>');
};
function vendorVisual(v, cls){
  const photo=safeImgSrc(v.primary_image_url)||safeImgSrc(v.banner_url);
  if(photo) return imgTag(photo, cls||'vimg', v.name+' — restaurant photo');
  if(v.is_sample){
    // Decent front-page picture, honestly labelled: a generic category
    // food photo, never claimed as this (sample) restaurant's own.
    const pool=[CAT_HERO[v.category]||FALLBACK_IMG,...Object.values(CAT_HERO).filter(x=>x!==CAT_HERO[v.category])]; const art=pool[Math.abs(Number(v.id)||0)%pool.length];
    return `<span class="sample-art ${cls||''}">${imgTag(art, cls||'vimg', 'Illustrative '+(v.category||'food')+' photo — sample listing, not a real restaurant')}<span class="sample-ribbon">Sample photo</span></span>`;
  }
  const initial=esc((v.category||'Z').trim()[0]||'Z');
  return `<div class="vendor-placeholder ${cls||''}" role="img" aria-label="${esc(v.name)} — no photo provided"><span class="vp-initial">${initial}</span><span class="vp-label">${esc(v.category||'Food')} · ${esc(v.city||'Pakistan')}<br><small>Photo coming soon</small></span></div>`;
}
async function getCsrf(){
  // Vercel API: the session CSRF token rides on /api/auth/me.
  const r = await fetch('/api/auth/me', {credentials:'include'});
  const j = await r.json(); csrfToken = j.csrf_token || null; return csrfToken;
}
// Normalise Vercel API vendor shapes to the fields this UI was built on.
function normalizeVendor(v){
  if(!v) return v;
  if(!v.ratings) v.ratings = { overall: (v.rating ?? null), count: v.review_count || 0,
    food: v.rating_food ?? null, hygiene: v.rating_hygiene ?? null, value: v.rating_value ?? null, delivery: v.rating_delivery ?? null };
  if(Array.isArray(v.payment_methods)) v.payment_methods = v.payment_methods.join(', ');
  if(v.is_demo === undefined) v.is_demo = !!v.is_sample;
  // closes_at/opens_at come from the API (next real transition). Only
  // derive a fallback for older payloads, and never claim today's
  // opening time after it has passed or on a day marked closed.
  if(v.closes_at===undefined && v.opens_at===undefined && v.hours_today){
    const pkt=new Date(Date.now()+5*3600*1000);
    const mins=pkt.getUTCHours()*60+pkt.getUTCMinutes();
    const toMins=t=>{ const m=/^(\d{1,2}):(\d{2})$/.exec(String(t||'')); return m?Number(m[1])*60+Number(m[2]):null; };
    if(v.open_now && v.hours_today.close_time) v.closes_at=v.hours_today.close_time;
    else if(!v.open_now && v.open && !v.hours_today.closed){
      const o=toMins(v.hours_today.open_time);
      if(o!==null && o>mins){ v.opens_at=v.hours_today.open_time; v.opens_in_days=0; }
    }
  }
  if(Array.isArray(v.hours)) v.hours = v.hours.map(h => ({
    day: (h.day !== undefined ? h.day : h.day_of_week),
    open: h.open || h.open_time, close: h.close || h.close_time, closed: !!h.closed }));
  if(Array.isArray(v.reviews)) v.reviews = v.reviews.map(r => ({
    customer_name: 'Customer', photo_url: null, admin_reply: null, status: 'active', ...r }));
  if(!Array.isArray(v.gallery)) v.gallery = [];
  if(!Array.isArray(v.certificates)) v.certificates = [];
  if(!Array.isArray(v.menu)) v.menu = [];
  return v;
}
async function fetchPlans(){
  // Vercel API: {plans:[{name,days,price_pkr}], methods:[...]}
  const j = await fetch('/api/plans').then(r=>r.json()).catch(()=>null);
  if(!j || !Array.isArray(j.plans)) return null;
  const plans = {};
  for(const pl of j.plans) plans[pl.name] = { days: pl.days, price: pl.price_pkr, description: pl.description||'' };
  return { plans, methods: j.methods };
}
async function api(method, path, body){
  const opts = { method, credentials:'include', headers:{'Content-Type':'application/json'} };
  if(['POST','PATCH','PUT','DELETE'].includes(method)){
    const exempt = ['/api/auth/login','/api/auth/register-customer','/api/auth/register-manager','/api/auth/verify','/api/auth/request-code','/api/auth/login-verify','/api/auth/manager-setup','/api/auth/forgot-password','/api/auth/reset-password','/api/auth/admin-setup','/api/auth/logout'].includes(path);
    if(!exempt){ if(!csrfToken) await getCsrf(); opts.headers['X-CSRF-Token']=csrfToken; }
    if(body!==undefined) opts.body = JSON.stringify(body);
  }
  let r;
  try{ r = await fetch(path, opts); }
  catch(e){ throw new Error(navigator.onLine===false
    ? 'You appear to be offline — check your connection and try again.'
    : 'Could not reach Zaiqa — check your connection and try again in a minute.'); }
  // Never surface a raw/non-JSON body (e.g. a platform 500 page) to
  // the user as a raw error: map it to a friendly, honest message.
  const raw = await r.text().catch(()=>'');
  let j=null; try{ j=JSON.parse(raw); }catch(e){}
  if(!j || typeof j!=='object') j={error: r.status>=500
    ? 'Something went wrong on our side. Please try again in a minute.'
    : 'That request could not be completed. Please try again.'};
  if(r.status===401 && j.code==='sign_in_required'){
    // Server says no valid session (expired / revoked / suspended):
    // never keep showing private data, and leave private routes for
    // the one Login page. Wrong-password/code 401s carry no such
    // code and never clear a live session.
    me=null; csrfToken=null; meServerVerified=false; offClearPrivate(); clearPrivilegedUi();
    if(/^#\/(manager|manager-pending|admin|account|saved|staff)/.test(location.hash)) location.hash='#/login';
  }
  if(r.status===403 && j.code==='certificate_pending'){
    // Certificate expired / was rejected mid-session: the account
    // is still signed in, but only the pending page is open now.
    if(me&&me.role==='manager'){ me.certificate_approved=false;
      me.certificate_status=(j.food_certificate&&j.food_certificate.status)||me.certificate_status;
      me.home='#/manager-pending'; }
    if(location.hash!=='#/manager-pending') location.hash='#/manager-pending';
  }
  // 403 wrong_role: signed in, wrong area — session stays valid;
  // the wrong-role panel routes to the account's own home.
  if(!r.ok){ const e=new Error(j.error || ('Request failed ('+r.status+')')); e.status=r.status; e.code=j.code||null; e.home=j.home||null; throw e; }
  return j;
}
async function refreshMe(){
  try{ const j = await fetch('/api/auth/me',{credentials:'include'}).then(r=>r.json());
    me=j.user; csrfToken=j.csrf_token||null;
    meServerVerified = !j.offline && offOnline;
    if(!meServerVerified && me && me.role!=='customer'){ me=null; csrfToken=null; } // privileged never from snapshot
    if(meServerVerified && !me){ offClearPrivate(); clearPrivilegedUi(); } // session expired/logged out server-side: wipe private copy
  }catch(e){ me=null; meServerVerified=false; }
  syncPrefsFromUser();
  const av = document.getElementById('avatarBox');
  if(av) av.textContent = me ? (me.name||'Z').trim()[0].toUpperCase() : 'Z';
  updateBellDot();
  if (me && me.role === 'customer') { try { const j = await fetch('/api/saved', {credentials:'include'}).then(r=>r.json()); savedIds = new Set((j.vendors||[]).map(v=>v.id)); } catch(e){ savedIds = new Set(); } }
  else savedIds = new Set();
}
// Notifications bell (v1.4.46): one proper position in the header,
// before the account button, signed-in only. Unread count badge,
// dropdown list, tap an item -> marked read + opens the exact item
// (order / review / saved restaurant / dashboard tab). A manager
// still pending certificate approval never sees this header bell —
// their only bell is top-right on the pending page.
let notifCache=[], notifUnread=0;
function notifIcon(type){ return ({order_placed:'🧾',order_intent:'🧾',order_status:'🛵',
  review:'⭐',review_posted:'⭐',review_reply:'💬',review_hidden:'⭐',review_restore:'⭐',
  review_delete:'⭐',review_photo:'📷',saved_offer:'🏷️',certificate:'📜',payment:'💳',
  plan_offer:'🏷️',vendor_status:'🏪',vendor_pending:'🏪',gallery:'📷',listing_report:'🚩',
  staff_added:'👥',staff_revoked:'👥',update_request:'✏️',contact:'✉️',
  manager_registered:'🏪',manager_deleted:'🏪'})[type]||'🔔'; }
function notifWhen(ts){ const t=Date.parse(ts||''); if(!t) return '';
  const mins=Math.max(0,Math.floor((Date.now()-t)/60000));
  if(mins<1) return 'just now'; if(mins<60) return mins+'m ago';
  const hrs=Math.floor(mins/60); if(hrs<24) return hrs+'h ago';
  const days=Math.floor(hrs/24); if(days<7) return days+'d ago';
  return String(ts).slice(0,10); }
function notifItemHtml(n){
  return `<button type="button" class="notif-item${n.is_read?'':' unread'}" onclick="openNotification(${n.id})">
    <span class="notif-ico" aria-hidden="true">${notifIcon(n.type)}</span>
    <span class="notif-main"><span class="notif-title">${esc(n.title)}</span>
    ${n.body?`<span class="notif-body">${esc(n.body)}</span>`:''}
    <span class="notif-when">${esc(notifWhen(n.created_at))}</span></span>
    ${n.is_read?'':'<span class="notif-unread-dot" aria-label="Unread"></span>'}</button>`;
}
function paintNotifPanel(){
  const list=document.getElementById('notifList'); if(!list) return;
  list.innerHTML=notifCache.length?notifCache.map(notifItemHtml).join('')
    :'<p class="muted" style="padding:12px">No notifications yet. Order updates, review replies and saved-restaurant offers will appear here.</p>';
  const mark=document.getElementById('notifMarkAll');
  if(mark) mark.hidden=!notifUnread;
}
function paintNotifBadge(){
  const wrap=document.getElementById('notifWrap'), badge=document.getElementById('notifBadge'),
        btn=document.getElementById('notifBtn');
  if(!wrap) return;
  const show=!!me&&!managerPending(me);
  wrap.hidden=!show;
  if(!show){ closeNotifPanel(); return; }
  if(badge){ badge.hidden=!notifUnread;
    badge.textContent=notifUnread>99?'99+':String(notifUnread); }
  if(btn) btn.setAttribute('aria-label','Notifications'+(notifUnread?' ('+notifUnread+' unread)':''));
}
async function updateBellDot(){
  if(!me||managerPending(me)){ notifCache=[]; notifUnread=0; paintNotifBadge(); return; }
  // Offline the cached snapshot is stale: never let it overwrite the
  // optimistic read state from a tap/mark-all queued for sync.
  if(!offOnline&&notifCache.length){ paintNotifBadge(); paintNotifPanel(); return; }
  try{
    const j = await api('GET','/api/notifications');
    notifCache=j.notifications||[]; notifUnread=j.unread||0;
  }catch(e){ /* bell is best-effort only */ }
  paintNotifBadge(); paintNotifPanel();
}
function closeNotifPanel(){ const panel=document.getElementById('notifPanel');
  if(panel) panel.hidden=true;
  document.getElementById('notifBtn')?.setAttribute('aria-expanded','false'); }
document.getElementById('notifBtn')?.addEventListener('click',async e=>{
  e.stopPropagation();
  const panel=document.getElementById('notifPanel'); if(!panel) return;
  const opening=panel.hidden;
  closeMenus('notifPanel',false);
  panel.hidden=!opening;
  e.currentTarget.setAttribute('aria-expanded',opening?'true':'false');
  if(opening){ paintNotifPanel(); await updateBellDot(); }
});
document.getElementById('notifMarkAll')?.addEventListener('click',async()=>{
  notifCache.forEach(n=>{ n.is_read=true; }); notifUnread=0;
  paintNotifBadge(); paintNotifPanel();
  try{ await api('POST','/api/notifications/read',{});
    if(offOnline){ await updateBellDot(); loadNotifs(); } }
  catch(e){ alert(e.message); if(offOnline) updateBellDot(); } });
document.getElementById('notifClose')?.addEventListener('click',()=>{
  closeNotifPanel(); document.getElementById('notifBtn')?.focus(); });
document.addEventListener('click',e=>{
  const panel=document.getElementById('notifPanel');
  if(panel&&!panel.hidden&&!e.target.closest('#notifPanel')&&!e.target.closest('#notifBtn')) closeNotifPanel();
});
document.addEventListener('keydown',e=>{ if(e.key!=='Escape') return;
  const panel=document.getElementById('notifPanel');
  if(panel&&!panel.hidden){ closeNotifPanel(); document.getElementById('notifBtn')?.focus(); } });
const notifOpening=new Set();
window.openNotification=async(id)=>{
  if(notifOpening.has(Number(id))) return; // double-tap = one read + one open
  notifOpening.add(Number(id));
  try{
  const n=notifCache.find(x=>Number(x.id)===Number(id));
  const wasUnread=!!(n&&!n.is_read);
  closeNotifPanel();
  // Optimistic exact-one: only this item flips, badge drops by one at
  // once (offline the read queues and syncs; the stale cached list
  // must not bring the badge back).
  if(n) n.is_read=true;
  if(wasUnread) notifUnread=Math.max(0,notifUnread-1);
  paintNotifBadge(); paintNotifPanel();
  let serverLink=null;
  try{ const r=await api('POST','/api/notifications/'+id+'/read',{});
    if(r&&r.link) serverLink=r.link; }catch(e){}
  if(offOnline) await updateBellDot();
  // Pending owner stays on the pending page until approved; an
  // approval notice unlocks the dashboard instead of navigating out.
  if(managerPending(me)){ await refreshMe();
    if(me&&me.certificate_approved){ document.body.classList.remove('manager-pending-lock');
      location.hash='#/manager'; }
    render(); return; }
  const raw=(n&&n.link)||serverLink||'';
  const link=/^#\/[A-Za-z0-9_\-\/?=&%]*$/.test(raw)?raw:null;
  if(link){ if(location.hash===link) render(); else location.hash=link; }
  else if(me) location.hash=roleHomeHash(me);
  }finally{ notifOpening.delete(Number(id)); }
};
// Keep the badge honest while the app stays open.
setInterval(()=>{ if(me&&!document.hidden) updateBellDot(); },60000);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) updateBellDot(); });
window.addEventListener('focus',()=>updateBellDot());
// ---- Grouped menus (v1.4.51): one specific button, options inside ----
// Secondary/distributed actions live inside ONE clearly labelled menu
// (header Account menu; Manage/More menus on cards, rows and profile).
// Primary actions (Browse, Cart, Orders, Search, location, For
// restaurants, approve/reject, order next-step) stay visible outside.
// Every menu: aria-haspopup/expanded/controls, Esc + outside-tap close
// with focus return, arrow/Home/End keys, one open at a time.
let menuSeq=0;
function menuButton(label, itemsHtml, cls){
  const id='zqMenu'+(++menuSeq);
  return `<span class="manage-menu"><button type="button" class="small ghost manage-btn ${cls||''}" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}" data-menu-btn="${id}">${esc(label)}<span aria-hidden="true"> ▾</span></button><span class="manage-list" id="${id}" role="menu" hidden>${itemsHtml}</span></span>`;
}
function actionRow(primary,manage,label){return `<span class="action-row">${primary||''}${manage?menuButton(label||'Manage',manage):''}</span>`;}
function closeMenus(exceptId,focusBack){
  document.querySelectorAll('.manage-list:not([hidden])').forEach(list=>{
    if(exceptId&&list.id===exceptId) return;
    list.hidden=true; list.removeAttribute('style');
    const btn=document.querySelector('[data-menu-btn="'+list.id+'"]');
    if(btn){ btn.setAttribute('aria-expanded','false'); if(focusBack) btn.focus(); }
  });
  const am=document.getElementById('accountMenu');
  if(am&&!am.hidden&&exceptId!=='accountMenu'){ am.hidden=true;
    const b=document.getElementById('bellBtn');
    if(b){ b.setAttribute('aria-expanded','false'); if(focusBack) b.focus(); } }
  // One open at a time across every header menu, not just Manage/Account:
  // city, theme and notifications close too, aria-expanded reset on each.
  if(exceptId!=='cityMenu'){ const cm=document.getElementById('cityMenu');
    if(cm) cm.hidden=true;
    document.getElementById('deliverCityBtn')?.setAttribute('aria-expanded','false'); }
  if(exceptId!=='themeMenu') closeThemeMenu(false);
  if(exceptId!=='notifPanel') closeNotifPanel();
}
function menuItems(list){ return [...list.querySelectorAll('button:not(:disabled),a[href]')]; }
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-menu-btn]');
  if(btn){
    const list=document.getElementById(btn.dataset.menuBtn); if(!list) return;
    const opening=list.hidden;
    closeMenus(opening?list.id:null,false);
    closeThemeMenu(false); closeNotifPanel();
    list.hidden=!opening;
    btn.setAttribute('aria-expanded',opening?'true':'false');
    // Desktop: fixed placement so table/card overflow never clips the
    // menu; phone uses the bottom-sheet CSS instead.
    if(opening&&window.innerWidth>720){ const r=btn.getBoundingClientRect();
      list.style.position='fixed'; list.style.visibility='hidden'; list.style.left='12px'; list.style.top='12px';
      const mw=Math.min(list.offsetWidth||260,window.innerWidth-24);
      const mh=Math.min(list.scrollHeight||320,window.innerHeight-24);
      list.style.maxHeight=mh+'px'; list.style.overflowY='auto';
      list.style.top=(r.bottom+6+mh>window.innerHeight?Math.max(12,r.top-mh-6):r.bottom+6)+'px';
      list.style.left=Math.max(12,Math.min(r.right-mw,window.innerWidth-mw-12))+'px';
      list.style.right='auto'; list.style.visibility=''; }
    else if(!opening){ list.removeAttribute('style'); }
    if(opening){ menuItems(list).forEach(i=>i.setAttribute('role','menuitem'));
      const first=menuItems(list)[0]; if(first) first.focus(); }
    return;
  }
  const item=e.target.closest('.manage-list button,.manage-list a,.account-menu button,.account-menu a');
  if(item&&item.id!=='updateBtn'){ closeMenus(null,false); return; }
  if(!e.target.closest('.manage-menu')&&!e.target.closest('#accountWrap')) closeMenus(null,false);
});
document.addEventListener('keydown',e=>{
  const list=e.target.closest&&e.target.closest('.manage-list,.account-menu');
  if(e.key==='Escape'){ const open=document.querySelector('.manage-list:not([hidden]),.account-menu:not([hidden])');
    if(open){ closeMenus(null,true); } return; }
  if(!list||list.hidden) return;
  const items=menuItems(list); if(!items.length) return;
  const i=items.indexOf(document.activeElement);
  if(e.key==='ArrowDown'){ e.preventDefault(); items[(i+1)%items.length].focus(); }
  else if(e.key==='ArrowUp'){ e.preventDefault(); items[(i-1+items.length)%items.length].focus(); }
  else if(e.key==='Home'){ e.preventDefault(); items[0].focus(); }
  else if(e.key==='End'){ e.preventDefault(); items[items.length-1].focus(); }
  else if(e.key==='Tab'){ closeMenus(null,false); }
});
// Header Account menu: signed-in only (guest tap = Login directly;
// certificate-pending owner keeps only the pending-page bell, header
// is locked away). Sequence: role home, profile/settings, role tools,
// About & help, Check for updates, Log out last. No delete here —
// delete stays signed-in only in Profile's Danger zone, last.
function paintAccountMenu(){
  const btn=document.getElementById('bellBtn'), menu=document.getElementById('accountMenu');
  const head=document.getElementById('accountMenuHead'), items=document.getElementById('accountMenuItems');
  if(!btn||!menu||!head||!items) return;
  const signedIn=!!me&&!managerPending(me);
  if(!signedIn){ menu.hidden=true;
    btn.removeAttribute('aria-haspopup'); btn.removeAttribute('aria-expanded'); btn.removeAttribute('aria-controls');
    head.innerHTML=''; items.innerHTML=''; return; }
  btn.setAttribute('aria-haspopup','menu');
  btn.setAttribute('aria-expanded',menu.hidden?'false':'true');
  btn.setAttribute('aria-controls','accountMenu');
  head.innerHTML=`<b>${esc(me.name||'')}</b><span>${esc(roleLabelOf(me))} account</span>`;
  const item=(href,label)=>`<a class="manage-item account-menu-item" role="menuitem" href="${href}">${esc(label)}</a>`;
  let rows='';
  if(me.role==='customer'){
    rows=item('#/account','My account')+item('#/saved','Saved places')+item('#/track','Track order');
  }else if(me.role==='manager'){
    rows=item('#/manager','Manager dashboard')+item('#/manager?tab=orders','Orders')
      +item('#/manager?tab=menu','Menu')+item('#/manager?tab=payments','Plan & payments')
      +item('#/account','Profile & settings');
  }else if(me.role==='staff'){
    rows=item('#/manager','Staff dashboard')+item('#/manager?tab=orders','Orders')
      +item('#/manager?tab=menu','Menu availability')+item('#/account','Profile & settings');
  }else{
    rows=item('#/admin','Admin dashboard')+item('#/admin?tab=approvals','Approvals')
      +item('#/admin?tab=vendors','Restaurants')+item('#/admin?tab=payments','Payments')
      +item('#/account','Profile & settings');
  }
  items.innerHTML=rows+item('#/about','About & help');
}
document.getElementById('accountLogout')?.addEventListener('click',()=>{ closeMenus(null,false); logout(); });
document.getElementById('bellBtn').onclick = ()=>{
  if(!me||managerPending(me)){ location.hash = me ? roleHomeHash(me) : '#/login'; return; }
  const menu=document.getElementById('accountMenu'); if(!menu){ location.hash=roleHomeHash(me); return; }
  const opening=menu.hidden;
  closeMenus(opening?'accountMenu':null,false);
  closeThemeMenu(false); closeNotifPanel();
  paintAccountMenu();
  menu.hidden=!opening;
  document.getElementById('bellBtn').setAttribute('aria-expanded',opening?'true':'false');
  if(opening){ const first=menu.querySelector('#accountMenuItems a,button:not(:disabled)'); if(first) first.focus(); }
};
// Header theme button (v1.4.36): one icon position before Account on
// PC + phone; menu Light / Dark / System, same saved preference as
// Profile Settings (device localStorage + account when signed in).
document.getElementById('themeBtn')?.addEventListener('click',e=>{
  e.stopPropagation();
  const menu=document.getElementById('themeMenu'); if(!menu) return;
  closeMenus('themeMenu',false);
  menu.hidden=!menu.hidden;
  e.currentTarget.setAttribute('aria-expanded',menu.hidden?'false':'true');
  if(!menu.hidden){ paintThemeBtn(); menu.querySelector('.theme-row.selected')?.focus(); }
});
document.querySelectorAll('[data-theme-choice]').forEach(row=>
  row.addEventListener('click',()=>window.setTheme(row.dataset.themeChoice)));
document.addEventListener('click',e=>{
  const menu=document.getElementById('themeMenu');
  if(menu&&!menu.hidden&&!e.target.closest('#themeMenu')&&!e.target.closest('#themeBtn')) closeThemeMenu(false);
});
document.addEventListener('keydown',e=>{ if(e.key!=='Escape') return;
  const menu=document.getElementById('themeMenu');
  if(menu&&!menu.hidden) closeThemeMenu(true); });
paintThemeBtn();
// v1.4.52 phone bottom nav: Home / Saved / Cart / Orders / Profile.
// Search has ONE position — the header search box, always on top —
// so the bottom slot goes to Saved places (favourite restaurants),
// which was missing on phone. Saved shows for guests/customers only
// (render() hides data-bnav=saved for team roles).
function clearPrivilegedUi(){ notifCache=[]; notifUnread=0; adminData=null; mgrData=null; mgrPlans=null;
  loginCreds=null; try{ sessionStorage.removeItem('zaiqa-mgr-vendor'); sessionStorage.removeItem('zaiqa-order-req'); }catch(e){} }
async function logout(){ try{ await api('POST','/api/auth/logout',{}); }catch(e){} offClearPrivate(); clearPrivilegedUi(); me=null; csrfToken=null; meServerVerified=false; savedIds=new Set(); location.hash='#/'; render(); }
function animateCounters(){
  document.querySelectorAll('[data-count]').forEach(el=>{
    const target=Number(el.dataset.count)||0; let cur=0;
    const step=()=>{ cur+=Math.max(1,Math.round(target/25)); if(cur>=target) el.textContent=target; else { el.textContent=cur; requestAnimationFrame(step); } };
    step();
  });
}
function stars(n){ if(n==null) return '<span class="muted">No ratings yet</span>'; return '<span class="stars">★ '+n+'/5</span>'; }
// Accurate review wording: singular/plural, no "No ratings yet · 0
// reviews" duplication, and sample listings (reviews off) never imply
// reviews are merely missing.
function reviewCountText(n){ n=Number(n)||0; return n===0?'No reviews yet':(n===1?'1 review':n+' reviews'); }
// Honest order status wording: 'sent_to_whatsapp' only means recorded
// here — the restaurant has not confirmed anything yet.
const ORDER_STATUS_LABELS={sent_to_whatsapp:'Recorded — waiting for the restaurant to confirm on WhatsApp',confirmed:'Confirmed by the restaurant',preparing:'Preparing',on_the_way:'On the way',delivered:'Delivered',cancelled:'Cancelled'};
function statusLabel(o){ if(o&&typeof o==='object') return o.status_label||ORDER_STATUS_LABELS[o.status]||String(o.status||'').replace(/_/g,' '); return ORDER_STATUS_LABELS[o]||String(o||'').replace(/_/g,' '); }
function ratingsLine(v){
  if(v.is_sample) return '<span class="muted">Sample listing — reviews off</span>';
  const n=Number(v.ratings&&v.ratings.count)||0;
  if(!n) return '<span class="muted">No reviews yet</span>';
  if(v.ratings.overall==null) return '<span class="muted">'+reviewCountText(n)+' · no star rating</span>';
  return stars(v.ratings.overall)+' · '+reviewCountText(n);
}
// One honest open/closed status everywhere: green pulsing dot only
// when actually open, red still dot when closed, grey when the hours
// were never set (status unknown — do not claim "Closed").
function vendorStatus(v){
  if(v.open_now) return {kind:'open', text:'Open now'+(v.closes_at?(' · closes '+v.closes_at):'')};
  if(v.open && v.hours_set===false) return {kind:'unknown', text:'Hours not set — call to check'};
  let suffix='';
  if(v.opens_at){
    const d=v.opens_in_days;
    const pktDay=new Date(Date.now()+5*3600*1000).getUTCDay();
    const when=d===0?'today':d===1?'tomorrow':(typeof d==='number'?DAY_NAMES[(pktDay+d)%7]:'');
    suffix=' · opens '+(when?when+' ':'')+v.opens_at;
  }
  return {kind:'closed', text:'Closed'+suffix};
}
function statusLine(v){
  const s=vendorStatus(v);
  return `<span class="status-line status-${s.kind}"><span class="status-dot" aria-hidden="true"></span>${esc(s.text)}</span>`;
}
// Small non-blocking toast (Share/Save feedback) instead of alert().
// It lives on <body>, so it stays visible across a hash navigation
// (e.g. Save -> Login) instead of vanishing with the page paint.
let toastTimer=null, toastShownAt=0;
function dismissToast(){ const t=document.getElementById('zqToast'); if(t)t.classList.remove('show'); if(toastTimer)clearTimeout(toastTimer); }
window.dismissToast=dismissToast;
function showToast(msg){
  let t=document.getElementById('zqToast');
  if(!t){ t=document.createElement('div'); t.id='zqToast'; t.className='zq-toast';
    t.setAttribute('role','status'); t.setAttribute('aria-live','polite'); t.setAttribute('aria-atomic','true'); document.body.appendChild(t); }
  t.innerHTML='<span>'+esc(msg)+'</span><button type="button" class="toast-close" aria-label="Dismiss message" onclick="dismissToast()">×</button>';
  t.classList.add('show'); toastShownAt=Date.now();
  if(toastTimer) clearTimeout(toastTimer);
  toastTimer=setTimeout(dismissToast,4500); t.onmouseenter=()=>{if(toastTimer)clearTimeout(toastTimer)}; t.onmouseleave=()=>{toastTimer=setTimeout(dismissToast,1800)}; t.onfocusin=()=>{if(toastTimer)clearTimeout(toastTimer)}; t.onfocusout=()=>{toastTimer=setTimeout(dismissToast,1800)};
}
// Route change dismisses a stale toast, but not one just shown to
// explain the navigation itself (e.g. Save -> Login).
window.addEventListener('hashchange',()=>{ if(Date.now()-toastShownAt>300) dismissToast(); });
const app=document.getElementById('app');
// Render generation: a slow page must never paint over a newer one.
// render() bumps renderSeq on every navigation; each async page checks
// its token right before writing #app and bails if a newer render began.
let renderSeq = 0;
// v1.4.76: footer Home/front only; inner pages no footer.
// Back/forward scroll restore: remember each hash's scroll position;
// popstate (Back/Forward) restores it, fresh navigation goes to top.
const scrollByHash=new Map(); let pendingRestoreY=null, popNav=false, lastHashSeen=location.hash||'#/';
try{ if('scrollRestoration' in history) history.scrollRestoration='manual'; }catch(e){}
window.addEventListener('popstate',()=>{ popNav=true; });
window.addEventListener('hashchange',()=>{ scrollByHash.set(lastHashSeen,window.scrollY);
  if(popNav){ pendingRestoreY=scrollByHash.get(location.hash||'#/')??null; popNav=false; }
  lastHashSeen=location.hash||'#/'; });
let loadingTimer=null;
function showLoadingDelayed(my,msg){ clearTimeout(loadingTimer);
  loadingTimer=setTimeout(()=>{ if(my!==renderSeq)return;
    app.innerHTML='<div class="loading-box" role="status" aria-live="polite" aria-busy="true"><span class="spinner" aria-hidden="true"></span>'+esc(msg||'Loading…')+'</div>'; },180); }
function paint(my, html){ if (my !== renderSeq) return; closeMenus(null,false);
  clearTimeout(loadingTimer); loadingTimer=null;
  app.innerHTML = html;
  if(pendingRestoreY!=null && !html.includes('loading-box')){ const y=pendingRestoreY; pendingRestoreY=null;
    requestAnimationFrame(()=>window.scrollTo({top:y,behavior:'instant'})); } requestAnimationFrame(()=>{const t=document.querySelector('.dash-side button.active'); if(t&&window.innerWidth<=900)t.scrollIntoView({block:'nearest',inline:'center'});});
  const tab=app.querySelector('.dash-side button.active');
  if(tab) requestAnimationFrame(()=>tab.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'}));
  highlightFocusTarget(); }
// Notification deep links carry ?order= / ?review= / ?dish= /
// ?payment= — scroll to that exact item and highlight it briefly.
function highlightFocusTarget(retry){
  const q=new URLSearchParams((location.hash.split('?')[1]||''));
  for(const k of ['order','review','dish','payment']){
    const id=q.get(k); if(!id||!/^\d+$/.test(id)) continue;
    const el=app.querySelector('[data-focus="'+k+'-'+id+'"]');
    if(el){ el.classList.add('focus-flash');
      requestAnimationFrame(()=>el.scrollIntoView({block:'center',behavior:'smooth'}));
      setTimeout(()=>el.classList.remove('focus-flash'),3500); }
    else if(!retry) setTimeout(()=>highlightFocusTarget(true),700); // async list still loading
    return;
  }
}

function setActiveNav(){
  const hash=(location.hash.replace(/^#\//,'')||'').split('/')[0];
  const map={'':'home','vendor':'home','offers':'offers','manager':'manager','staff':'manager','admin':'manager','admin-setup':'manager','account':'profile','login':'login','register':'','forgot-password':'','reset-password':'','saved':'saved','download':'download','cart':'cart','track':'track'};
  const active=map[hash]||'';
  document.querySelectorAll('[data-bnav]').forEach(a=>{ const on=a.dataset.bnav===active; a.classList.toggle('active',on); if(on)a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
}

// SEO: per-route document title + meta description (hash SPA, so this
// helps shares/history/assistive tech; canonical stays the home URL).
const SEO_DEFAULT_DESC='Zaiqa Pakistan by Muhammad Hashir — food ordering and restaurant directory. Browse approved restaurants, karahi, BBQ and sweets by city: menus, PKR prices, hours, honest halal status. Install Zaiqa on PC, Android or iPhone.';
function setSeo(title, desc){
  document.title = title;
  const m=document.querySelector('meta[name="description"]');
  // No desc for this route = the site default, never the previous
  // page's (e.g. a vendor's) description left stale in the meta tag.
  if(m) m.setAttribute('content', desc||SEO_DEFAULT_DESC);
}
const SEO_TITLES={'':'Zaiqa Pakistan — Food Ordering & Restaurants by Muhammad Hashir',
about:'About Zaiqa — Taste Pakistan',contact:'Contact — Zaiqa',privacy:'Privacy Policy — Zaiqa',
terms:'Terms of Use — Zaiqa',saved:'Saved places — Zaiqa',offers:'Plans & pricing — Zaiqa',download:'Download Zaiqa Pakistan app for PC, Android & iPhone — by Muhammad Hashir',
login:'Log in — Zaiqa',register:'Register — Zaiqa','forgot-password':'Forgot password — Zaiqa','reset-password':'Reset password — Zaiqa',account:'My account — Zaiqa',
track:'Track order — Zaiqa',cart:'Your cart — Zaiqa',manager:'Manager — Zaiqa',staff:'Staff — Zaiqa',admin:'Admin — Zaiqa','admin-setup':'Admin setup — Zaiqa',vendor:'Restaurant — Zaiqa'};
function syncHeaderHeight(){ const h=document.querySelector('.app-header'); if(h) document.documentElement.style.setProperty('--header-h',h.offsetHeight+'px'); }
window.addEventListener('resize',syncHeaderHeight);
if(window.ResizeObserver){ const hdr=document.querySelector('.app-header'); if(hdr) new ResizeObserver(syncHeaderHeight).observe(hdr); }
requestAnimationFrame(syncHeaderHeight);

// Password show/hide + inline hints on every password field
// (login, register, reset, change, delete, setup, modal forms).
function enhancePasswordFields(root){
  (root||document).querySelectorAll('input[type="password"]:not([data-pw-enhanced])').forEach(inp=>{
    inp.dataset.pwEnhanced='1';
    const wrap=document.createElement('span'); wrap.className='pw-wrap';
    inp.parentNode.insertBefore(wrap,inp); wrap.appendChild(inp);
    const btn=document.createElement('button'); btn.type='button'; btn.className='pw-toggle';
    btn.textContent='Show'; btn.setAttribute('aria-label','Show password'); btn.setAttribute('aria-pressed','false');
    btn.onclick=()=>{ const show=inp.type==='password'; inp.type=show?'text':'password';
      btn.textContent=show?'Hide':'Show'; btn.setAttribute('aria-pressed',String(show));
      btn.setAttribute('aria-label',(show?'Hide':'Show')+' password'); inp.focus(); };
    wrap.appendChild(btn);
    const hint=document.createElement('small'); hint.className='pw-hint muted'; hint.setAttribute('aria-live','polite');
    const isNew=(inp.autocomplete==='new-password')||/new|confirm/i.test(inp.name||'');
    const min=Number(inp.minLength)>0?Number(inp.minLength):(isNew?8:0);
    const update=()=>{ const v=inp.value;
      if(!v){ hint.textContent=''; return; } // never invalid-looking before touch
      if(/confirm/i.test(inp.name||'')){ const form=inp.form; const first=form&&[...form.querySelectorAll('input')].find(x=>x!==inp&&/password/i.test(x.name||''));
        hint.textContent=(first&&v===first.value?'✓ Passwords match.':'Passwords do not match yet.'); return; }
      if(min){ const score=(v.length>=8)+(v.length>=12)+/[A-Z]/.test(v)+/[0-9]/.test(v)+/[^A-Za-z0-9]/.test(v); const label=score<=2?'Weak':score<=3?'Fair':'Strong'; hint.textContent=v.length>=min?('✓ Length OK · Strength: '+label+' — longer + numbers/symbols is stronger.'):('Use at least '+min+' characters ('+v.length+'/'+min+') · Strength: '+label); }
      else hint.textContent='Select Show to check what you typed.'; };
    inp.addEventListener('input',update); hint.textContent=''; wrap.after(hint);
  });
}
new MutationObserver(()=>enhancePasswordFields(document)).observe(document.body,{childList:true,subtree:true});
let lastRouteHash='';
async function render(){
  const my = ++renderSeq;
  const routeKey=(location.hash.replace(/^#\//,'')||'').split('?')[0];
  if(routeKey!==lastRouteHash && pendingRestoreY==null && !/[?&](order|review|dish|payment)=/.test(location.hash)) window.scrollTo({top:0,behavior:'instant'});
  lastRouteHash=routeKey;
  // Delayed loading only: fast routes paint with no Loading flash;
  // slow routes still replace the stale page after 180ms.
  showLoadingDelayed(my,'Loading…');
  // Hide the home hero at once too — it lives outside #app, so clearing
  // #app alone left the old hero visible on the new route (vendor direction).
  const hero0=document.getElementById('homeHero');
  const hash0=location.hash.replace(/^#\//,'')||'';
  if(hero0) hero0.hidden = !(hash0.split('?')[0]==='' );
  const float0=document.getElementById('floatOrder');
  if(float0 && hash0.split('?')[0]!=='') float0.hidden = true;
  setActiveNav();
  // Title first: never leave the previous route's title during refreshMe().
  setSeo(SEO_TITLES[hash0.split('/')[0]]||'Zaiqa — Taste Pakistan');
  syncHeaderHeight(); await refreshMe();
  if (my !== renderSeq) return;
  // Public/customer UI is simple: guests see Login/Register only.
  // Admin/Manager/Staff dashboard links NEVER appear in header/bottom
  // nav — the matching dashboard link lives inside Profile.
  document.querySelectorAll('[data-guest-only]').forEach(n=>n.style.display=me?'none':'');
  document.querySelectorAll('[data-user-only]').forEach(n=>n.style.display=me?'':'none');
  applyLanguage();
  // Role-shaped navigation: the account button names your role and
  // opens your role home; team roles never see customer/restaurant-
  // signup clutter (Saved, Cart, Orders, For restaurants).
  const teamRole=me&&me.role!=='customer';
  const al=document.getElementById('accountLabel');
  if(al)al.textContent=!me?'Login':me.role==='customer'?'Profile':roleLabelOf(me);
  const bell=document.getElementById('bellBtn');
  if(bell){ const bl=!me?'Login':roleHomeLabel(me); bell.title=bl; bell.setAttribute('aria-label',bl); }
  closeMenus(null,false); paintAccountMenu();
  document.querySelectorAll('[data-bnav="profile"]').forEach(n=>{ n.setAttribute('href',me?roleHomeHash(me):'#/login');
    const lbl=n.querySelector('span:last-child'); if(lbl&&me) lbl.textContent=me.role==='customer'?'Profile':roleLabelOf(me); });
  document.querySelectorAll('[data-bnav="offers"]').forEach(n=>n.style.display=teamRole?'none':'');
  document.querySelectorAll('[data-bnav="saved"]').forEach(n=>n.style.display=(!me||me.role==='customer')?'':'none');
  // Cart + Track order are for the public / customers; keep them visible
  // in header + bottom nav for those users, hidden for team roles.
  document.querySelectorAll('[data-bnav="cart"],[data-bnav="track"]').forEach(n=>n.style.display=(!me||me.role==='customer')?'':'none');
  updateCartNav();
  applyInstalledState(); refreshInstalledState('render');
  setActiveNav(); syncHeaderHeight();
  const hash=location.hash.replace(/^#\//,'')||'';
  const [hashPath, hashQuery=''] = hash.split('?');
  const [route, param] = hashPath.split('/');
  // Pending-only lock: unapproved manager sees ONLY the pending page.
  document.body.classList.toggle('manager-pending-lock',managerPending(me));
  if(managerPending(me)&&route!=='manager-pending'){
    if(location.hash!=='#/manager-pending') history.replaceState(null,'','#/manager-pending');
    return await renderManagerPending(my);
  }
  if(me&&me.role==='manager'&&me.certificate_approved&&route==='manager-pending'){
    history.replaceState(null,'','#/manager'); return await renderManager(my);
  }
  if(route==='') applySearchParams(hashQuery);
  const robotsMeta=document.querySelector('meta[name="robots"]');
  if(robotsMeta) robotsMeta.setAttribute('content',['login','register','forgot-password','reset-password','admin','manager','manager-pending','staff','account','cart','saved','track','admin-setup'].includes(route)?'noindex, nofollow':'index, follow, max-image-preview:large');
  // A search belongs to the home page: entering a vendor page drops it,
  // so a stale query can never override the vendor route.
  if(route==='vendor'){ /* keep search state so Back restores results exactly */ }
  // Dashboard section deep links (#/manager?tab=orders) so each role
  // home can offer its tools in proper sequence with easy access.
  const tabParam=new URLSearchParams(hashQuery).get('tab');
  if(tabParam&&route==='manager'&&['overview','orders','menu','payments','ai','details','hours','gallery','requests','certificates','reviews','reports','staff'].includes(tabParam)) dashMgr=tabParam;
  if(tabParam&&route==='admin'&&['overview','approvals','vendors','managers','plans','payments','locations','ai','reports','orders','reviews','messages','audit'].includes(tabParam)) dashAdmin=tabParam;
  try{
    if(route==='' ) return await renderHome(my);
    if(route==='vendor') return await renderVendor(param, my);
    if(route==='offers') return await renderOffers(my);
    if(route==='download') return renderDownload();
    if(route==='saved') return await renderSaved(my);
    if(route==='about') return renderAbout();
    if(route==='contact') return renderContact();
    if(route==='privacy') return renderPrivacy();
    if(route==='terms') return renderTerms();
    if(route==='login') return renderLogin(my);
    if(route==='register') return renderRegister(my);
    if(route==='forgot-password') return renderForgot(my);
    if(route==='reset-password') return renderReset();
    if(route==='manager-pending') return await renderManagerPending(my);
    if(route==='manager') return await renderManager(my);
    if(route==='staff') return renderStaff();
    if(route==='admin') return await renderAdmin(my);
    if(route==='admin-setup') return renderAdminSetup();
    if(route==='account') return renderAccount();
    if(route==='track') return renderTrack();
    if(route==='cart') return await renderCartPage(my);
    if(route==='newsletter-confirm') return renderNewsletterToken('confirm',hashQuery);
    if(route==='newsletter-unsubscribe') return renderNewsletterToken('unsubscribe',hashQuery);
    setSeo('Page not found — Zaiqa');
    if(robotsMeta) robotsMeta.setAttribute('content','noindex, follow');
    paint(my, `<h1>Page not found</h1><div class="panel"><p>That page does not exist on Zaiqa. The link may be old or mistyped.</p><p><a class="btn" href="#/">Browse restaurants</a> <a class="btn" href="#/offers" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Plans &amp; pricing</a></p><p class="muted">Need help? Email <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a>.</p></div>`);
  }catch(e){ paint(my, `<div class="panel" role="alert"><h2>Sorry — that did not load</h2><p class="muted">${esc(e.message||'Something went wrong.')}</p><p>Check your connection and try again — your cart and account are safe.</p><p><button class="btn" type="button" onclick="location.reload()">Try again</button> <a class="btn" href="#/" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Browse restaurants</a></p></div>`); }
}
let aiSearchInfo=null;
async function loadVendors(over){
  const o=Object.assign({},state,over||{});
  // Smart search understands Urdu/Roman Urdu intent (price, diet,
  // halal, open, near) and ranks real menus. Offline or on any error
  // it falls back to the normal cached search — never a dead end.
  if(o.q&&offOnline){
    try{
      const j=await api('POST','/api/ai/search',{query:o.q,city:o.city||''});
      if(!over) aiSearchInfo=j;
      let list=(j.vendors||[]).map(normalizeVendor);
      if(o.cat) list=list.filter(v=>v.category===o.cat);
      if(!over) vendorsCache=list;
      return list;
    }catch(e){ /* fall through to normal search */ }
  }
  if(!over) aiSearchInfo=null;
  const params=new URLSearchParams();
  if(o.cat) params.set('category',o.cat);
  if(o.city) params.set('city',o.city);
  if(o.q) params.set('q',o.q);
  const r=await fetch('/api/vendors?'+params.toString());
  const j=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(j.error||'Could not load restaurants. Check your connection and try again.');
  const list=(j.vendors||[]).map(normalizeVendor); if(!over) vendorsCache=list; return list;
}
window.aiExampleSearch=(q)=>{ state.q=q; scrollToResults=true; const s=document.getElementById('topSearch'); if(s)s.value=q; syncSearchClear(); goHome(); };
window.aiReorder=async(vendorId,itemsJson)=>{
  let items=[]; try{ items=JSON.parse(decodeURIComponent(itemsJson)); }catch(e){}
  if(!items.length) return;
  try{
    // Validate BEFORE clearing anything: restaurant must exist, take
    // orders, and still serve at least one of the reorder dishes —
    // otherwise the existing cart stays exactly as it was.
    const j=await fetch('/api/vendors/'+vendorId).then(r=>r.json());
    if(!j.vendor) throw new Error('Restaurant is not available right now.');
    const v=normalizeVendor(j.vendor);
    if(v.is_sample) throw new Error('Sample listing — ordering is off, so this order cannot be repeated.');
    const addable=[];
    for(const it of items){ const m=v.menu.find(x=>Number(x.id)===Number(it.menu_item_id)&&x.available);
      if(m) addable.push({m,qty:Math.min(20,Number(it.qty)||1)}); }
    if(!addable.length){ showToast('Those dishes are unavailable right now — your cart was kept as it was.'); return; }
    if(Object.keys(cart).length&&cartVendorId&&Number(cartVendorId)!==Number(v.id)){
      const vals=await openFormModal('Your cart has dishes from '+(cartVendorName||'another restaurant')+'. Reordering here clears that cart.',[],'Clear old cart and reorder');
      if(!vals) return;
      for(const k of Object.keys(cart)) delete cart[k];
    }
    window.__vendor=v; window.__menu=v.menu;
    cartVendorId=v.id; cartVendorName=v.name||'';
    let added=0;
    for(const {m,qty} of addable){ cart[m.id]=Math.min(20,(cart[m.id]||0)+qty); added++; }
    saveCart();
    if(me&&me.role==='customer'&&prefs.ai) api('POST','/api/ai/event',{event_type:'reorder',vendor_id:v.id}).catch(()=>{});
    showToast(added?('Added your last order from '+v.name+' — check the cart and order when ready.'):'Those dishes are unavailable right now.');
    location.hash='#/cart';
  }catch(e){ showToast(e.message); }
};
// Search state lives in the URL (#/?q=nihari&city=Lahore&cat=Desi) so
// results are shareable, bookmarkable and survive back/forward + app
// update restarts. replaceState avoids a hashchange render loop.
function searchQueryString(){
  const p=new URLSearchParams();
  if(state.q) p.set('q',state.q);
  if(state.city) p.set('city',state.city);
  if(state.cat) p.set('cat',state.cat);
  if(state.openOnly) p.set('open','1');
  if(state.sort) p.set('sort',state.sort);
  const q=p.toString(); return q?('?'+q):'';
}
function syncSearchUrl(){ persistSearchState();
  if((location.hash.replace(/^#\//,'')||'').split('?')[0]!=='') return;
  try{ history.replaceState(null,'',location.pathname+location.search+'#/'+searchQueryString()); }catch(e){}
}
function applySearchParams(qs){
  const p=new URLSearchParams(qs||'');
  // URL is the source of truth: reset every search field first, then
  // apply only what this URL carries — a partial link (?cat=Desi) must
  // never inherit a stale q/open/sort from the previous URL. City is
  // the saved location preference, so it only changes when the URL
  // names one (or location is off, which clears it).
  state.q=''; state.cat=''; state.openOnly=false; state.sort=''; aiSearchInfo=null;
  if(p.has('q')) state.q=(p.get('q')||'').slice(0,100);
  if(p.has('cat')) state.cat=(p.get('cat')||'').slice(0,60);
  if(p.has('city')) state.city=prefs.location?(p.get('city')||'').slice(0,60):'';
  if(p.has('open')) state.openOnly=p.get('open')==='1';
  if(p.has('sort')) state.sort=['rating','reviews','name','distance'].includes(p.get('sort'))?p.get('sort'):'';
  persistSearchState();
  // GPS fix lives in tab memory only: after a reload/force-reload a
  // saved sort=distance has no position to sort by — drop it honestly
  // instead of showing Nearest (GPS) with no distances.
  if(state.sort==='distance'&&typeof gpsFix!=='undefined'&&!gpsFix){ state.sort=''; persistSearchState(); }
  const inp=document.getElementById('topSearch');
  if(inp&&inp.value!==state.q) inp.value=state.q;
  paintLocation();
  syncSearchClear();
}
function syncSearchClear(){
  const b=document.getElementById('searchClear'), inp=document.getElementById('topSearch');
  if(b) b.hidden=!(inp&&inp.value);
}
window.scrollToVendors=()=>{ let tries=0; const go=()=>{ const el=document.getElementById('vendorsGrid');
  if(el){ el.scrollIntoView({behavior:'smooth'}); return; }
  if(++tries<20) setTimeout(go,150); else showToast('Restaurants are still loading — one moment.'); }; go(); };
window.focusSearch=()=>{ const el=document.getElementById('topSearch'); if(el){ el.focus(); el.scrollIntoView({behavior:'smooth',block:'center'}); } return false; };
function goHome(){ syncSearchUrl(); if((location.hash.replace(/^#\//,'')||'').split('?')[0]===''){ renderHome(); } else { location.hash='#/'+searchQueryString(); } }
// Clearing search/filters keeps the chosen city: city is a location
// preference, not part of the search the user is clearing.
window.clearSearch=()=>{ clearTimeout(liveSearchTimer); liveSearchTimer=null; state.q=''; aiSearchInfo=null; const s=document.getElementById('topSearch'); if(s)s.value=''; syncSearchClear(); persistSearchState(); goHome(); };
window.clearFilters=()=>{ state.cat=''; state.openOnly=false; state.sort=''; persistSearchState(); goHome(); };
window.clearSearchAndFilters=()=>{ clearTimeout(liveSearchTimer); liveSearchTimer=null; state.q=''; state.cat=''; state.openOnly=false; state.sort=''; aiSearchInfo=null; const s=document.getElementById('topSearch'); if(s)s.value=''; syncSearchClear(); persistSearchState(); goHome(); };
window.clearOneFilter=(kind)=>{ if(kind==='cat')state.cat=''; if(kind==='open')state.openOnly=false; if(kind==='sort')state.sort=''; if(kind==='city'){state.city=''; try{localStorage.removeItem('zaiqa-city');}catch(e){} paintLocation();} persistSearchState(); goHome(); };
window.applyFilters=()=>{ const s=document.getElementById('topSearch'); const typed=s?s.value.trim():'';
  if(!typed&&!state.q){ showToast('Type a restaurant or dish first — for example karahi, biryani or nihari.'); if(s)s.focus(); return; }
  state.q=typed; if(s)s.setAttribute('aria-busy','true'); scrollToResults=true;
  // Search results live on the home page: from any other page, go home
  // through the route instead of painting home content under a vendor URL
  // (which also left the page stuck when the URL never changed).
  syncSearchClear();
  if((location.hash.replace(/^#\//,'')||'').split('?')[0]===''){ syncSearchUrl(); renderHome(); } else { location.hash='#/'+searchQueryString(); } };
document.getElementById('topSearch').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); applyFilters(); } });
// Live search while typing (home page only, debounced): results update
// without pressing Search; from other pages Enter/Search still goes home.
let liveSearchTimer=null;
document.getElementById('topSearch').addEventListener('input',e=>{
  syncSearchClear();
  clearTimeout(liveSearchTimer); liveSearchTimer=null;
  if((location.hash.replace(/^#\//,'')||'').split('?')[0]!=='') return;
  const typed=e.target.value;
  liveSearchTimer=setTimeout(()=>{ liveSearchTimer=null;
    if((location.hash.replace(/^#\//,'')||'').split('?')[0]!=='') return; // navigated away meanwhile
    state.q=typed.trim(); syncSearchUrl(); renderHome(); },350);
});
const searchClearBtn=document.getElementById('searchClear');
if(searchClearBtn) searchClearBtn.onclick=()=>clearSearch();


// ---- GPS (v1.4.28): tap-only, exact position stays on this device ----
// navigator.geolocation is called ONLY from a user tap (Use my
// location / route / delivery pin). The exact fix lives in memory for
// this tab session only: never localStorage, never sent to Zaiqa's
// server. It leaves the device only if the user explicitly keeps a
// GPS pin in the delivery address they submit, or taps Show route
// (OpenStreetMap then receives the start point, as the button says).
let gpsFix=null; // {lat,lng,accuracy,at,city,cityKm}
function haversineKm(aLat,aLng,bLat,bLng){
  const R=6371, rad=d=>d*Math.PI/180;
  const dLat=rad(bLat-aLat), dLng=rad(bLng-aLng);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(aLat))*Math.cos(rad(bLat))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(h)));
}
function fmtKm(km){
  if(km==null||!Number.isFinite(km)) return '';
  if(km<1) return Math.max(50,Math.round(km*1000/50)*50)+' m';
  if(km<10) return km.toFixed(1)+' km';
  return Math.round(km)+' km';
}
function gpsErrorText(err){
  if(!window.isSecureContext) return 'GPS needs a secure (https) connection. Choose your city from Location at the top.';
  if(!navigator.geolocation) return 'This browser does not support GPS. Choose your city from Location at the top.';
  if(err&&err.code===1) return 'Location permission was denied. You can allow it in your browser site settings, or choose your city from Location at the top.';
  if(err&&err.code===3) return 'GPS timed out — try again near a window/outdoors, or choose your city from Location at the top.';
  return 'Your location is unavailable right now. Choose your city from Location at the top.';
}
function requestGps(){
  return new Promise((resolve,reject)=>{
    if(!window.isSecureContext||!navigator.geolocation){ reject(new Error(gpsErrorText(null))); return; }
    navigator.geolocation.getCurrentPosition(
      pos=>{ gpsFix={lat:pos.coords.latitude,lng:pos.coords.longitude,
        accuracy:pos.coords.accuracy||null,at:Date.now(),city:gpsFix?gpsFix.city:null,cityKm:gpsFix?gpsFix.cityKm:null};
        resolve(gpsFix); },
      err=>reject(new Error(gpsErrorText(err))),
      {enableHighAccuracy:true,timeout:12000,maximumAge:60000});
  });
}
function nearestPublishedCity(locations,fix){
  let best=null;
  for(const l of locations||[]){
    if(l.latitude==null||l.longitude==null) continue;
    const km=haversineKm(fix.lat,fix.lng,Number(l.latitude),Number(l.longitude));
    if(!best||km<best.km) best={name:l.name,km};
  }
  return best;
}
async function useMyLocation(statusEl){
  const say=t=>{ if(statusEl) statusEl.textContent=t; };
  say('Finding your location… allow permission if your browser asks.');
  const fix=await requestGps();
  const locations=await fetchLocations(true);
  const near=nearestPublishedCity(locations,fix);
  if(near){ fix.city=near.name; fix.cityKm=near.km; }
  return {fix,near};
}
window.clearGps=()=>{ gpsFix=null; if(state.sort==='distance'){ state.sort=''; persistSearchState(); } showToast('GPS cleared from this tab. Your chosen city stays as it is.');
  if((location.hash.replace(/^#\//,'')||'').split('?')[0]==='account') render(); };

let locationsCache=null;
async function fetchLocations(force){
  if(locationsCache&&!force) return locationsCache;
  try{ const j=await api('GET','/api/locations');
    locationsCache=(j.locations||[]).filter(l=>l&&l.name); }
  catch(e){ locationsCache=locationsCache||[]; }
  return locationsCache;
}
function cityOptionsHtml(current){
  const list=(locationsCache||[]).map(l=>l.name);
  if(current&&!list.some(n=>n.toLowerCase()===String(current).toLowerCase())) list.unshift(current);
  if(!list.length) return '<option value="">No locations published yet — ask Zaiqa admin</option>';
  return list.map(n=>`<option value="${esc(n)}"${n===current?' selected':''}>${esc(n)}</option>`).join('');
}
async function buildCityMenu(){
  const menu=document.getElementById('cityMenu'); if(!menu) return;
  const btn=document.getElementById('deliverCityBtn');
  const row=(name,count,sub)=>{ const sel=(state.city||'')===name;
    return `<button type="button" role="option" aria-selected="${sel}" class="city-row${sel?' selected':''}" onclick="setCity(decodeURIComponent('${encArg(name)}'))"><span class="city-row-main"><span class="city-row-name">${esc(name||'All Pakistan')}</span><span class="city-row-sub">${esc(sub)}</span></span>${count!=null?`<span class="city-count">${count} place${count===1?'':'s'}</span>`:''}<span class="city-check" aria-hidden="true">${sel?'✓':''}</span></button>`; };
  menu.innerHTML='<div class="city-menu-head">Choose location</div><div class="city-note">Loading locations…</div>';
  const locations=await fetchLocations(true);
  let list=locations;
  if(!list.length){ // offline/older server fallback: cities from saved listings
    try{ const j=await fetch('/api/vendors').then(r=>r.json());
      allVendorsCache=(j.vendors||[]).map(normalizeVendor);
      const byCity={}; allVendorsCache.forEach(v=>{ if(v.city)byCity[v.city]=(byCity[v.city]||0)+1; });
      list=Object.keys(byCity).sort().map(name=>({name,vendor_count:byCity[name]}));
    }catch(e){ list=[]; }
  }
  const total=list.reduce((a,l)=>a+Number(l.vendor_count||0),0);
  menu.innerHTML='<div class="city-menu-head">Choose location</div>'
    +'<button type="button" class="city-row gps-row" onclick="gpsChooseCity(this)"><span class="gps-ico" aria-hidden="true">◎</span><span class="city-row-main"><span class="city-row-name">Use my location</span><span class="city-row-sub">Nearest Zaiqa city · exact GPS stays on this device</span></span></button>'
    +'<div class="city-note gps-status" id="gpsMenuStatus" aria-live="polite">'+(gpsFix&&gpsFix.city?('GPS on: nearest city '+esc(gpsFix.city)+' ('+fmtKm(gpsFix.cityKm)+' away).'):'GPS is used only when you tap — never in the background.')+'</div>'
    +row('',total||null,'Everywhere in Pakistan')
    +(list.length?list.map(l=>row(l.name,Number(l.vendor_count||0),(l.latitude!=null&&gpsFix)?(fmtKm(haversineKm(gpsFix.lat,gpsFix.lng,Number(l.latitude),Number(l.longitude)))+' from you'):'Restaurants in '+l.name)).join('')
      :'<div class="city-note">No locations published yet.</div>');
  if(btn) btn.setAttribute('aria-expanded',menu.hidden?'false':'true');
}
document.getElementById('deliverCityBtn').onclick=(e)=>{
  e.stopPropagation();
  const menu0=document.getElementById('cityMenu');
  if(!prefs.location){ menu0.innerHTML='<div class="city-note">Location is off, so Zaiqa shows All Pakistan and does not use your city. Turn it on in '+(me?'<a href="#/account">Profile → Settings</a>':'<a href="#/login">Login</a> → Profile → Settings')+'. GPS is only used when you tap Use my location.</div>'; menu0.hidden=!menu0.hidden; return; }
  const menu=document.getElementById('cityMenu');
  menu.hidden=!menu.hidden;
  e.currentTarget.setAttribute('aria-expanded',menu.hidden?'false':'true');
  if(!menu.hidden) buildCityMenu();
};
document.addEventListener('click',e=>{
  const menu=document.getElementById('cityMenu');
  if(menu && !menu.hidden && !e.target.closest('#cityMenu') && !e.target.closest('#deliverCityBtn')){
    menu.hidden=true; document.getElementById('deliverCityBtn')?.setAttribute('aria-expanded','false'); }
});
document.addEventListener('keydown',e=>{ if(e.key!=='Escape') return;
  const menu=document.getElementById('cityMenu');
  if(menu&&!menu.hidden){ menu.hidden=true;
    const b=document.getElementById('deliverCityBtn'); b?.setAttribute('aria-expanded','false'); b?.focus(); } });
window.setCity=(city)=>{ if(!prefs.location){ state.city=''; return; }
  state.city=city||'';
  try{ if(state.city) localStorage.setItem('zaiqa-city',state.city); else localStorage.removeItem('zaiqa-city'); }catch(e){}
  paintLocation();
  const menu=document.getElementById('cityMenu'); if(menu) menu.hidden=true;
  document.getElementById('deliverCityBtn')?.setAttribute('aria-expanded','false');
  goHome();
};
window.gpsChooseCity=async(btn)=>{
  const status=document.getElementById('gpsMenuStatus');
  if(btn) btn.disabled=true;
  try{
    if(!prefs.location){ prefs.location=true; savePrefsLocal(); }
    const {near}=await useMyLocation(status);
    if(!near){ if(status) status.textContent='GPS found, but no Zaiqa city has a map centre yet — choose your city from Location at the top. Distance sorting will still use your GPS.'; state.sort='distance'; goHome(); return; }
    state.sort='distance';
    showToast('Nearest Zaiqa city: '+near.name+' ('+fmtKm(near.km)+' away). Exact GPS stayed on this device.');
    setCity(near.name);
  }catch(e){ if(status) status.textContent=e.message; }
  finally{ if(btn) btn.disabled=false; }
};
window.setCategory=(cat)=>{ state.cat=cat||''; goHome(); };
function priceRangeText(menu){
  const prices=(menu||[]).map(m=>Number(m.price_pkr)).filter(n=>Number.isFinite(n));
  if(!prices.length) return 'Prices on menu page';
  const lo=Math.min(...prices), hi=Math.max(...prices);
  return lo===hi ? ('PKR '+lo) : ('PKR '+lo+' – '+hi);
}
function vendorCard(v, priceText, dishLine){
  const del = v.delivery_enabled ? (v.delivery_time ? esc(v.delivery_time) : 'Delivery available') : 'Dine-in / takeaway';
  const planBadge = v.is_sample ? '<span class="off-badge">Sample</span>' : '';
  const saved = savedIds.has(v.id);
  const openLine = statusLine(v);
  return `<div class="vendor">${planBadge}<span aria-hidden="true">${vendorVisual(v,'vimg')}</span><div class="vbody">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><h3 style="margin:0"><a class="vendor-card-link" href="#/vendor/${v.id}" aria-label="Open ${esc(v.name)}">${esc(v.name)}</a></h3>
    <button class="heart-btn${saved?' saved':''}" type="button" data-save-id="${v.id}" onclick="toggleSave(${v.id}, event)" title="${saved?'Saved — select to remove':'Save this place'}" aria-pressed="${saved}" aria-label="${saved?'Remove':'Save'} ${esc(v.name)}">${saved?'♥':'♡'}</button></div>
    <div><span class="badge">${esc(v.category)}</span><span class="badge">${esc(v.city)}</span>${v.delivery_enabled?'<span class="badge">Delivery</span>':''}${v.is_sample?'':'<span class="badge halal">Rs 0 commission</span>'}${halalBadge(v)}</div>
    <p class="vmeta">${ratingsLine(v)}</p>
    ${v._distanceKm!=null?`<p class="vmeta distance-line">◎ ${v._distanceApprox?'≈ ':''}${fmtKm(v._distanceKm)} away${v._distanceApprox?' (city centre)':''}</p>`:''}
    <p class="vmeta">${openLine}</p>
    ${v.ai&&v.ai.why&&v.ai.why.length?`<p class="ai-why">✦ ${v.ai.why.map(esc).join(' · ')}</p>`:''}
    ${dishLine||''}
    <p class="vdesc">${esc((v.description||'').slice(0,110))}${(v.description||'').length>110?'…':''}</p>
    <p><span class="price">${esc(priceText||'Prices on menu page')}</span> <span class="muted">· ${del}</span></p></div></div>`;
}

function fmtPerDay(v){ const r=Math.round(Number(v)*100)/100; return 'PKR '+(Number.isInteger(r)?r.toLocaleString():r.toFixed(2)); }
function dealCard(plan, price, days, tagline, description, cta, valueNote){
  const action=cta||{href:'#/register?role=manager',label:'Register restaurant'};
  return `<div class="deal-card"><img src="${esc(DEAL_PHOTOS[plan]||FALLBACK_IMG)}" alt="${esc(plan)} plan food photo" width="800" height="520" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">
    <div class="deal-body"><h3>${esc(tagline)}</h3><p>${esc(plan)} plan · ${days} days · PKR ${Number(price).toLocaleString()}</p><p class="deal-value">≈ ${fmtPerDay(Number(price)/Math.max(1,Number(days)||30))} per day · ≈ PKR ${Math.round(Number(price)*30/Math.max(1,Number(days)||30)).toLocaleString()} per month${valueNote?' · <b>'+esc(valueNote)+'</b>':''}</p><p class="muted">Listing public while plan is active, after certificate + payment approval. Zero commission on every order — restaurant keeps its customers. ≈ PKR ${Math.round(Number(price)*365/Math.max(1,Number(days)||30)).toLocaleString()} per year if renewed all year.</p>
    ${description?`<p>${esc(description)}</p>`:''}
    <div class="deal-row"><span class="zero-commission">Rs 0 order commission</span><a class="claim-btn" href="${esc(action.href)}">${esc(action.label)}</a></div></div></div>`;
}

// ---- Installed-app detection (v1.4.41) --------------------------------
// Download/install options show on the website and disappear once
// Zaiqa is installed on this system; if the app is deleted they show
// again. Positive proof only: running in an installed display mode
// (standalone / minimal-ui / fullscreen), iOS navigator.standalone,
// the appinstalled event this session, or getInstalledRelatedApps()
// reporting this PWA (manifest lists itself as a webapp related
// application). Honest limit: a missing beforeinstallprompt is NOT
// proof of install (unsupported browser, ineligible, already
// dismissed) — the Download button then stays and leads to the
// manual steps. Browsers without getInstalledRelatedApps (Safari,
// Firefox) can only be detected while running installed, so in a
// normal browser tab there the button may still show after install.
function decideInstalled(s){ return !!(s&&(s.displayModeInstalled||s.iosStandalone||s.appInstalledEvent||s.relatedAppsInstalled)); }
function displayModeInstalled(){ try{ return !!(window.matchMedia&&['standalone','minimal-ui','fullscreen'].some(m=>matchMedia('(display-mode: '+m+')').matches)); }catch(e){ return false; } }
let deferredInstall=null;
let appInstalledThisSession=false;
let relatedAppsInstalled=null; // null = unknown/unsupported, true/false = checked
let zaiqaInstalled=false;
function applyInstalledState(){
  zaiqaInstalled=decideInstalled({displayModeInstalled:displayModeInstalled(),
    iosStandalone:navigator.standalone===true,
    appInstalledEvent:appInstalledThisSession,
    relatedAppsInstalled:relatedAppsInstalled===true});
  document.documentElement.dataset.zaiqaInstalled=zaiqaInstalled?'1':'0';
  // Hero row: if every action is hidden (team role + installed) the
  // row itself goes, so no empty gap is left under Browse restaurants.
  const heroNav=document.querySelector('.hero-key-actions');
  if(heroNav){ const anyVisible=[...heroNav.children].some(c=>c.style.display!=='none'&&!(zaiqaInstalled&&c.hasAttribute('data-download-cta')));
    heroNav.style.display=anyVisible?'':'none'; }
  return zaiqaInstalled; }
async function refreshInstalledState(reason){
  applyInstalledState();
  if(typeof navigator.getInstalledRelatedApps==='function'){
    try{ const apps=await navigator.getInstalledRelatedApps();
      relatedAppsInstalled=Array.isArray(apps)&&apps.length>0;
      // Uninstalled since install: a later return to this browser tab
      // (focus / pageshow / visible again) with no related app and no
      // installed display mode means the Download option comes back.
      if(!relatedAppsInstalled&&!displayModeInstalled()&&navigator.standalone!==true
        &&(reason==='focus'||reason==='pageshow'||reason==='visibilitychange')) appInstalledThisSession=false;
    }catch(e){ /* unknown stays unknown — never claim installed */ }
  }
  return applyInstalledState(); }
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;
  // The browser offering install is positive proof it is not installed.
  relatedAppsInstalled=false; appInstalledThisSession=false; applyInstalledState();
  document.querySelectorAll('[data-install-btn]').forEach(b=>b.disabled=false);});
window.addEventListener('appinstalled',()=>{deferredInstall=null;appInstalledThisSession=true;applyInstalledState();
  showToast('Zaiqa installed ✓ Open it from your home screen or desktop.'); refreshInstalledState('appinstalled');});
window.addEventListener('focus',()=>refreshInstalledState('focus'));
window.addEventListener('pageshow',()=>refreshInstalledState('pageshow'));
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') refreshInstalledState('visibilitychange'); });
if(window.matchMedia) ['standalone','minimal-ui','fullscreen'].forEach(m=>{
  try{ matchMedia('(display-mode: '+m+')').addEventListener?.('change',()=>refreshInstalledState('display-mode')); }catch(e){} });
applyInstalledState(); refreshInstalledState('load');
window.installZaiqa=async()=>{ if(applyInstalledState()){showToast('Zaiqa is already installed on this device ✓');return;}
 if(deferredInstall){deferredInstall.prompt();const c=await deferredInstall.userChoice.catch(()=>null);deferredInstall=null;if(c&&c.outcome==='accepted')showToast('Installing Zaiqa…');else showToast('Install cancelled — you can install any time from Download / Install app.');return;}
 const ua=navigator.userAgent||''; const ios=/iphone|ipad|ipod/i.test(ua);
 showToast(ios?'iPhone/iPad: tap Share, then “Add to Home Screen”.':'Use your browser menu: “Install Zaiqa” / “Add to Home Screen” / “Install app”.'); location.hash='#/download'; };
function downloadPanel(onDownloadPage){return `<div class="panel" data-download-panel><h2>Download / Install Zaiqa</h2>
<p class="muted">Install Zaiqa Pakistan as an app on <b>PC / Windows / Mac</b>, <b>Android</b> or <b>iPhone</b>. It is a free web app (PWA) from this website — no app-store account needed, and updates arrive here automatically.</p>
<p><button class="btn" type="button" data-install-btn data-download-cta onclick="installZaiqa()">⬇ Install Zaiqa app</button>${onDownloadPage?'':' <a class="btn" href="#/download" data-download-cta style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">How to install</a>'}</p>
<p class="muted" style="font-size:13px">PC/Chrome/Edge: install icon in the address bar or menu → Install Zaiqa. Android Chrome: menu → Install app / Add to Home screen. iPhone Safari: Share → Add to Home Screen.</p></div>`;}
function renderDownload(){paint(renderSeq,`<div class="narrow-page"><h1 data-download-panel>Download Zaiqa Pakistan</h1>${offlinePanel()}
<div class="panel" data-installed-panel><h1 style="margin-top:0">Zaiqa is already installed ✓</h1><p class="muted">The Zaiqa app is on this device, so there is nothing to download. Open it from your home screen, desktop or start menu — updates arrive automatically.</p><p><a class="btn" href="#/">Browse restaurants</a></p></div>
${downloadPanel(true)}
<div class="panel" data-download-panel><h2>PC / Windows / Mac</h2><p>Open this site in Chrome or Edge, click the <b>install icon</b> in the address bar (or menu → <b>Install Zaiqa</b> / Apps → Install this site as an app). Zaiqa then opens in its own window with a desktop/start-menu icon.</p></div>
<div class="panel" data-download-panel><h2>Android</h2><p>Open in Chrome, tap <b>Install Zaiqa app</b> above, or menu ⋮ → <b>Install app</b> / Add to Home screen.</p></div>
<div class="panel" data-download-panel><h2>iPhone / iPad</h2><p>Open in Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>. Apple does not allow a one-tap install button on websites, so this is the real iPhone way.</p></div>
<p class="muted">Zaiqa Pakistan — food ordering & restaurant directory by Muhammad Hashir. Sample listings are examples only and cannot take orders.</p></div>`);
  refreshInstalledState('download-route');}
let homeSeq=0;
// v1.4.76: footer restored on Home/front only. Inner pages keep
// no footer (no repetition PC + phone).
function homeFooter(){
  return `<footer class="home-footer" aria-label="Zaiqa help, legal and newsletter">
    <div class="home-footer-main">
      <div class="home-footer-brand">
        <p class="home-footer-name">Zaiqa Pakistan</p>
        <p class="muted home-footer-tag">Restaurant ka apna order — bina commission cut, poora bharosa.</p>
      </div>
      <form class="newsletter-form" onsubmit="toggleNewsletter(event)">
        <label for="nlEmail">Zaiqa newsletter</label>
        <div class="newsletter-row">
          <input id="nlEmail" name="email" type="email" required placeholder="you@example.com" autocomplete="email" oninput="newsletterInputChanged()">
          <button id="nlBtn" class="small primary" type="submit" aria-pressed="false">Subscribe</button>
        </div>
        <span id="nlMsg" class="muted" aria-live="polite"></span>
      </form>
    </div>
    <div class="home-footer-bottom">
      <nav class="home-footer-links" aria-label="Help and legal">
        <a href="#/about">About</a><a href="#/contact">Contact</a><a href="#/privacy">Privacy</a><a href="#/terms">Terms</a><a href="/terms.html#refunds">Refunds</a><a href="/delete-account.html">Account deletion</a>
      </nav>
      <p class="muted home-footer-copy">© Zaiqa Pakistan by Muhammad Hashir</p>
    </div>
  </footer>`;
}
async function renderHome(my){ my = my ?? ++renderSeq;
  const seq=++homeSeq;
  // Replace stale results at once with a loading state: searching,
  // clearing, sorting or changing city must never leave the previous
  // result set on screen looking like the new answer.
  showLoadingDelayed(my,state.q?('Searching for “'+state.q+'”'+(state.city?(' in '+state.city):'')+'…'):'Loading places…');
  const cats=await fetch('/api/categories'+(state.city?('?city='+encodeURIComponent(state.city)):'')).then(r=>r.json()).catch(()=>({categories:[]}));
  if(seq!==homeSeq||my!==renderSeq) return;
  const list=await loadVendors();
  if(seq!==homeSeq||my!==renderSeq) return;
  let aiHome=null;
  if(!state.q&&offOnline){
    try{ const hour=(new Date().getUTCHours()+5)%24;
      aiHome=await api('GET','/api/ai/home?city='+encodeURIComponent(state.city||'')+'&hour='+hour);
    }catch(e){ aiHome=null; }
    if(seq!==homeSeq||my!==renderSeq) return;
  }
  const sBusy=document.getElementById('topSearch'); if(sBusy)sBusy.removeAttribute('aria-busy');
  if(!state.cat&&!state.city&&!state.q) allVendorsCache=list;
  const q = state.q.toLowerCase();
  const priceTextOf=(v)=>v.price_from_pkr==null?'Prices on menu page'
    :(v.price_from_pkr===v.price_to_pkr?('PKR '+v.price_from_pkr):('PKR '+v.price_from_pkr+' – '+v.price_to_pkr));
  const cityCentres={};
  if(gpsFix){ for(const l of await fetchLocations()) if(l.latitude!=null&&l.longitude!=null) cityCentres[String(l.name).toLowerCase()]=l; }
  for(const v of list){
    if(gpsFix&&v.latitude!=null&&v.longitude!=null){ v._distanceKm=haversineKm(gpsFix.lat,gpsFix.lng,Number(v.latitude),Number(v.longitude)); v._distanceApprox=false; }
    else if(gpsFix&&cityCentres[String(v.city||'').toLowerCase()]){ const c=cityCentres[String(v.city).toLowerCase()];
      v._distanceKm=haversineKm(gpsFix.lat,gpsFix.lng,Number(c.latitude),Number(c.longitude)); v._distanceApprox=true; }
    else { v._distanceKm=null; v._distanceApprox=false; }
  }
  let shown = list.map(v=>({v, d:{priceText:priceTextOf(v), dishes:(v.matched_dishes||[]).map(m=>({name:m.name,price:m.price_pkr}))}}));
  if(state.openOnly) shown = shown.filter(({v})=>v.open_now);
  const sort=state.sort;
  if(sort==='rating') shown.sort((a,b)=>(b.v.ratings.overall??-1)-(a.v.ratings.overall??-1));
  else if(sort==='reviews') shown.sort((a,b)=>b.v.ratings.count-a.v.ratings.count);
  else if(sort==='name') shown.sort((a,b)=>a.v.name.localeCompare(b.v.name));
  else if(sort==='distance') shown.sort((a,b)=>((a.v._distanceKm??Infinity)-(b.v._distanceKm??Infinity))||a.v.name.localeCompare(b.v.name));
  else if(aiSearchInfo&&aiSearchInfo.intent&&aiSearchInfo.intent.near&&gpsFix)
    shown.sort((a,b)=>((a.v._distanceKm??Infinity)-(b.v._distanceKm??Infinity))||a.v.name.localeCompare(b.v.name));
  const hasFilters=!!(state.cat||state.openOnly||state.sort);
  // Cross-city suggestion: nothing here, but the same search matches
  // elsewhere — say so and offer that city instead of a dead end.
  let crossCity='';
  if(!shown.length && state.city && (state.q||state.cat)){
    try{ const elsewhere=await loadVendors({city:''});
      if(seq!==homeSeq||my!==renderSeq) return;
      const others=elsewhere.filter(v=>v.city&&v.city!==state.city&&(!state.openOnly||v.open_now));
      if(others.length){ const byCity={}; others.forEach(v=>byCity[v.city]=(byCity[v.city]||0)+1);
        const best=Object.entries(byCity).sort((a,b)=>b[1]-a[1])[0];
        crossCity=`<div class="panel cross-city"><p>No matches in <b>${esc(state.city)}</b>, but ${others.length} place${others.length===1?'':'s'} match${others.length===1?'es':''} elsewhere — most in <b>${esc(best[0])}</b> (${best[1]}).</p><p><button class="btn" type="button" onclick="setCity(decodeURIComponent('${encArg(best[0])}'))">Show ${esc(best[0])}</button> <button class="btn" type="button" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)" onclick="setCity('')">Search all Pakistan</button></p></div>`; }
    }catch(e){}
  }
  const cards = shown.map(({v,d})=>{
    let dishLine='';
    if(q){ const hit=d.dishes.find(di=>di.name.toLowerCase().includes(q)); if(hit) dishLine=`<p class="dish-match">Serves: ${esc(hit.name)} — PKR ${hit.price}</p>`; }
    return vendorCard(v, d.priceText, dishLine);
  });
  const aiIds=new Set(((aiHome&&aiHome.recommendations)||[]).map(v=>Number(v.id)));
  const fast = shown.filter(({v})=>v.delivery_enabled&&!aiIds.has(Number(v.id)));
  const fastCards = fast.length>=4?fast.slice(0,8).map(({v,d})=>vendorCard(v, d.priceText, '')):[];
  // Hide categories with no listed places (in the selected city) so a
  // tap never lands on zero results; show the honest count on the
  // rest. The active category stays visible even at 0 so it can be
  // cleared. Older API without counts: show all, no counts claimed.
  const catCounts=(cats&&cats.counts&&typeof cats.counts==='object')?cats.counts:null;
  const catCountOf=c=>{ if(state.q){ const base=shown; return c===''?base.length:base.filter(({v})=>v.category===c).length; } return c===''?Number(cats.total):Number(catCounts[c]); };
  const catList=['', ...(cats.categories||[])].filter(c=>
    !catCounts || c==='' || c===state.cat || catCountOf(c)>0);
  const realCats=catList.filter(c=>c!==''); const catRow = realCats.length<3?'':catList.map(c=>{
    const photo=CAT_PHOTOS[c]||CAT_PHOTOS['All'];
    const n=catCounts?catCountOf(c):null;
    const countHtml=n===null?'':`<span class="cat-count">${n} place${n===1?'':'s'}</span>`;
    const aria=(c===''?'All categories':c)+(n===null?'':(', '+n+' place'+(n===1?'':'s')));
    return `<button type="button" class="cat-item${state.cat===c?' active':''}" aria-pressed="${state.cat===c}" aria-label="${esc(aria)}" onclick="setCategory(decodeURIComponent('${encArg(c)}'))"><img class="cat-img" src="${esc(photo)}" alt="" width="70" height="70" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'"><span>${c===''?'All':esc(c)}</span>${countHtml}</button>`;
  }).join('');
  // Plans & pricing is public (#/offers); home only links to it.
  const aiPanel=aiHome&&aiHome.recommendations&&aiHome.recommendations.length&&shown.length>3?`
  <section class="ai-panel" aria-label="Zaiqa AI recommendations">
    <div class="ai-head"><div><h2>✦ ${esc(aiHome.heading||'For you')}</h2>
    <p class="muted">${esc(aiHome.explanation||'')}</p></div>
    <span class="ai-badge">${aiHome.personal?'Personal · your data only':'Popular · cold start'}</span></div>
    ${aiHome.reorder?`<div class="ai-reorder"><div><b>Order again from ${esc(aiHome.reorder.vendor_name)}</b>
      <p class="muted">${aiHome.reorder.items.map(i=>esc(i.name)+' x'+i.qty).join(', ')} · PKR ${Number(aiHome.reorder.total_pkr).toLocaleString()} at today's prices</p></div>
      <button class="btn" type="button" onclick="aiReorder(${aiHome.reorder.vendor_id},'${encArg(JSON.stringify(aiHome.reorder.items))}')">Reorder</button></div>`:''}
    <div class="hscroll ai-scroll">${aiHome.recommendations.map(v=>{const nv=normalizeVendor(v);
      return vendorCard(nv,priceTextOf(nv),'');}).join('')}</div>
    <p class="ai-note">Zaiqa AI learns only from real Zaiqa orders, reviews, saved places${me&&me.role==='customer'?' and your searches':''}. ${me&&me.role==='customer'?'<a href="#/account">AI settings / delete AI data</a>':'Log in for personal picks.'}</p>
  </section>`:'';
  // Smart chips must never be dead ends: build them from dishes/
  // categories/prices actually listed right now (today the SAMPLE
  // nihari/kabab), so every chip returns a result. Generic examples
  // return only when a real catalogue can answer them.
  const chipQueries=(()=>{ const qs=[]; const seen=new Set();
    for(const {v} of shown){ const words=String(v.name||'').replace(/^SAMPLE\s*[—-]\s*/i,'').toLowerCase().split(/[^a-z]+/).filter(w=>w.length>3&&!['house','road','sample'].includes(w));
      const dish=words.slice(-2).join(' ')||String(v.category||'').toLowerCase();
      if(dish&&v.price_from_pkr){ const cap=Math.ceil(Number(v.price_from_pkr)/100)*100; const q=dish+' under '+cap;
        if(!seen.has(q)){seen.add(q);qs.push(q);} }
      if(qs.length>=3) break; }
    if(shown.some(({v})=>!v.is_sample)) qs.push('sasta chicken karahi','biryani under 800');
    else if(shown.some(({v})=>v.open_now&&String(v.category||'').toLowerCase()==='desi')) qs.push('desi open now');
    return [...new Set(qs)].slice(0,5); })();
  const aiChips=!state.q&&chipQueries.length?`<div class="ai-chips" aria-label="Smart search examples">
    <span class="ai-chips-label">Try smart search</span>
    <div class="ai-chips-row">${chipQueries.map(q=>`<button class="small ghost ai-example-chip" type="button" onclick="aiExampleSearch(decodeURIComponent('${encArg(q)}'))">${esc(q)}</button>`).join('')}</div>
  </div>`:'';
  const aiIntent=state.q&&aiSearchInfo&&aiSearchInfo.intent?`<div class="ai-intent" role="status">
    <b>✦ Smart search</b> understood: ${aiSearchInfo.intent.understood.length?aiSearchInfo.intent.understood.map(x=>`<span class="ai-chip">${esc(x)}</span>`).join(' '):'your words'}
    ${aiSearchInfo.intent.near&&!gpsFix?'<span class="muted">Tap location → Use my location for true distance sorting.</span>':''}
    ${aiSearchInfo.exact_match?'':shown.length?'<span class="muted">No exact match — closest places shown.</span>':'<span class="muted">No places to show for this yet — try removing price words, clear the search, or search all Pakistan.</span>'}
  </div>`:'';
  let recentHtml=''; try{const rv=JSON.parse(localStorage.getItem('zaiqa-recent')||'[]').filter(x=>shown.some(({v})=>v.id===x.id)); if(rv.length&&!state.q) recentHtml='<section aria-label="Recently viewed"><div class="section-head"><h2>Recently viewed</h2></div><div class="ai-chips-row">'+rv.map(x=>'<a class="small ghost ai-example-chip" href="#/vendor/'+x.id+'">'+esc(x.name)+(x.city?' · '+esc(x.city):'')+'</a>').join('')+'</div></section>';}catch(e){}
  paint(my, `
  ${recentHtml}${aiPanel}${aiChips}${aiIntent}${!state.q?budgetFinderHtml(shown):''}
  ${catRow?`<div class="section-head"><h2>Categories</h2></div><div class="cat-row">${catRow}</div>`:''}
  ${fastCards.length?`<div class="section-head"><h2>Delivery available</h2><span class="muted">${fast.length} with delivery</span></div><div class="hscroll">${fastCards.join('')}</div>`:''}
  <div class="section-head vendors-head" id="vendorsGrid"><div class="vendors-title-row"><h2>Restaurants</h2><span class="muted" id="resultCount" role="status">Showing ${shown.length} of ${list.length} place${list.length===1?'':'s'}${state.q?(' for “'+esc(state.q)+'”'):''}${state.city?(' in '+esc(state.city)):' across Pakistan'}${state.q&&aiSearchInfo&&!aiSearchInfo.exact_match&&shown.length?' · closest matches, not exact':''}${hasFilters?' · filters on':''}</span></div>
    <div class="filter-bar">${state.q?'<button class="small ghost filter-btn" type="button" title="Remove only the search text; city and filters stay" onclick="clearSearch()">Clear search</button>':''}${hasFilters?'<button class="small ghost filter-btn" type="button" title="Remove category, open-now and sort; your city stays" onclick="clearFilters()">Clear filters</button>':''}<button class="small${state.openOnly?'':' ghost'} filter-btn" type="button" aria-pressed="${state.openOnly}" onclick="toggleOpenOnly()">${state.openOnly?'● Open now only':'Open now only'}</button>
    <select id="sortSel" class="filter-btn filter-select" aria-label="Sort restaurants" onchange="setSort(this.value)">
      <option value="">Sort: Featured</option>
      <option value="rating"${sort==='rating'?' selected':''}${shown.some(({v})=>!v.is_sample&&v.ratings.count)?'':' disabled'}>Top rated${shown.some(({v})=>!v.is_sample&&v.ratings.count)?'':' (no reviews yet)'}</option>
      <option value="reviews"${sort==='reviews'?' selected':''}${shown.some(({v})=>!v.is_sample&&v.ratings.count)?'':' disabled'}>Most reviewed${shown.some(({v})=>!v.is_sample&&v.ratings.count)?'':' (no reviews yet)'}</option>
      <option value="name"${sort==='name'?' selected':''}>Name A–Z</option>
      <option value="distance"${sort==='distance'?' selected':''}>Nearest (GPS)</option>
    </select></div></div>
  ${(state.q||state.cat||state.openOnly||state.sort||state.city)?`<div class="active-chips" aria-label="Active search and filters">${state.q?`<button type="button" class="active-chip" onclick="clearSearch()">Search: ${esc(state.q)} ×</button>`:''}${state.cat?`<button type="button" class="active-chip" onclick="clearOneFilter('cat')">${esc(state.cat)} ×</button>`:''}${state.openOnly?`<button type="button" class="active-chip" onclick="clearOneFilter('open')">Open now ×</button>`:''}${state.sort?`<button type="button" class="active-chip" onclick="clearOneFilter('sort')">Sort: ${esc({rating:'Top rated',reviews:'Most reviewed',name:'Name A–Z',distance:'Nearest (GPS)'}[state.sort]||state.sort)} ×</button>`:''}${state.city?`<button type="button" class="active-chip" onclick="clearOneFilter('city')">${esc(state.city)} ×</button>`:''}</div>`:''}
  ${crossCity}
  <div class="grid${cards.length===1?' grid-single':cards.length===0?' grid-empty':cards.length===2?' grid-two':''}">${cards.length?cards.join(''):`<div class="panel empty-state"><h3>No restaurants match yet</h3><p class="muted">Nothing matches${state.q?(' “'+esc(state.q)+'”'):''}${state.city?(' in '+esc(state.city)):''} with these filters. Try one step wider — or use the filter bar above to widen the results:</p><p>${state.q?'<button class="btn" type="button" onclick="clearSearch()">Clear search</button> ':''}${hasFilters?'<button class="btn" type="button" onclick="clearFilters()">Clear filters</button> ':''}${state.q&&hasFilters?'<button class="btn" type="button" onclick="clearSearchAndFilters()">Clear search + filters</button> ':''}${state.city?'<button class="btn" type="button" onclick="clearOneFilter(\'city\')">Search all Pakistan</button>':'<a class="btn" href="#/offers">Own a restaurant? List it</a>'}</p></div>`}</div>
  ${homeFooter()}
`);
  initNewsletterButton();
  if(scrollToResults){ scrollToResults=false; const el=document.getElementById('vendorsGrid'); if(el) el.scrollIntoView({behavior:'smooth',block:'start'}); }
}

window.setSort=async(val)=>{
  if(val==='distance'&&!gpsFix){
    try{ const {near}=await useMyLocation(null);
      if(near&&!state.city){ state.city=near.name;
        try{localStorage.setItem('zaiqa-city',state.city);}catch(e){}
        paintLocation(); }
      showToast('Sorting by distance from your GPS'+(near?(' · nearest city '+near.name):'')+'.');
    }catch(e){ showToast(e.message); const sel=document.getElementById('sortSel'); if(sel) sel.value=state.sort||''; return; }
  }
  state.sort=val||''; syncSearchUrl(); renderHome();
};
window.toggleOpenOnly=()=>{ state.openOnly=!state.openOnly; syncSearchUrl(); renderHome(); };
window.toggleSave=async(id, ev)=>{
  if(ev) ev.preventDefault();
  // Clear message, not a silent bounce: say why login is needed. The
  // toast survives the hash change, so it is readable on Login too.
  if(!me){ try{sessionStorage.setItem('zaiqa-after-login',location.hash||'#/');}catch(e){} showToast('Log in to save this restaurant — we will bring you back here.'); location.hash='#/login'; return; }
  if(me.role!=='customer'){
    const role=me.role==='owner'?'admin':me.role;
    showToast('You are signed in as '+role+' — saving places is for customer accounts. Sign out and log in as a customer to save.');
    return;
  }
  try{
    let saveRes;
    if(savedIds.has(id)){ saveRes=await api('DELETE','/api/saved',{vendor_id:id}); savedIds.delete(id); }
    else { saveRes=await api('POST','/api/saved',{vendor_id:id}); savedIds.add(id); }
    const on=savedIds.has(id);
    document.querySelectorAll('[data-save-id="'+id+'"]').forEach(b=>{
      b.classList.toggle('saved',on); b.textContent=on?'♥':'♡';
      b.setAttribute('aria-pressed',String(on));
      b.title=on?'Saved — select to remove':'Save this place'; });
    showToast(saveRes&&saveRes.queued?saveRes.note:(on?'Saved to your places ♥':'Removed from saved places'));
    if((location.hash.replace(/^#\//,'')||'')==='saved') render();
  }catch(e){ showToast(e.message); }
};
window.cartAdd=async(id, delta)=>{
  const item=(window.__menu||[]).find(m=>m.id===id); if(!item) return;
  if(delta>0 && window.__vendor && window.__vendor.is_sample){ alert('Sample listing — ordering is off, so dishes cannot be added to the cart.'); return; }
  // Validate first: an unavailable dish must never wipe the existing cart.
  if(delta>0 && !item.available){ alert('This dish is currently unavailable.'); return; }
  // Never silently wipe a cart from another restaurant.
  if(delta>0 && window.__vendor && cartVendorId && Number(cartVendorId)!==Number(window.__vendor.id)
     && Object.keys(cart).length){
    const vals=await openFormModal('Your cart has dishes from '+(cartVendorName||'another restaurant')+'. Adding a dish here clears that cart — keep it instead and finish that order first?', [],
      'Clear old cart and add');
    if(!vals){ showToast('Kept your cart from '+(cartVendorName||'the other restaurant')+' — open Cart to finish it.'); return; }
    for(const k of Object.keys(cart)) delete cart[k];
    cartVendorId=window.__vendor.id; cartVendorName=window.__vendor.name||'';
    saveCart(); render();
  }
  if(window.__vendor && !Object.keys(cart).length){ cartVendorId=window.__vendor.id; cartVendorName=window.__vendor.name||''; }
  cart[id]=Math.min(20,Math.max(0,(cart[id]||0)+delta));
  if(cart[id]===0) delete cart[id];
  const el=document.getElementById('qty-'+id); if(el) el.textContent=cart[id]||0;
  document.querySelectorAll('button[aria-label^="Remove one"]').forEach(b=>{ if(b.getAttribute('onclick')==='cartAdd('+id+',-1)') b.disabled=!(cart[id]>0); });
  if(delta>0 && cart[id]>=20) showToast('Maximum 20 of one dish per order.');
  saveCart(); renderCartBar();
};
window.cartRemove=(id)=>{ delete cart[id]; saveCart(); const el=document.getElementById('qty-'+id); if(el) el.textContent='0'; renderCartBar(); };
window.cartClear=()=>{ for(const k of Object.keys(cart)) delete cart[k]; if(window.__vendor){ cartVendorId=window.__vendor.id; cartVendorName=window.__vendor.name||''; } saveCart(); document.querySelectorAll('[id^="qty-"]').forEach(el=>el.textContent='0'); renderCartBar(); };
window.directWhatsAppOrder=async(menuId)=>{
  const v=window.__vendor; if(!v) return;
  if(v.is_sample){ alert('Sample listing — WhatsApp ordering is off. This is not a real restaurant.'); return; }
  if(menuId) await cartAdd(menuId,1); // warns before clearing another restaurant's cart
  if(!Object.keys(cart).length){ alert('Add a dish first, then tap Direct WhatsApp order.'); return; }
  renderCartBar();
  const bar=document.getElementById('cartBar');
  if(bar){ bar.scrollIntoView({behavior:'smooth',block:'center'}); const n=document.getElementById('ordName'); if(n) setTimeout(()=>n.focus(),350); }
};
function cartTotal(){ return (window.__menu||[]).reduce((a,m)=>a+(cart[m.id]||0)*m.price_pkr,0); }
function renderCartBar(){
  const bar=document.getElementById('cartBar'); if(!bar) return;
  const n=Object.values(cart).reduce((a,b)=>a+b,0);
  const v=window.__vendor;
  if(!n || !v || (cartVendorId && Number(cartVendorId)!==Number(v.id))){ bar.hidden=true; return; }
  const total=cartTotal();
  const fee = v.delivery_enabled ? (Number(v.delivery_fee_pkr)||0) : 0;
  const methods=String(v.payment_methods||'Cash on Delivery').split(',').map(x=>x.trim()).filter(Boolean);
  const prev={}; ['ordName','ordPhone','ordAddress','ordNotes','ordPay'].forEach(id=>{ const el=document.getElementById(id); if(el) prev[id]=el.value; });
  let block='';
  if(v.is_sample) block='<p><b>Sample listing</b> — not a real restaurant, so ordering is off.</p>';
  else if(!v.open_now && offOnline) block=`<p><b>${esc(vendorStatus(v).text)}</b>. You can browse the menu and order when it is open.</p>`;
  else if(!v.delivery_enabled && offOnline) block='<p><b>No delivery</b> — dine-in / takeaway only. Please call the restaurant to confirm before going.</p>';
  else if(total < (v.min_order_pkr||0)) block=`<p><b>Minimum order PKR ${v.min_order_pkr}</b> — add PKR ${v.min_order_pkr-total} more to order.</p>`;
  const cartItems=(window.__menu||[]).filter(m=>cart[m.id]).map(m=>`<div class="cart-line"><span><b>${esc(m.name)}</b><br><span class="muted">PKR ${m.price_pkr} each · PKR ${m.price_pkr*cart[m.id]}</span></span><span class="qty"><button class="qty-btn" type="button" aria-label="Remove one ${esc(m.name)}" onclick="cartAdd(${m.id},-1)">−</button><b>${cart[m.id]}</b><button class="qty-btn" type="button" aria-label="Add one ${esc(m.name)}" onclick="cartAdd(${m.id},1)">+</button><button class="small ghost" type="button" onclick="cartRemove(${m.id})">Remove</button></span></div>`).join('');
  bar.innerHTML=`<div style="flex:1;min-width:260px"><b>${n} item${n>1?'s':''} · Items PKR ${total}${fee?' + delivery PKR '+fee+' = <b>PKR '+(total+fee)+'</b>':''}</b>
  <div class="cart-lines">${cartItems}</div><div id="aiCartBox" class="ai-cart" aria-live="polite"></div>
  ${block?'':`<br><span class="muted">WhatsApp ticket: this same order is recorded in the restaurant dashboard. Zaiqa commission: Rs 0 — pay the restaurant directly on WhatsApp confirmation.</span>`}
  ${block}
  ${block?'':`<div style="display:grid;gap:6px;margin-top:8px">
    <label for="ordName">Your name</label><input id="ordName" placeholder="Your name" autocomplete="name" value="${esc(prev.ordName||'')}">
    <label for="ordPhone">Mobile number</label><input id="ordPhone" placeholder="Mobile, e.g. 0300-1234567" autocomplete="tel" value="${esc(prev.ordPhone||'')}">
    <label for="ordAddress">Delivery address</label><input id="ordAddress" placeholder="Complete delivery address" autocomplete="street-address" value="${esc(prev.ordAddress||'')}">
    <span class="gps-pin-row"><button class="small ghost" type="button" onclick="gpsDeliveryPin(this)">◎ Use my location for delivery pin</button><span class="muted gps-pin-note" aria-live="polite">Only on tap. The pin is added to the address above — edit or remove it before ordering; it is sent only if you keep it and place the order.</span></span>
    <label for="ordType">Order type</label><select id="ordType"><option value="delivery">Delivery</option><option value="pickup">Pickup / takeaway (no delivery fee)</option></select><label for="ordWhen">When (optional, e.g. today 8pm)</label><input id="ordWhen" placeholder="As soon as possible"><label for="ordType">Order type</label><select id="ordType"><option value="delivery">Delivery</option><option value="pickup">Pickup / takeaway (no delivery fee)</option></select><label for="ordWhen">When (optional, e.g. today 8pm)</label><input id="ordWhen" placeholder="As soon as possible"><label for="ordPay">Payment method</label><select id="ordPay">${methods.map(m=>`<option${prev.ordPay===m?' selected':''}>${esc(m)}</option>`).join('')}</select>
    <label for="ordNotes">Instructions (optional)</label><input id="ordNotes" placeholder="Instructions (optional)" value="${esc(prev.ordNotes||'')}">
  </div>`}
  <div id="ordMsg" aria-live="polite"></div></div>
  ${block?'':`<button class="btn" id="ordBtn" onclick="placeWhatsAppOrder()">${offOnline?'Order on WhatsApp':'📴 Save order draft — send when online'}</button>`}
  <button class="small ghost" onclick="cartClear()">Clear</button>`;
  bar.hidden=false;
  loadAiCart(v);
}
let aiCartSeq=0;
async function loadAiCart(v){
  const box=document.getElementById('aiCartBox'); if(!box||!v||v.is_sample||!offOnline) return;
  const seq=++aiCartSeq;
  const items=Object.entries(cart).map(([id,qty])=>({menu_item_id:Number(id),qty}));
  if(!items.length) return;
  let distanceKm=null;
  if(gpsFix&&v.latitude!=null&&v.longitude!=null)
    distanceKm=Math.round(haversineKm(gpsFix.lat,gpsFix.lng,Number(v.latitude),Number(v.longitude))*2)/2;
  try{
    const j=await api('POST','/api/ai/cart',{vendor_id:v.id,items,distance_km:distanceKm});
    if(seq!==aiCartSeq) return;
    const eta=j.eta?`<p class="ai-eta"><b>✦ ETA ${j.eta.eta_min}–${j.eta.eta_max} min</b> <span class="muted">(${esc(j.eta.confidence)} confidence · ${esc(j.eta.basis)}. ${esc(j.eta.note)})</span></p>`:'';
    const adds=(j.add_ons||[]).length?`<p class="ai-add-title"><b>Complete your meal</b> <span class="muted">from real orders here</span></p>
      <div class="ai-add-row">${j.add_ons.map(m=>`<button class="ai-add" type="button" onclick="cartAdd(${m.id},1)"><b>+ ${esc(m.name)}</b><span>PKR ${m.price_pkr} · ${esc(m.why)}</span></button>`).join('')}</div>`:'';
    box.innerHTML=eta+adds;
  }catch(e){ /* cart works without AI */ }
}
window.gpsFillPin=async(btn)=>{
  const form=btn.closest('form'); const note=form?form.querySelector('.gps-fill-note'):null;
  btn.disabled=true;
  try{ const {fix}=await useMyLocation(note);
    if(form){ form.latitude.value=fix.lat.toFixed(6); form.longitude.value=fix.lng.toFixed(6); }
    if(note) note.textContent='Pin filled from this device — check it is the restaurant, then save/submit.';
  }catch(e){ if(note) note.textContent=e.message; }
  finally{ btn.disabled=false; }
};
window.gpsDeliveryPin=async(btn)=>{
  const note=btn.parentElement.querySelector('.gps-pin-note');
  btn.disabled=true;
  try{ const {fix,near}=await useMyLocation(note);
    const addr=document.getElementById('ordAddress');
    const pin='GPS pin: '+fix.lat.toFixed(6)+', '+fix.lng.toFixed(6)+(near?(' (near '+near.name+')'):'');
    if(addr&&!addr.value.includes('GPS pin:')) addr.value=(addr.value.trim()?addr.value.trim()+' · ':'')+pin;
    if(note) note.textContent='Pin added above. Check it, add house/street details, or remove it — it is sent to the restaurant only if you keep it and place the order.';
  }catch(e){ if(note) note.textContent=e.message+' Type your delivery address instead.'; }
  finally{ btn.disabled=false; }
};
window.placeWhatsAppOrder=async()=>{
  const v=window.__vendor; const btn=document.getElementById('ordBtn'); const msg=document.getElementById('ordMsg');
  const items=Object.entries(cart).map(([id,qty])=>({menu_item_id:Number(id),qty}));
  if(!v||!items.length){ if(msg) msg.innerHTML='<p>Add a dish first — your cart is empty, so there is nothing to order yet.</p>'; return; }
  let recorded=false;
  if(btn){ btn.disabled=true; btn.textContent='Recording order…'; }
  try{
    if(me&&!csrfToken) await getCsrf();
    // One client request id per checkout attempt: a double-tap or a
    // retry after a network drop returns the same recorded order
    // instead of creating a second one. A changed cart = a new id.
    const fingerprint=v.id+'|'+items.map(i=>i.menu_item_id+'x'+i.qty).join(',')+'|'+document.getElementById('ordPhone').value;
    let reqId=null;
    try{ const saved=JSON.parse(sessionStorage.getItem('zaiqa-order-req')||'null');
      if(saved&&saved.fingerprint===fingerprint) reqId=saved.id; }catch(e){}
    if(!reqId){ reqId=(window.crypto&&crypto.randomUUID)?crypto.randomUUID()
      :('zq-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12));
      try{ sessionStorage.setItem('zaiqa-order-req',JSON.stringify({id:reqId,fingerprint})); }catch(e){} }
    const r=await fetch('/api/order-intents',{method:'POST',credentials:'include',
      headers:{'Content-Type':'application/json',...(csrfToken?{'X-CSRF-Token':csrfToken}:{})},body:JSON.stringify({
      vendor_id:v.id, items, client_request_id:reqId,
      customer_name:document.getElementById('ordName').value,
      customer_phone:document.getElementById('ordPhone').value,
      delivery_address:document.getElementById('ordAddress').value,
      order_type:document.getElementById('ordType')?.value||'delivery',instructions:((document.getElementById('ordWhen')?.value?'Scheduled: '+document.getElementById('ordWhen').value+'. ':'')+document.getElementById('ordNotes').value),
      payment_method:document.getElementById('ordPay').value })});
    const j=await r.json();
    if(!r.ok){ if(msg) msg.innerHTML='<p>'+esc(j.error||'Order could not be placed.')+'</p>'; return; }
    if(j.queued){ if(msg) msg.innerHTML='<p>'+esc(j.note||'Saved as an order draft — NOT placed yet.')+'</p><p class="muted">Your cart stays saved. When you reconnect it will be sent once, then you confirm with the restaurant on WhatsApp.</p>'; return; }
    if(msg) msg.innerHTML=(j.duplicate
        ?'<p>✅ This order was already recorded — no second order was created.</p>'
        :'<p>✅ Order recorded — <b>not confirmed yet</b>. Open WhatsApp below and press Send; the restaurant confirms availability, price and delivery there.</p>')
      +'<p>Reference <b>'+esc(j.reference||'')+'</b>'
      +(j.tracking_code?' · Tracking code <b>'+esc(j.tracking_code)+'</b> — keep both':' — use the tracking code from your first attempt')
      +', then check status at <a href="#/track">Track order</a>. Status now: <b>'+esc(statusLabel(j))+'</b></p>'
      +(j.whatsapp_url?'<p><a class="btn" href="'+esc(j.whatsapp_url)+'" target="_blank" rel="noopener">Open WhatsApp to send it</a></p>':'');
    recorded=true; try{localStorage.setItem('zaiqa-checkout',JSON.stringify({name:document.getElementById('ordName').value,phone:document.getElementById('ordPhone').value,address:document.getElementById('ordAddress').value}));}catch(e){}
    try{ sessionStorage.removeItem('zaiqa-order-req'); }catch(e){}
    for(const k of Object.keys(cart)) delete cart[k]; saveCart();
    document.querySelectorAll('[id^="qty-"]').forEach(el=>el.textContent='0');
    if(j.whatsapp_url) window.open(j.whatsapp_url,'_blank','noopener');
  }catch(e){ if(msg) msg.innerHTML='<p>Couldn\'t send your order. Check your connection and try again, or call the restaurant.</p>'; }
  finally{ if(btn){ if(recorded){ btn.disabled=true; btn.textContent='Order recorded ✓'; }
    else { btn.disabled=false; btn.textContent=offOnline?'Order on WhatsApp':'📴 Save order draft — send when online'; } } }
};
// In-page form modal (replaces window.prompt, which some browsers and
// webviews suppress silently — a report typed into a prompt that never
// appears is a report that never gets sent). Returns the submitted values
// as an object, or null when the user cancels.
function openFormModal(title, fields, submitLabel){
  return new Promise((resolve)=>{
    const old=document.getElementById('zqModal'); if(old) old.remove();
    const overlay=document.createElement('div');
    overlay.id='zqModal';
    overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px';
    const card=document.createElement('div');
    card.className='zq-modal-card'; card.style.cssText='background:var(--card);color:var(--ink);border-radius:16px;max-width:480px;width:100%;padding:20px;box-shadow:0 12px 40px rgba(0,0,0,.3)';
    card.innerHTML=`<h3 style="margin:0 0 12px">${esc(title)}</h3>`;
    const form=document.createElement('form');
    for(const f of fields){
      const wrap=document.createElement('div'); wrap.style.marginBottom='12px';
      const lab=document.createElement('label'); lab.textContent=f.label; lab.style.cssText='display:block;font-weight:600;margin-bottom:4px';
      wrap.appendChild(lab);
      let input;
      if(f.type==='textarea'){ input=document.createElement('textarea'); input.rows=3; }
      else if(f.type==='select'){ input=document.createElement('select'); for(const o of (f.options||[])){ const op=document.createElement('option'); op.value=o.value; op.textContent=o.label; if(o.value===f.value) op.selected=true; input.appendChild(op); } }
      else { input=document.createElement('input'); input.type='text'; }
      input.name=f.key; input.style.cssText='width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px;font:inherit;background:var(--card);color:var(--ink)';
      if(f.placeholder) input.placeholder=f.placeholder;
      if(f.value && f.type!=='select') input.value=f.value;
      if(f.required) input.required=true;
      wrap.appendChild(input); form.appendChild(wrap);
    }
    const row=document.createElement('div'); row.style.cssText='display:flex;gap:10px;justify-content:flex-end;margin-top:16px';
    const cancel=document.createElement('button'); cancel.type='button'; cancel.textContent='Cancel'; cancel.className='small ghost';
    const submit=document.createElement('button'); submit.type='submit'; submit.textContent=submitLabel||'Send'; submit.className='btn';
    row.appendChild(cancel); row.appendChild(submit); form.appendChild(row);
    const msg=document.createElement('div'); msg.className='muted'; msg.style.marginTop='10px'; form.appendChild(msg);
    card.appendChild(form); overlay.appendChild(card); document.body.appendChild(overlay);
    const close=(val)=>{ overlay.remove(); resolve(val); };
    cancel.onclick=()=>close(null);
    overlay.addEventListener('keydown',e=>{ if(e.key==='Escape') close(null); });
    overlay.addEventListener('click',e=>{ if(e.target===overlay) close(null); });
    form.onsubmit=(e)=>{ e.preventDefault();
      const out={}; let ok=true;
      for(const f of fields){ const el=form.elements[f.key]; out[f.key]=(el.value||'').trim(); if(f.required && !out[f.key]) ok=false; }
      if(!ok){ msg.textContent='Please fill in the required fields.'; return; }
      close(out);
    };
    const first=form.querySelector('input,textarea,select'); if(first) first.focus();
  });
}
window.reportListing=async(vendorId, type, menuItemId)=>{
  const vals=await openFormModal('Report this listing', [
    {key:'type', label:'What is wrong?', type:'select', value:type, options:[
      {value:'wrong_price', label:'Wrong price'},
      {value:'wrong_phone', label:'Wrong phone number'},
      {value:'closed', label:'Shop is closed'},
      {value:'moved', label:'Shop moved'},
      {value:'wrong_info', label:'Wrong info'},
      {value:'other', label:'Something else'}]},
    {key:'message', label: type==='wrong_price' ? 'What is wrong with this price? (e.g. listed PKR 450, counter charges PKR 500)' : 'Tell us what is wrong (5-500 characters)', type:'textarea', required:true, placeholder:'e.g. listed PKR 450, counter charges PKR 500'},
  ], 'Send report');
  if(!vals) return;
  try{ const rj=await api('POST','/api/reports',{vendor_id:vendorId, menu_item_id:menuItemId||undefined, type:vals.type, message:vals.message}); alert(rj.queued?rj.note:'Thanks — we\'ll take a look.'); }
  catch(e){ alert(e.message); }
};
window.shareVendor=async(id)=>{ const url=location.origin+'/#/vendor/'+id;
  try{ await navigator.clipboard.writeText(url); showToast('Link copied — paste it anywhere to share this place.'); }
  catch(e){ await openFormModal('Copy this link', [{key:'url', label:'Link', type:'text', value:url}], 'Done'); } };
async function renderSaved(my){ my = my ?? ++renderSeq;
  if(!me){ app.innerHTML='<h1>Saved places</h1><div class="panel"><p>Saved places are your favourite restaurants. Tap the heart (♡) on any restaurant to keep it here for quick reordering.</p><p class="muted">Log in to save places privately in your account.</p><p><a class="btn" href="#/login">Login</a> <a class="btn" href="#/" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Browse restaurants</a></p></div>'; return; }
  if(me.role!=='customer'){ app.innerHTML=wrongRolePanel('Saved places'); return; }
  const j=await api('GET','/api/saved');
  const list=(j.vendors||[]).map(normalizeVendor);
  const details=list.map(v=>({priceText:v.price_from_pkr==null?'Prices on menu page':('PKR '+v.price_from_pkr+(v.price_to_pkr&&v.price_to_pkr!==v.price_from_pkr?(' – '+v.price_to_pkr):''))}));
  paint(my, `<h1>Saved places</h1>${offlinePanel()}`+`<p class="muted">Your favourite restaurants — select the heart again on any card to remove it.</p>
  <div class="grid">${list.length?list.map((v,i)=>vendorCard(v, details[i].priceText, '')).join(''):'<div class="panel empty-state"><h3>Nothing saved yet</h3><p class="muted">Select the heart (♡) on any restaurant and it will stay here for quick reordering and saved-place offers.</p><p><a class="btn" href="#/">Browse restaurants</a></p></div>'}</div>`);
}
// One changing newsletter button (Hashir): subscribed account/email
// shows Unsubscribe only, everyone else Subscribe only. Signed-in
// state comes from the server; a guest is remembered on this device
// only after they confirm by email — never by typing an address.
let nlSubscribedEmail='';
function paintNewsletterButton(){
  const input=document.getElementById('nlEmail'), btn=document.getElementById('nlBtn');
  if(!input||!btn) return;
  const on=!!nlSubscribedEmail&&input.value.trim().toLowerCase()===nlSubscribedEmail;
  btn.textContent=on?'Unsubscribe':'Subscribe';
  btn.setAttribute('aria-pressed',on?'true':'false');
  btn.classList.toggle('ghost',on); btn.classList.toggle('primary',!on);
}
window.newsletterInputChanged=()=>paintNewsletterButton();
async function initNewsletterButton(){
  const input=document.getElementById('nlEmail'); if(!input) return;
  try{
    if(me&&me.email){
      const j=await api('GET','/api/newsletter/status');
      if(!document.getElementById('nlEmail')) return;
      input.value=j.email||me.email;
      nlSubscribedEmail=j.subscribed?String(j.email||me.email).toLowerCase():'';
      if(j.pending) document.getElementById('nlMsg').textContent='Check your email to confirm subscribing.';
    }else{
      const remembered=(localStorage.getItem('zaiqa-newsletter-email')||'').toLowerCase();
      if(remembered){ input.value=remembered; nlSubscribedEmail=remembered; }
    }
  }catch(e){}
  paintNewsletterButton();
}
window.toggleNewsletter=async(e)=>{ e.preventDefault();
  const input=e.target.email, btn=document.getElementById('nlBtn'), msg=document.getElementById('nlMsg');
  const email=input.value.trim().toLowerCase();
  const on=!!nlSubscribedEmail&&email===nlSubscribedEmail;
  if(btn) btn.disabled=true;
  try{
    if(on){
      const j=await api('DELETE','/api/newsletter',{email});
      if(j.unsubscribed){ nlSubscribedEmail=''; try{localStorage.removeItem('zaiqa-newsletter-email');}catch(err){} }
      msg.textContent=' ✓ '+(j.note||'Unsubscribed.');
    }else{
      const j=await api('POST','/api/newsletter',{email});
      if(j.subscribed){ nlSubscribedEmail=email; try{localStorage.setItem('zaiqa-newsletter-email',email);}catch(err){} }
      msg.textContent=' ✓ '+(j.message||j.note||'Subscribed.');
    }
  }catch(err){ msg.textContent=' ✗ '+err.message; }
  if(btn) btn.disabled=false;
  paintNewsletterButton();
};
function renderNewsletterToken(kind,qs){
  const p=new URLSearchParams(qs||'');
  const email=p.get('email')||'', token=p.get('token')||'';
  setSeo(kind==='confirm'?'Confirm newsletter signup — Zaiqa':'Confirm newsletter unsubscribe — Zaiqa');
  app.innerHTML=`<h1>${kind==='confirm'?'Confirm your signup':'Confirm unsubscribe'}</h1><div class="panel">
  <p>${kind==='confirm'
    ?'Tap below to subscribe <b>'+esc(email)+'</b> to the Zaiqa newsletter. If you did not ask for this, just close this page — nothing happens.'
    :'Tap below to unsubscribe <b>'+esc(email)+'</b> from the Zaiqa newsletter. If you did not ask for this, just close this page — nothing changes.'}</p>
  <button class="btn" type="button" id="nlTokenBtn">${kind==='confirm'?'Yes, subscribe me':'Yes, unsubscribe me'}</button>
  <span id="nlTokenMsg" class="muted"></span></div>`;
  document.getElementById('nlTokenBtn').onclick=async()=>{
    const btn=document.getElementById('nlTokenBtn'), msg=document.getElementById('nlTokenMsg');
    btn.disabled=true;
    try{ const j=kind==='confirm'
        ?await api('POST','/api/newsletter/confirm',{email,token})
        :await api('POST','/api/newsletter/unsubscribe',{email,token});
      try{ if(kind==='confirm') localStorage.setItem('zaiqa-newsletter-email',email.toLowerCase()); else localStorage.removeItem('zaiqa-newsletter-email'); }catch(e){}
      msg.textContent=' ✓ '+(j.note||'Done.'); }
    catch(err){ msg.textContent=' ✗ '+err.message; btn.disabled=false; }
  };
}


/* v1.4.71 self-hosted map: tiles served by Zaiqa itself
   (/api/map-tile proxies OpenStreetMap tiles server-side).
   Hashir's PC network cannot reach Google OR OpenStreetMap
   (DNS failure -> fallback only) while his phone can, so the
   browser must only talk to Zaiqa's own domain. Same real map,
   same top position, PC and phone. Open/directions links still
   go to OpenStreetMap only when tapped. */
const OSM_CITY_CENTRES={peshawar:[34.0151,71.5249],karachi:[24.8608,67.0011],islamabad:[33.7294,73.0931],lahore:[31.5204,74.3587],rawalpindi:[33.5651,73.0169],multan:[30.1575,71.5249],faisalabad:[31.4504,73.1350],gujranwala:[32.1877,74.1945],quetta:[30.1798,66.9750],hyderabad:[25.3960,68.3578]};
function osmOpenUrl(lat,lng,zoom){ return 'https://www.openstreetmap.org/?mlat='+lat.toFixed(6)+'&mlon='+lng.toFixed(6)+'#map='+(zoom||16)+'/'+lat.toFixed(6)+'/'+lng.toFixed(6); }
function osmDirectionsUrl(a,b){ return 'https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route='+a.lat.toFixed(6)+'%2C'+a.lng.toFixed(6)+'%3B'+b.lat.toFixed(6)+'%2C'+b.lng.toFixed(6); }
async function vendorMapCentre(v){
  if(!v.is_sample&&v.latitude!=null&&v.longitude!=null) return {lat:Number(v.latitude),lng:Number(v.longitude),zoom:16,exact:true};
  let locs=locationsCache;
  if(!locs){ try{ locs=await Promise.race([fetchLocations(),new Promise(r=>setTimeout(()=>r([]),900))]); }catch(e){ locs=[]; } }
  const hit=(locs||[]).find(l=>String(l.name||'').toLowerCase()===String(v.city||'').toLowerCase()&&l.latitude!=null&&l.longitude!=null);
  if(hit) return {lat:Number(hit.latitude),lng:Number(hit.longitude),zoom:12,exact:false};
  const known=OSM_CITY_CENTRES[String(v.city||'').trim().toLowerCase()];
  if(known) return {lat:known[0],lng:known[1],zoom:12,exact:false};
  return {lat:30.3753,lng:69.3451,zoom:6,exact:false};
}
window.gpsRouteMap=async(btn)=>{
  const v=window.__vendor; if(!v) return;
  const note=document.querySelector('.gps-route-note');
  btn.disabled=true;
  try{ const {fix}=await useMyLocation(note);
    const dest=window.__vendorMapCentre||await vendorMapCentre(v);
    const wrap=document.querySelector('.map-wrap');
    if(wrap){ renderVendorTiles(wrap,fitMapView(fix,dest,wrap),
        [{lat:dest.lat,lng:dest.lng,label:'📍'},{lat:fix.lat,lng:fix.lng,label:'◎'}]);
      wrap.scrollIntoView({behavior:'smooth',block:'start'}); }
    const km=haversineKm(fix.lat,fix.lng,dest.lat,dest.lng);
    const dist=document.getElementById('vendorDistance');
    if(dist) dist.textContent='◎ '+fmtKm(km)+' from your GPS location'+(dest.exact?'.':' (to the listed city area).');
    if(note) note.innerHTML='Map now shows your location and the restaurant area. <a href="'+esc(osmDirectionsUrl(fix,dest))+'" target="_blank" rel="noopener"><b>Open turn-by-turn route</b></a> · '+esc(fmtKm(km))+' away'+(dest.exact?'':', to the city area (exact pin not listed)')+'.';
  }catch(e){ if(note) note.textContent=e.message; showToast(e.message); }
  finally{ btn.disabled=false; }
};
async function renderVendor(id, my){ my = my ?? ++renderSeq;
  const j=await fetch('/api/vendors/'+encodeURIComponent(id)).then(r=>r.json()).catch(()=>({error:'network'}));
  if(j.error||!j.vendor){ setSeo('Restaurant not found — Zaiqa');
    paint(my, `<h1>Restaurant not found</h1><div class="panel"><p>This restaurant link is no longer available, or the restaurant is not public yet.</p><p><a class="btn" href="#/">Browse restaurants</a> <a class="btn" href="#/offers" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Own a restaurant?</a></p><p class="muted">Need help? Email <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a>.</p></div>`); return; }
  const v=normalizeVendor(j.vendor);
  setSeo(`${v.name} — ${v.category||'Food'} in ${v.city||'Pakistan'} | Zaiqa`, (v.description||'').slice(0,160)||undefined);
  window.__menu=v.menu; window.__vendor=v;
  try{const rv=JSON.parse(localStorage.getItem('zaiqa-recent')||'[]').filter(x=>x.id!==v.id);rv.unshift({id:v.id,name:v.name,city:v.city||'',category:v.category||''});localStorage.setItem('zaiqa-recent',JSON.stringify(rv.slice(0,6)));}catch(e){}
  if(me&&me.role==='customer'&&prefs.ai&&offOnline)
    api('POST','/api/ai/event',{event_type:'view',vendor_id:v.id}).catch(()=>{});
  const cartElsewhere=Object.keys(cart).length&&cartVendorId&&Number(cartVendorId)!==Number(v.id);
  if(!Object.keys(cart).length){ cartVendorId=v.id; cartVendorName=v.name||''; saveCart(); }
  const img=v.primary_image_url||FALLBACK_IMG;
  const mapCentre=await vendorMapCentre(v); window.__vendorMapCentre=mapCentre;
  window.__vendorMapView={lat:mapCentre.lat,lng:mapCentre.lng,zoom:mapCentre.zoom};
  const mapOpenUrl=osmOpenUrl(mapCentre.lat,mapCentre.lng,mapCentre.zoom);
  const steps=[
    {label:v.is_sample?'Sample listing':'Listed', done:true},
    {label:'Delivery', done:!!v.delivery_enabled},
    {label:'Open now', done:!!v.open_now},
  ];
  const fmt=d=>d?String(d).slice(0,10):'—';
  const pktDay=new Date(Date.now()+5*3600*1000).getUTCDay();
  const hasRealAddress=!v.is_sample && !!(v.address&&v.address.trim());
  paint(my, `
  ${cartElsewhere?`<div class="panel" role="status"><b>Your cart is from ${esc(cartVendorName||'another restaurant')}.</b> <span class="muted">It is kept as-is. Adding a dish here will ask before clearing it.</span> <a class="btn" href="#/cart">View cart</a> <button class="small ghost" type="button" onclick="cartSwitchClear(${v.id})">Clear it and order here</button></div>`:''}
  <p class="vendor-back-row"><a class="small ghost vendor-back" href="#/">← Back to restaurants</a></p>
  <h1 class="sr-only">${esc(v.name)} — ${esc(v.category||'Food')} in ${esc(v.city||'Pakistan')}</h1><div class="panel vendor-map-panel"><h2>Location &amp; map</h2>  <div class="map-wrap map-center" aria-label="Map centred on ${esc(v.name)}">
    <div class="map-tiles" aria-hidden="true"></div>
    <div class="map-loading" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span> Loading map…</div>
    <div class="map-fallback" role="status" hidden>
      <div class="map-fallback-pin" aria-hidden="true">◎</div>
      <p class="map-fallback-title">Map could not load here</p>
      <p class="map-fallback-text">${esc(v.name)}${v.is_sample?' · sample area only':''}${[v.area,v.city].filter(Boolean).length?(' — '+esc([v.area,v.city].filter(Boolean).join(', '))):''}. Please retry, or open the location in OpenStreetMap.</p>
      <p class="map-fallback-actions"><button class="btn" type="button" onclick="retryVendorMap(this)">Retry map</button><a class="btn ghost-btn" href="${esc(mapOpenUrl)}" target="_blank" rel="noopener">Open in OpenStreetMap</a></p>
    </div>
    <div class="map-pins" aria-hidden="true"></div>
    <div class="map-zoom"><button type="button" aria-label="Zoom map in" onclick="zoomVendorMap(1)">+</button><button type="button" aria-label="Zoom map out" onclick="zoomVendorMap(-1)">−</button></div>
    <div class="map-attrib">© OpenStreetMap contributors</div>
    <div class="map-overlay">
      <span class="map-pill" title="${esc(v.name)}">${esc(v.name)}${v.is_sample?' · sample area only':''}</span>
      <span class="map-live status-${vendorStatus(v).kind}"><span class="status-dot" aria-hidden="true"></span>${esc(vendorStatus(v).text)}</span>
    </div>
  </div>
  ${v.is_sample?'<p class="muted" style="text-align:center">Map shows the sample city area only — not a real restaurant location.</p>':!hasRealAddress?'<p class="muted" style="text-align:center">Map is centred on the listed area — exact address not listed yet.</p>':''}
  <div class="vendor-map-actions"><a class="btn" href="${esc(mapOpenUrl)}" target="_blank" rel="noopener">📍 Open in OpenStreetMap</a><button class="btn ghost-btn" type="button" onclick="gpsRouteMap(this)">◎ Route from my location</button></div>
  <p class="muted gps-route-note" aria-live="polite">Location is used only when you select Route. The map itself is served by Zaiqa — no outside map connection needed.</p>
</div>
  <div class="sheet-card">
    <div class="sheet-head">
      ${vendorVisual(v,'sheet-thumb')}
      <div><h2 class="vendor-title">${esc(v.name)}</h2>
      <p class="muted" style="margin:4px 0 0">${ratingsLine(v)} · ${esc(v.category)} · ${esc(v.city)}</p></div>
      <button class="heart-btn${savedIds.has(v.id)?' saved':''}" type="button" data-save-id="${v.id}" onclick="toggleSave(${v.id}, event)" title="${savedIds.has(v.id)?'Saved — select to remove':'Save this place'}" aria-pressed="${savedIds.has(v.id)}" aria-label="${savedIds.has(v.id)?'Remove':'Save'} ${esc(v.name)}" style="margin-left:auto">${savedIds.has(v.id)?'♥':'♡'}</button>
    </div>
    <p style="margin:14px 0 4px">${esc(v.description||'')}</p>
    <p class="muted">${[v.address,v.area,v.city].filter(Boolean).map(esc).join(' · ')}</p>
    <p>${v.is_sample?'<span class="badge">Sample — not a real restaurant</span>':''}${halalBadge(v)} ${v.certificates&&v.certificates.length?v.certificates.map(c=>`<span class="badge halal">✓ ${esc(c.cert_type)} — certificate approved by Zaiqa</span>`).join(' '):''}</p>
    ${trustPassportHtml(v)}
    <p class="muted">${v.is_sample?'Ordering is off for sample listings.':v.delivery_enabled?('Accepts: '+esc(v.payment_methods||'Cash on Delivery')):'Payment: pay at the restaurant (dine-in / takeaway).'}</p>
    <div class="rider-actions">
      ${v.delivery_phone?`<a class="call" href="tel:${esc(v.delivery_phone.replace(/[\s-]/g,''))}">☎ ${esc(v.delivery_phone)}</a>`:`<span class="msg no-phone" aria-disabled="true" title="This restaurant has not listed a phone number">No phone listed</span>`}
    </div>
    <p id="vendorDistance" class="muted" aria-live="polite">${gpsFix&&v.latitude!=null?('◎ '+fmtKm(haversineKm(gpsFix.lat,gpsFix.lng,Number(v.latitude),Number(v.longitude)))+' from your GPS location.'):''}</p>
    <p>${menuButton('More',`<button class="manage-item" type="button" onclick="shareVendor(${v.id})">Share this restaurant</button><a class="manage-item" href="#/contact">Contact Zaiqa</a><button class="manage-item" type="button" onclick="reportListing(${v.id},'wrong_info',null)">Report listing</button>`)}</p>
  </div>
  <div class="panel"><h3>Opening hours</h3>
  ${v.hours && v.hours.length?`<div class="hours-wrap"><table class="hours-table">${v.hours.map(h=>`<tr${h.day===pktDay?' class="today"':''}><td>${DAY_NAMES[h.day]}${h.day===pktDay?' <span class="badge">Today</span>':''}</td><td>${h.closed?'Closed':esc(h.open)+' – '+esc(h.close)}</td></tr>`).join('')}</table></div>`:'<p class="muted">Opening hours not set yet — call the restaurant to check before going.</p>'}
  <p>${statusLine(v)}</p></div>
  ${!v.is_sample&&v.ratings.count?`<div class="cards">
    <div class="card"><div class="num">${v.ratings.overall??'—'}</div><div class="lbl">Overall · ${reviewCountText(v.ratings.count)}</div></div>
    <div class="card"><div class="num">${v.ratings.food??'—'}</div><div class="lbl">Food</div></div>
    <div class="card"><div class="num">${v.ratings.hygiene??'—'}</div><div class="lbl">Hygiene</div></div>
    <div class="card"><div class="num">${v.ratings.value??'—'}</div><div class="lbl">Value</div></div>
    ${v.delivery_enabled?`<div class="card"><div class="num">${v.ratings.delivery??'—'}</div><div class="lbl">Delivery</div></div>`:''}
  </div>`:''}
  <div class="panel"><div class="menu-head"><h3>Menu</h3>${v.is_sample?'<button class="btn whatsapp-btn" type="button" disabled title="Sample listing — ordering is off">💬 WhatsApp order off — sample</button>':v.delivery_enabled&&v.open_now&&v.delivery_phone?'<button class="btn whatsapp-btn" type="button" onclick="directWhatsAppOrder()">💬 Direct WhatsApp order</button>':'<button class="btn whatsapp-btn" type="button" disabled>'+(!v.open_now?(vendorStatus(v).kind==='unknown'?'💬 WhatsApp order — hours not set':'💬 WhatsApp order — closed now'):!v.delivery_enabled?'💬 WhatsApp order — no delivery':'💬 WhatsApp number not listed')+'</button>'}</div>
  <p class="muted">${v.menu_not_saved?'This menu was not saved on this device yet — connect once to save it for offline.':v.is_sample?'Sample menu — ordering is off.':v.delivery_enabled?('Tap Direct WhatsApp order on a dish, fill your details, then send. Pay the restaurant directly ('+esc(v.payment_methods||'Cash on Delivery')+').'):'Dine-in / takeaway — pay at the restaurant.'}</p>
  ${v.menu.length?v.menu.map(m=>`<div class="menu-item" data-focus="dish-${m.id}"><span class="menu-main">${m.image_url?imgTag(m.image_url,'menu-thumb',m.name):`<span class="menu-thumb menu-thumb-fallback" aria-hidden="true">${esc((m.category||v.category||'Z').trim()[0]||'Z')}</span>`}<span><b>${esc(m.name)}</b><br><span class="muted">${esc(m.description||'')}</span>${dishMeta(m)}</span></span><span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="price">PKR ${m.price_pkr}</span> ${v.is_sample?'<span class="muted">Preview only</span>':m.available?`<span class="qty"><button class="qty-btn" type="button" aria-label="Remove one ${esc(m.name)}" ${(cart[m.id]||0)?'':'disabled'} onclick="cartAdd(${m.id},-1)">−</button><b id="qty-${m.id}">${cart[m.id]||0}</b><button class="qty-btn" type="button" aria-label="Add one ${esc(m.name)}" onclick="cartAdd(${m.id},1)">+</button></span>${v.delivery_enabled&&v.open_now&&v.delivery_phone?`<button class="small whatsapp-btn" type="button" onclick="directWhatsAppOrder(${m.id})">💬 WhatsApp order</button>`:''}`:'<span class="muted">unavailable</span>'}</span></div>`).join(''):'<p class="muted">Menu coming soon.</p>'}</div>
  <div class="cart-bar" id="cartBar" hidden></div>
  ${v.gallery.length?`<div class="panel"><h3>Photos</h3><div class="gallery-row">${v.gallery.map((g,i)=>`<figure class="gallery-fig">${imgTag(g.url,'',g.caption||(v.name+' photo '+(i+1)))}${g.caption?`<figcaption>${esc(g.caption)}</figcaption>`:''}</figure>`).join('')}</div></div>`:''}
  <div class="panel"><h3>Reviews${!v.is_sample&&v.ratings.count?(' ('+v.ratings.count+')'):''}</h3>${v.reviews.length&&v.ratings.count>v.reviews.length?`<p class="muted">Showing the latest ${v.reviews.length} of ${reviewCountText(v.ratings.count)}.</p>`:''}${v.reviews.length?v.reviews.map(r=>`<div data-focus="review-${r.id}" style="border-bottom:1px solid var(--line);padding:10px 0"><b>${esc(r.customer_name)}</b>${r.verified_order?' <span class="badge">Verified order</span>':''} · ${stars(r.overall)} <p>${esc(r.comment)}</p>${r.photo_url?`<p>${imgTag(r.photo_url,'review-photo','Customer review photo')}</p>`:''}${r.manager_reply?`<p class="muted">↩ Restaurant reply: ${esc(r.manager_reply)}</p>`:''}${r.admin_reply?`<p class="muted">↩ Zaiqa reply: ${esc(r.admin_reply)}</p>`:''}<button class="small ghost" onclick="flagReview(${r.id})">Report review</button></div>`).join(''):(v.is_sample?'<p class="muted">No reviews — reviews are off for sample listings.</p>':'<p class="muted">No reviews yet. Reviews come from customers after a delivered order from this restaurant.</p>')}
  <h4>Write a review</h4>
  ${v.is_sample?'<p class="muted">Reviews are off for sample listings — this is not a real restaurant.</p>':!me?`<p class="muted">Sign in as a customer to write a review — you can review after an order from this restaurant is marked delivered. <a href="#/login">Log in</a> or <a href="#/register">register</a>.</p>`:me.role!=='customer'?`<p class="muted">You are signed in as ${esc(me.role==='owner'?'admin':me.role)} — reviews are for customer accounts only, after a delivered order. Sign out and use a customer account to write one.</p>`:`<form onsubmit="postReview(event,${v.id},${v.delivery_enabled?1:0})">
    <div class="row"><div><label>Overall (1-5)</label><input name="overall" type="number" min="1" max="5" required></div>
    <div><label>Food (1-5)</label><input name="food" type="number" min="1" max="5" required></div>
    <div><label>Hygiene (1-5)</label><input name="hygiene" type="number" min="1" max="5" required></div>
    <div><label>Value (1-5)</label><input name="value" type="number" min="1" max="5" required></div>
    ${v.delivery_enabled?'<div><label>Delivery (1-5)</label><input name="delivery" type="number" min="1" max="5"></div>':''}</div>
    <label>Delivered order reference number (from My orders, e.g. ZQ-12 — enter 12)</label><input name="order_id" type="number" min="1" required>
    <label>Comment (10+ characters)</label><textarea name="comment" rows="3" required></textarea>
    <label>Food photo (optional, PNG/JPEG/WebP — shows after Zaiqa checks it)</label><input name="photo_file" type="file" accept=".png,.jpg,.jpeg,.webp">
    <p class="muted">Only customers with a delivered order from this restaurant can review — this keeps feedback real.</p>
    <button class="btn" style="margin-top:10px">Submit review</button><span id="revMsg" class="muted"></span></form>`}</div>`);
  renderCartBar(); initVendorMap();
  if(pendingRestoreY==null&&!/[?&](order|review|dish|payment)=/.test(location.hash)) window.scrollTo({top:0,behavior:'instant'});
}

/* v1.4.71 self-hosted tiles: slippy-map maths in the browser,
   tile images from Zaiqa's own /api/map-tile (same origin), so
   PC and phone show the identical real map with no external
   DNS dependency. Attribution kept; fallback only if Zaiqa's
   own tile route fails. */
function mapProject(lat,lng,zoom){
  const ws=256*Math.pow(2,zoom);
  const sin=Math.sin(Math.max(-85,Math.min(85,lat))*Math.PI/180);
  return {x:(lng+180)/360*ws, y:(0.5-Math.log((1+sin)/(1-sin))/(4*Math.PI))*ws};
}
function fitMapView(a,b,wrap){
  const w=(wrap&&wrap.clientWidth)||800, h=(wrap&&wrap.clientHeight)||300;
  let zoom=16;
  while(zoom>5){ const pa=mapProject(a.lat,a.lng,zoom), pb=mapProject(b.lat,b.lng,zoom);
    if(Math.abs(pa.x-pb.x)<w-90&&Math.abs(pa.y-pb.y)<h-90) break; zoom--; }
  return {lat:(a.lat+b.lat)/2,lng:(a.lng+b.lng)/2,zoom};
}
window.renderVendorTiles=(wrap,view,pins,bust)=>{
  if(!wrap||!view) return;
  window.__vendorMapView=view; window.__vendorMapPins=pins||[{lat:view.lat,lng:view.lng,label:'📍'}];
  const tiles=wrap.querySelector('.map-tiles'), pinBox=wrap.querySelector('.map-pins');
  const loading=wrap.querySelector('.map-loading'), fb=wrap.querySelector('.map-fallback');
  if(!tiles) return;
  const gen=(wrap.__mapGen=(wrap.__mapGen||0)+1);
  wrap.classList.remove('map-loaded','map-failed');
  if(fb) fb.hidden=true; if(loading) loading.hidden=false;
  const W=wrap.clientWidth||800, H=wrap.clientHeight||300, z=view.zoom;
  const c=mapProject(view.lat,view.lng,z), max=Math.pow(2,z);
  const x0=Math.floor((c.x-W/2)/256), x1=Math.floor((c.x+W/2)/256);
  const y0=Math.floor((c.y-H/2)/256), y1=Math.floor((c.y+H/2)/256);
  let total=0, done=0, failed=0;
  tiles.innerHTML='';
  for(let ty=y0;ty<=y1;ty++) for(let tx=x0;tx<=x1;tx++){
    if(ty<0||ty>=max) continue;
    const wx=((tx%max)+max)%max; total++;
    const img=document.createElement('img');
    img.alt=''; img.draggable=false; img.width=256; img.height=256;
    img.style.left=(tx*256-(c.x-W/2))+'px'; img.style.top=(ty*256-(c.y-H/2))+'px';
    img.onload=()=>{ if(wrap.__mapGen!==gen) return; done++;
      if(done-failed>=1){ wrap.classList.add('map-loaded'); if(loading) loading.hidden=true; } };
    img.onerror=()=>{ if(wrap.__mapGen!==gen) return; done++; failed++;
      if(failed>=total){ wrap.classList.remove('map-loaded'); wrap.classList.add('map-failed');
        if(loading) loading.hidden=true; if(fb) fb.hidden=false; } };
    img.src='/api/map-tile?z='+z+'&x='+wx+'&y='+ty+(bust?('&r='+bust):'');
    tiles.appendChild(img);
  }
  if(pinBox){ pinBox.innerHTML=window.__vendorMapPins.map(pn=>{
    const pp=mapProject(pn.lat,pn.lng,z);
    return '<span class="map-pin" style="left:'+(pp.x-(c.x-W/2))+'px;top:'+(pp.y-(c.y-H/2))+'px">'+pn.label+'</span>';
  }).join(''); }
};
window.initVendorMap=()=>{
  const wrap=document.querySelector('.vendor-map-panel .map-wrap');
  if(wrap&&window.__vendorMapView)
    requestAnimationFrame(()=>renderVendorTiles(wrap,window.__vendorMapView));
};
window.zoomVendorMap=(d)=>{
  const wrap=document.querySelector('.vendor-map-panel .map-wrap'), v=window.__vendorMapView;
  if(!wrap||!v) return;
  renderVendorTiles(wrap,{lat:v.lat,lng:v.lng,zoom:Math.max(5,Math.min(17,v.zoom+d))},window.__vendorMapPins);
};
window.retryVendorMap=(btn)=>{
  const wrap=btn.closest('.map-wrap');
  if(wrap&&window.__vendorMapView) renderVendorTiles(wrap,window.__vendorMapView,window.__vendorMapPins,Date.now());
};
window.loadVendorMap=()=>window.initVendorMap();
window.cartSwitchClear=(vid)=>{ for(const k of Object.keys(cart)) delete cart[k];
  cartVendorId=vid; cartVendorName=(window.__vendor&&window.__vendor.name)||''; saveCart();
  showToast('Old cart cleared — add dishes from this restaurant.'); render(); };
window.replyReview=async(e,id)=>{ e.preventDefault(); const f=e.target;
  try{ await api('POST','/api/reviews/'+id+'/reply',{reply:f.reply.value});
    showToast('Reply sent — the customer was notified ✓'); render(); }
  catch(err){ alert(err.message); } };
window.flagReview=async(id)=>{ try{ const j=await api('POST','/api/reviews/'+id+'/flag',{reason:'Flagged by visitor'}); alert(j.note||'Thanks — reported.'); render(); }catch(e){ alert(e.message); } };
window.postReview=async(e,id,delEnabled)=>{ e.preventDefault(); const f=e.target;
  const body={vendor_id:id, order_id:+f.order_id.value, food:+f.food.value, hygiene:+f.hygiene.value, value_rating:+f.value.value, overall:+f.overall.value, comment:f.comment.value};
  if(delEnabled && f.delivery.value) body.delivery=+f.delivery.value;
  try{ const file=f.photo_file&&f.photo_file.files[0];
    if(file){ const up=await uploadFile('review',file); body.photo_key=up.key; }
    const j=await api('POST','/api/reviews',body); document.getElementById('revMsg').textContent=' ✓ '+(j.note||'Review saved.'); renderVendor(id); }
  catch(err){ document.getElementById('revMsg').textContent=' ✗ '+err.message; } };
async function fileToBase64(file){
  if(!file) return null;
  if(file.size>5_000_000) throw new Error('File is over 5 MB — choose a smaller photo.');
  if(file.type&&!['image/png','image/jpeg','image/webp','application/pdf'].includes(file.type))
    throw new Error('Only PNG, JPEG, WebP or PDF files are accepted.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  let bin='';
  for(let i=0;i<bytes.length;i+=0x8000) bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));
  return btoa(bin);
}
async function uploadFile(kind,file){
  const up=await api('POST','/api/uploads',{kind,content_base64:await fileToBase64(file)});
  return up;
}
async function renderOffers(my){ my = my ?? ++renderSeq;
  // Plans & pricing is PUBLIC: anyone can see live prices before
  // registering. Buying still needs a restaurant (manager) account.
  const plansJ=await fetchPlans();
  const plans = plansJ&&plansJ.plans && Object.keys(plansJ.plans).length ? plansJ.plans : null;
  if(!plans){ paint(my, `<h1>Plans &amp; pricing</h1><p class="muted">No plans are published right now. Please contact the Zaiqa team.</p><p><a class="btn" href="#/register?role=manager">Register — I own a restaurant</a></p>`); return; }
  const methods = plansJ&&Array.isArray(plansJ.methods) ? plansJ.methods : [];
  const dealTaglines={Basic:'LIST YOUR PLACE, START SMALL',Premium:'STAND OUT IN THE DIRECTORY',Featured:'TOP SPOT IN THE DIRECTORY'};
  const cta=!me?{href:'#/register?role=manager',label:'Register restaurant'}
    :me.role==='manager'?{href:'#/manager?tab=payments',label:'Plan & payments'}
    :me.role==='customer'?{href:'#/register?role=manager',label:'Register restaurant'}
    :{href:roleHomeHash(me),label:roleHomeLabel(me)};
  paint(my, `<h1>Plans &amp; pricing</h1>${offlinePanel()}
  <p class="zero-commission-banner"><b>Restaurant ka apna order — bina commission cut, poora bharosa.</b> Flat plan only, Rs 0 per order, your regulars stay yours.</p><p class="muted">Live prices for restaurants${offOnline?'':' — offline, showing the saved copy from this device'}. Your listing stays public while your plan is active, after Zaiqa approval. No hidden charges — pay only the plan price.</p>
  <div class="panel owner-landing"><h3>For restaurant owners — start in order</h3><ol class="owner-checklist"><li>Register with authentic food certificate</li><li>Admin approval (at most 2 working days)</li><li>Add restaurant + menu + hours</li><li>Choose plan below &amp; pay</li><li>Admin approves → public listing + WhatsApp orders</li></ol></div>
  <div class="deals-row">${Object.entries(plans).map(([n,pl])=>{const perDay=pl.price/Math.max(1,pl.days);const best=Math.min(...Object.values(plans).map(x=>x.price/Math.max(1,x.days)));const planFeatures={Basic:'Listing + direct WhatsApp orders · Trust Passport · Rs 0 commission',Premium:'Everything in Basic · longer 90-day plan · listed above Basic in directory',Featured:'Everything in Premium · top spot in directory'}; return dealCard(n,pl.price,pl.days,dealTaglines[n]||n,(pl.description?pl.description+' · ':'')+(planFeatures[n]||''),cta,n==='Premium'?'Most popular':(Math.abs(perDay-best)<0.01?'Lowest per-day price':('≈ '+fmtPerDay(perDay-best)+' per day above the lowest')));}).join('')}</div>
  <div class="panel"><h3>How it works</h3>
  <ul class="timeline">
    <li><b>1 · Register + food certificate</b><span>“I own a restaurant”: name, email, password, plus your authentic food certificate (type, number, issuing authority, expiry and file) + emailed code. Then add your restaurant.</span></li>
    <li><b>2 · Admin verifies certificate</b><span>Plan purchase stays locked until admin checks and approves your food certificate.</span></li>
    <li><b>3 · Choose a plan &amp; pay</b><span>${esc(methods.join(' · '))} — submit the payment reference/proof from your dashboard.</span></li>
    <li><b>4 · We approve</b><span>Admin verifies payment and approves your restaurant; your plan starts and your listing goes public.</span></li>
  </ul><p>${me&&me.role==='manager'?'<a class="btn" href="#/manager?tab=payments">Plan &amp; payments</a> <a class="btn" href="#/manager" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Manager dashboard</a>':'<a class="btn" href="#/register?role=manager">Register — I own a restaurant</a> <a class="btn" href="#/login" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Login</a>'}</p></div>`);
}
function renderAccount(){
  if(!me){ app.innerHTML='<h1>Login</h1><div class="panel"><p>Log in to see your own account, orders, saved places and settings.</p><p><a class="btn" href="#/login">Login</a> <a class="btn" href="#/register" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Register</a></p></div>'; return; }
  const deleteBox = (me.role==='customer'||me.role==='staff'||me.role==='manager')
    ? `<div class="panel danger-zone" style="margin-top:16px;border:2px solid #ef9a9a"><h3>Danger zone — Delete my account</h3>
  <p class="muted">This permanently deletes your account, saved places, reviews, notifications and uploaded files, removes contact/newsletter records for your email, and signs you out everywhere.${me.role==='manager'?' <b>Manager:</b> your listings will be unassigned and taken offline (not deleted, not left public) for the Zaiqa team to reassign or close, staff access to them will be removed, and your subscription payments and certificates will be deleted. Email mhkh3200@gmail.com afterwards to ask for a listing record itself to be removed.':''} Guest order records are not linked to your account; signed-in orders are linked for My orders but the record itself is not auto-deleted — see <a href="/delete-account.html">what deletion does and does not remove</a>. This cannot be undone.</p>
  <form onsubmit="doDeleteAccount(event)"><label>Your password</label><input name="password" type="password" required autocomplete="current-password">
  <label>Type DELETE to confirm</label><input name="confirm" required autocomplete="off" placeholder="DELETE">
  <button class="btn" style="margin-top:10px;background:#c62828">Delete my account permanently</button><span id="delMsg" class="muted"></span></form></div>`
    : `<div class="panel danger-zone" style="margin-top:16px"><h3>Danger zone — Delete my account</h3>
  <p class="muted">The owner account is controlled by server configuration and cannot be deleted in the app. See <a href="/delete-account.html">account deletion</a>.</p></div>`;
  const roleLabel=roleLabelOf(me);
  const dashLink=me.role==='owner'?'<a class="btn" href="#/admin">Admin dashboard</a>'
    :me.role==='manager'?'<a class="btn" href="#/manager">Manager dashboard</a>'
    :me.role==='staff'?'<a class="btn" href="#/manager">Staff dashboard</a>':'';
  // Quick sequence per role: only this role's tools, in working order,
  // Settings near the end and Log out last in the page sequence below.
  const ghost='style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)"';
  const mi=(href,label)=>`<a class="manage-item" href="${href}">${label}</a>`;
  const quick=me.role==='customer'
    ?`<a class="btn" href="#/">Browse restaurants</a> ${menuButton('More',mi('#/saved','Saved places')+mi('#/cart','Cart')+mi('#/track','Track order'))}`
    :me.role==='manager'
    ?`${dashLink} ${menuButton('More',mi('#/manager?tab=orders','Orders')+mi('#/manager?tab=menu','Menu')+mi('#/manager?tab=payments','Plan &amp; payments')+mi('#/manager?tab=ai','AI insights'))}`
    :me.role==='staff'
    ?`${dashLink} ${menuButton('More',mi('#/manager?tab=orders','Orders')+mi('#/manager?tab=menu','Menu availability'))}`
    :`${dashLink} ${menuButton('More',mi('#/admin?tab=approvals','Approvals')+mi('#/admin?tab=vendors','Restaurants')+mi('#/admin?tab=payments','Payments')+mi('#/admin?tab=ai','AI risk'))}`;
  const pageTitle=me.role==='customer'?'My account':roleLabel+' profile';
  const sel=(v,cur)=>v===cur?' selected':'';
  app.innerHTML=`<h1>${pageTitle}</h1>${offlinePanel()}
  <div class="panel role-identity"><h3>${esc(me.name)} ${roleBadgeHtml()}</h3>
  <p class="muted">${esc(roleLabel)} account · ${esc(me.email||'')}${me.phone?' · '+esc(me.phone):''}</p>
  <p class="role-quick">${quick}</p></div>
  ${me.role==='manager'?'<div class="panel" style="margin-top:16px"><h3>Your restaurant — next steps</h3><p class="muted">1 Register + food certificate · 2 Approval pending (at most 2 working days) · 3 Add restaurant · 4 Choose plan & pay · 5 Admin approval → public<br>۱ رجسٹریشن + فوڈ سرٹیفکیٹ · ۲ ریسٹورنٹ شامل کریں · ۳ ایڈمن سرٹیفکیٹ تصدیق کرے · ۴ پلان اور ادائیگی · ۵ ایڈمن منظوری → پبلک</p><div id="mgrOnboarding"><span class="spinner" aria-hidden="true"></span> Loading your steps…</div></div>':''}
  ${me.role==='customer'?'<div class="panel" style="margin-top:16px"><h3>My orders</h3><div id="myOrders"><span class="spinner" aria-hidden="true"></span> Loading orders…</div></div>':''}
  <div class="panel" style="margin-top:16px"><h3>Notifications</h3><div id="myNotifs"><span class="spinner" aria-hidden="true"></span> Loading…</div><p id="markReadRow" hidden><button class="small" type="button" onclick="markNotifsRead()">Mark all read</button></p></div>
  <div class="panel" id="accountSettings" style="margin-top:16px"><h3>Settings</h3>
  <form onsubmit="doProfile(event)">
  <label>Your name</label><input name="name" value="${esc(me.name)}" required autocomplete="name">
  <label>Contact number</label><input name="phone" value="${esc(me.phone||'')}" placeholder="0300-1234567 or +923001234567" autocomplete="tel" inputmode="tel">
  <p class="muted">Used for order/contact updates. Leave blank to remove it.</p>
  <label>Theme</label><select name="theme_preference" onchange="setTheme(this.value)">
    <option value="system"${sel('system',prefs.theme)}>System (match device)</option>
    <option value="light"${sel('light',prefs.theme)}>Light</option>
    <option value="dark"${sel('dark',prefs.theme)}>Dark</option></select>
  <label>Language / زبان</label><select name="language_preference">
    <option value="en"${sel('en',prefs.language)}>English</option>
    <option value="ur"${sel('ur',prefs.language)}>اردو (Urdu — main menus)</option></select>
  <p class="muted">Urdu translates the main menus and switches layout right-to-left; restaurant names/menus stay as the restaurant listed them.</p>
  <label class="check-row"><input type="checkbox" name="location_enabled" ${prefs.location?'checked':''}> Location on — use my chosen city</label>
  <p class="muted">When on, Zaiqa filters by the city you pick at the top. When off, it shows All Pakistan. GPS is separate: it is used only when you tap “Use my location”, and your exact position stays on this device for this tab session.</p>
  <p class="gps-profile-row"><button class="small ghost" type="button" onclick="gpsProfile(this)">◎ Use my location</button>
  ${gpsFix?'<button class="small ghost" type="button" onclick="clearGps()">Clear GPS from this tab</button>':''}
  <span class="muted" id="gpsProfileStatus" aria-live="polite">${gpsFix?('GPS on this tab'+(gpsFix.city?(' · nearest city '+esc(gpsFix.city)+' ('+fmtKm(gpsFix.cityKm)+' away)'):'')+'. Not saved on the server.'):'GPS off. Tap to find your nearest Zaiqa city.'}</span></p>
  <label class="check-row"><input type="checkbox" name="notifications_enabled" ${prefs.notifications?'checked':''}> Notifications on</label>
  <p class="muted">Order and account updates inside Zaiqa. Turning this off stops new in-app notifications.</p>
  <label class="check-row"><input type="checkbox" name="ai_enabled" ${prefs.ai?'checked':''}> Zaiqa AI personal picks on</label>
  <p class="muted">For You picks, smart search ranking and reorder use only your own orders, saved places, reviews and searches. Exact GPS is never sent to or stored by Zaiqa. Turn this off for generic popular picks — nothing AI is recorded while off.</p>
  <p><button class="small ghost" type="button" onclick="deleteAiData()">Delete my AI data</button>
  <span class="muted" id="aiDataMsg" aria-live="polite"></span></p>
  <button class="btn" style="margin-top:10px">Save settings</button><span id="profMsg" class="muted" aria-live="polite"></span></form></div>
  <div class="panel" style="margin-top:16px"><h3>Change password</h3><p class="muted">Changing your password signs you out on other devices; this device stays signed in.</p>
  <form onsubmit="doChangePassword(event)"><label>Current password</label><input name="old_password" type="password" required autocomplete="current-password">
  <label>New password (8+ characters)</label><input name="new_password" type="password" required autocomplete="new-password" minlength="8">
  <button class="btn" style="margin-top:10px">Change password</button><span id="cpMsg" class="muted" aria-live="polite"></span></form></div>
  <div class="panel" style="margin-top:16px"><h3>Privacy &amp; terms</h3>
  <p><a href="#/about">About &amp; help</a> · <a href="#/privacy">Privacy Policy</a> · <a href="#/terms">Terms of Use</a> · <a href="#/contact">Contact Zaiqa</a></p></div>
  <div class="panel" style="margin-top:16px"><h3>Log out</h3><p class="muted">Signed in as ${esc(me.name)} (${esc(me.email||'')}).</p>
  <p><button class="btn" type="button" onclick="logout()">Log out</button></p></div>
  ${deleteBox}`;
  loadNotifs(); if(me.role==='customer') loadMyOrders(); if(me.role==='manager') loadOnboarding();
}
async function loadOnboarding(){ const box=document.getElementById('mgrOnboarding'); if(!box) return;
  try{ const j=await api('GET','/api/manager/onboarding');
    const icon={done:'✓',current:'→',waiting:'…',todo:'○'};
    box.innerHTML='<ol style="margin:8px 0;padding-left:20px">'+j.steps.map(st=>'<li><b>'+icon[st.status]+' '+esc(st.label_en)+' / '+esc(st.label_ur)+'</b> — '+esc(st.status)+'<br><span class="muted">'+esc(st.hint_en)+'<br>'+esc(st.hint_ur)+'</span></li>').join('')+'</ol>'
      +(j.is_public?'<p class="ok">Your restaurant is public ✓</p>':'<p><a class="btn" href="#/manager">Open Manager dashboard</a></p>');
  }catch(err){ box.innerHTML='<p class="err">'+esc(err.message)+'</p>'; } }
async function loadNotifs(){ const box=document.getElementById('myNotifs'); if(!box) return;
  if(!offOnline&&notifCache.length){ // keep optimistic read state; snapshot is stale
    const mr=document.getElementById('markReadRow'); if(mr) mr.hidden=!notifUnread;
    box.innerHTML=notifCache.map(notifItemHtml).join(''); return; }
  try{ const j=await api('GET','/api/notifications');
    const mr=document.getElementById('markReadRow'); if(mr) mr.hidden=!(j.unread>0);
    notifCache=j.notifications||[]; notifUnread=j.unread||0; paintNotifBadge();
    box.innerHTML=j.notifications.length?j.notifications.map(notifItemHtml).join(''):'<p class="muted">No notifications yet. Order updates, review replies and saved-restaurant offers will appear here.</p>';
  }catch(err){ box.innerHTML='<p class="err">'+esc(err.message)+'</p>'; } }
window.markNotifsRead=async()=>{ notifCache.forEach(n=>{ n.is_read=true; }); notifUnread=0;
  paintNotifBadge(); paintNotifPanel();
  try{ await api('POST','/api/notifications/read',{}); loadNotifs(); if(offOnline) updateBellDot(); }
  catch(e){ alert(e.message); if(offOnline) updateBellDot(); } };
window.gpsProfile=async(btn)=>{
  const status=document.getElementById('gpsProfileStatus');
  btn.disabled=true;
  try{ const {near}=await useMyLocation(status);
    if(near){ state.city=near.name; state.sort='distance';
      try{localStorage.setItem('zaiqa-city',state.city);}catch(e){}
      const ct=document.getElementById('deliverCityText'); if(ct) ct.textContent=state.city;
      if(status) status.textContent='Nearest Zaiqa city: '+near.name+' ('+fmtKm(near.km)+' away). Exact GPS stayed on this device.';
    } else if(status) status.textContent='GPS found, but no Zaiqa city has a map centre yet. Choose your city at the top.';
    render();
  }catch(e){ if(status) status.textContent=e.message; }
  finally{ btn.disabled=false; }
};
window.deleteAiData=async()=>{
  const vals=await openFormModal('Delete your Zaiqa AI search/view history and turn AI off? Your orders stay in My orders, but they will not be used for personal picks while AI is off.',[],'Delete AI data');
  if(!vals) return;
  try{ const j=await api('DELETE','/api/ai/data'); prefs.ai=false; if(me)me.ai_enabled=false;
    const msg=document.getElementById('aiDataMsg'); if(msg)msg.textContent=' ✓ '+j.note;
    const box=document.querySelector('input[name="ai_enabled"]'); if(box)box.checked=false;
  }catch(e){ const msg=document.getElementById('aiDataMsg'); if(msg)msg.textContent=' ✗ '+e.message; }
};
window.doProfile=async(e)=>{ e.preventDefault(); const f=e.target;
  const body={name:f.name.value,phone:f.phone.value,theme_preference:f.theme_preference.value,
    language_preference:f.language_preference.value,
    location_enabled:!!f.location_enabled.checked,notifications_enabled:!!f.notifications_enabled.checked,
    ai_enabled:!!f.ai_enabled.checked};
  try{ const j=await api('PATCH','/api/auth/profile',body); me=j.user; syncPrefsFromUser(true);
    document.getElementById('profMsg').textContent=' ✓ Settings saved.';
    if(!prefs.location) render(); }
  catch(err){ document.getElementById('profMsg').textContent=' ✗ '+err.message; } };
async function loadMyOrders(){ const box=document.getElementById('myOrders'); if(!box) return;
  try{ const j=await api('GET','/api/account/orders');
    box.innerHTML=j.orders.length?j.orders.map(o=>`<div class="order-row" data-focus="order-${o.id}"><b>${esc(o.reference)}</b> — ${esc(o.vendor_name)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — <b>${esc(statusLabel(o))}</b>${o.can_review?' — <a href="#/vendor/'+o.vendor_id+'">Review this delivered order</a> (order number '+o.id+')':''} <span class="muted">${esc(String(o.created_at||'').slice(0,10))}</span><br><span class="muted">${o.items.map(i=>esc(i.name)+' x'+i.qty).join(', ')}</span><span class="action-row"><button class="small primary" type="button" onclick="aiReorder(${o.vendor_id},'${encArg(JSON.stringify(o.items))}')">Reorder</button><a class="small ghost" href="#/vendor/${o.vendor_id}">View restaurant</a></span></div>`).join('')
      :'<p class="muted">No orders yet. Orders you place while signed in will appear here.</p>';
    highlightFocusTarget();
  }catch(err){ box.innerHTML='<p class="err">'+esc(err.message)+'</p>'; } }
window.doChangePassword=async(e)=>{ e.preventDefault(); const f=e.target;
  try{ const j=await api('POST','/api/auth/change-password',{current_password:f.old_password.value,new_password:f.new_password.value}); document.getElementById('cpMsg').textContent=' ✓ '+(j.note||j.message||'Password changed.'); f.reset(); }
  catch(err){ document.getElementById('cpMsg').textContent=' ✗ '+err.message; } };

function captureCartForm(){ const prev={}; ['ordName','ordPhone','ordAddress','ordNotes','ordPay'].forEach(id=>{ const el=document.getElementById(id); if(el) prev[id]=el.value; }); window.__cartForm=prev; }
window.cartPageQty=(id,delta)=>{ captureCartForm(); cartAdd(id,delta); renderCartPage(); };
window.cartPageRemove=(id)=>{ captureCartForm(); cartRemove(id); renderCartPage(); };
window.cartPageClear=()=>{ window.__cartForm={}; cartClear(); renderCartPage(); };
async function renderCartPage(my){ my = my ?? ++renderSeq;
  if(me&&me.role!=='customer'){ paint(my, wrongRolePanel('Your cart')); return; }
  let n=Object.values(cart).reduce((a,b)=>a+b,0);
  if(!n || !cartVendorId){
    paint(my, `<h1>Your cart</h1><div class="panel cart-empty-panel"><h3>Your cart is empty</h3>
    <p class="muted">Add dishes from a restaurant menu and they will appear here for checkout.</p>
    <p><a class="btn" href="#/">Browse restaurants</a> <a class="small ghost" href="#/track">Track order</a></p></div>`);
    return;
  }
  let j;
  try{ j=await fetch('/api/vendors/'+encodeURIComponent(cartVendorId)).then(r=>r.json()); }
  catch(e){ j={error:'Could not load your cart restaurant. Check your connection and try again.'}; }
  if(!j || j.error || !j.vendor){
    paint(my, `<h1>Your cart</h1><div class="panel"><h3>Cart restaurant unavailable</h3>
    <p class="muted">${esc((j&&j.error)||'This restaurant is no longer available, so this cart cannot be checked out.')}</p>
    <p><a class="btn" href="#/">Browse restaurants</a> <button class="small ghost" type="button" onclick="cartPageClear()">Clear cart</button></p></div>`);
    return;
  }
  const v=normalizeVendor(j.vendor);
  window.__vendor=v; window.__menu=v.menu;
  // Prune stale dish IDs (removed from this menu since the cart was
  // saved) so the nav count, totals and checkout only carry real dishes.
  const menuIds=new Set(v.menu.map(m=>String(m.id))); let pruned=false;
  for(const k of Object.keys(cart)) if(!menuIds.has(String(k))){ delete cart[k]; pruned=true; }
  if(pruned){ saveCart(); n=Object.values(cart).reduce((a,b)=>a+b,0); }
  const lines=v.menu.filter(m=>cart[m.id]);
  if(!lines.length){
    paint(my, `<h1>Your cart</h1><div class="panel cart-empty-panel"><h3>Your cart is empty</h3>
    <p class="muted">The dishes saved in this cart are no longer on the menu.</p>
    <p><a class="btn" href="#/vendor/${v.id}">Back to ${esc(v.name)}</a> <button class="small ghost" type="button" onclick="cartPageClear()">Clear cart</button></p></div>`);
    return;
  }
  const total=cartTotal();
  const fee=v.delivery_enabled ? (Number(v.delivery_fee_pkr)||0) : 0;
  const methods=String(v.payment_methods||'Cash on Delivery').split(',').map(x=>x.trim()).filter(Boolean);
  let savedCo={}; try{savedCo=JSON.parse(localStorage.getItem('zaiqa-checkout')||'{}')}catch(e){} const prev={ordName:savedCo.name||'',ordPhone:savedCo.phone||'',ordAddress:savedCo.address||'',...(window.__cartForm||{})};
  let block='';
  if(v.is_sample) block='<p><b>Sample listing</b> — not a real restaurant, so ordering is off.</p>';
  else if(!v.open_now && offOnline) block=`<p><b>${esc(vendorStatus(v).text)}</b>. You can keep this cart and order when it is open.</p>`;
  else if(!v.delivery_enabled && offOnline) block='<p><b>No delivery</b> — dine-in / takeaway only. Please call the restaurant to confirm before going.</p>';
  else if(total < (v.min_order_pkr||0)) block=`<p><b>Minimum order PKR ${v.min_order_pkr}</b> — add PKR ${v.min_order_pkr-total} more to order.</p>`;
  const lineHtml=lines.map(m=>`<div class="cart-line"><span><b>${esc(m.name)}</b><br><span class="muted">PKR ${m.price_pkr} each · PKR ${m.price_pkr*cart[m.id]}</span></span><span class="qty"><button class="qty-btn" type="button" aria-label="Remove one ${esc(m.name)}" onclick="cartPageQty(${m.id},-1)">−</button><b>${cart[m.id]}</b><button class="qty-btn" type="button" aria-label="Add one ${esc(m.name)}" onclick="cartPageQty(${m.id},1)">+</button><button class="small ghost" type="button" onclick="cartPageRemove(${m.id})">Remove</button></span></div>`).join('');
  paint(my, `<h1>Your cart</h1>${offlinePanel()}
  <div class="panel"><h3><a class="vendor-card-link" href="#/vendor/${v.id}" aria-label="Open ${esc(v.name)}">${esc(v.name)}</a></h3>
  <div class="cart-lines">${lineHtml}</div><div id="aiCartBox" class="ai-cart" aria-live="polite"></div>
  <p><b>${n} item${n>1?'s':''} · Items PKR ${total}${fee?' + delivery PKR '+fee+' = PKR '+(total+fee):''}</b></p>
  ${block}
  ${block?'':`<h3>Checkout</h3>
  <p class="muted">You'll finish your order with the restaurant on WhatsApp and pay them directly.</p>
  <div style="display:grid;gap:6px;margin-top:8px">
    <label for="ordName">Your name</label><input id="ordName" placeholder="Your name" autocomplete="name" value="${esc(prev.ordName||'')}">
    <label for="ordPhone">Mobile number</label><input id="ordPhone" placeholder="Mobile, e.g. 0300-1234567" autocomplete="tel" value="${esc(prev.ordPhone||'')}">
    <label for="ordAddress">Delivery address</label><input id="ordAddress" placeholder="Complete delivery address" autocomplete="street-address" value="${esc(prev.ordAddress||'')}">
    <span class="gps-pin-row"><button class="small ghost" type="button" onclick="gpsDeliveryPin(this)">◎ Use my location for delivery pin</button><span class="muted gps-pin-note" aria-live="polite">Only on tap. The pin is added to the address above — edit or remove it before ordering; it is sent only if you keep it and place the order.</span></span>
    <label for="ordType">Order type</label><select id="ordType"><option value="delivery">Delivery</option><option value="pickup">Pickup / takeaway (no delivery fee)</option></select><label for="ordWhen">When (optional, e.g. today 8pm)</label><input id="ordWhen" placeholder="As soon as possible"><label for="ordPay">Payment method</label><select id="ordPay">${methods.map(m=>`<option${prev.ordPay===m?' selected':''}>${esc(m)}</option>`).join('')}</select>
    <label for="ordNotes">Instructions (optional)</label><input id="ordNotes" placeholder="Instructions (optional)" value="${esc(prev.ordNotes||'')}">
  </div>
  <div id="ordMsg" aria-live="polite"></div>
  <p><button class="btn" id="ordBtn" type="button" onclick="placeWhatsAppOrder()">${offOnline?'Order on WhatsApp':'📴 Save order draft — send when online'}</button></p>`}
  <p><a class="small ghost" href="#/">Browse more restaurants</a>
  <a class="small ghost" href="#/track">Track order</a>
  ${menuButton('More',`<button class="manage-item danger-item" type="button" onclick="cartPageClear()">Clear cart</button>`)}</p></div>`);
  loadAiCart(v);
}
function renderTrack(){
  if(me&&me.role!=='customer'){ app.innerHTML=wrongRolePanel('Track order'); return; }
  const snapT=offSnapshot(); const privT=offPrivateData();
  const lastOrders=privT&&privT.orders&&Array.isArray(privT.orders.orders)?privT.orders.orders.slice(0,5):[];
  const trackSnap=!offOnline?`<div class="panel"><h3>Last saved order status</h3>${snapT.track?`<p><b>${esc(snapT.track.reference||'')}</b> — ${esc(snapT.track.vendor_name||'')} — <b>${esc(statusLabel(snapT.track))}</b></p>`:''}${lastOrders.length?lastOrders.map(o=>`<p><b>${esc(o.reference)}</b> — ${esc(o.vendor_name)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — <b>${esc(statusLabel(o))}</b> <span class="muted">${esc(String(o.created_at||'').slice(0,10))}</span></p>`).join(''):'<p class="muted">No saved orders on this device yet.</p>'}<p class="muted">Last updated: ${esc(offStamp((privT&&privT.at)||snapT.track_at||snapT.at||0))}. ${esc(offStaleNote((privT&&privT.at)||snapT.at||0))} Live tracking needs internet.</p></div>`:'';
  app.innerHTML=`<h1>${me?'Track your order':'Orders — track with your code'}</h1>${offlinePanel()}${trackSnap}${!me?'<div class="panel"><p><b>Browsing as a guest.</b> Track an order below with its reference and private code. Signed in? See all orders in Profile → My orders.</p><p class="order-cta-row"><a class="btn" href="#/login">Log in to see my orders</a> <a class="btn" href="#/" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Browse restaurants</a></p></div>':''}<div class="panel"><p class="muted">Enter the reference (like ZQ-12) and private code from checkout. Only the status is shown — no personal details. Lost the code? Log in → My orders, or contact the restaurant on WhatsApp.</p>
  <form onsubmit="doTrack(event)"><label>Order reference (e.g. ZQ-12)</label><input name="reference" autocapitalize="characters" required autocomplete="off">
  <label>Tracking code</label><input name="tracking_code" required autocomplete="off">
  <button class="btn" style="margin-top:10px">Check status</button><span id="trackMsg" class="muted"></span></form><div id="trackOut"></div></div>`;
  window.doTrack=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const j=await api('POST','/api/order-track',{reference:f.reference.value,tracking_code:f.tracking_code.value});
      document.getElementById('trackOut').innerHTML='<p><b>'+esc(j.reference)+'</b> — '+esc(j.vendor_name)+'</p><p>Status: <b>'+esc(statusLabel(j))+'</b></p>'+(j.status_updated_at?'<p class="muted">Updated '+esc(String(j.status_updated_at).slice(0,16).replace('T',' '))+'</p>':'');
    }catch(err){ document.getElementById('trackMsg').textContent=' ✗ '+err.message; } };
}
function renderStaff(){
  if(me && me.role==='staff'){ location.hash='#/manager'; return; }
  if(me){ app.innerHTML=wrongRolePanel('Staff dashboard'); return; }
  app.innerHTML=`<h1>Staff sign-in</h1><div class="panel"><p>Your manager sets up your staff account and emails you a setup code. After login you land on your Staff dashboard — orders and dish availability for your restaurant only.</p><p>Please <a href="#/login">log in</a> with your staff email and password, or activate your setup code on the <a href="#/register">Register page</a>.</p><p><a class="btn" href="#/login">Staff log in</a></p></div>`;
}
function renderStatic(title, html){ const legal=/Privacy|Terms/.test(title); app.innerHTML=legal?`<div class="legal-page"><h1>${title}</h1><div class="panel legal-panel">${html}</div></div>`:`<h1>${title}</h1><div class="panel">${html}</div>`; }
window.doDeleteAccount=async(e)=>{ e.preventDefault(); const f=e.target; const btn=f.querySelector('button[type="submit"],button:not([type])'); if(btn) btn.disabled=true;
  try{ const j=await api('POST','/api/auth/delete-account',{password:f.password.value,confirm:f.confirm.value});
    me=null; csrfToken=null; meServerVerified=false; savedIds=new Set(); clearPrivilegedUi(); offClearPrivate();
    try{ localStorage.removeItem('zaiqa-cart'); localStorage.removeItem('zaiqa-city'); }catch(err){}
    for(const k of Object.keys(cart)) delete cart[k]; cartVendorId=null;
    alert(j.note||'Your account has been deleted. Thank you for using Zaiqa.');
    location.hash='#/'; render();
  }catch(err){ document.getElementById('delMsg').textContent=' ✗ '+err.message; if(btn) btn.disabled=false; } };
// Full legal pages also live as standalone URLs for app stores:
// /privacy.html, /terms.html, /delete-account.html (same date/content).
function renderPrivacy(){ renderStatic('Privacy Policy',`
<p class="muted">Last updated: 30 December 2026 · Full page: <a href="/privacy.html">privacy.html</a></p>
<p>Zaiqa does not sell your personal data and has no advertising or third-party analytics trackers.</p>
<p>Zaiqa is operated by <b>Muhammad Hashir</b>, Pakistan. Privacy/support: <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a> or the <a href="#/contact">Contact form</a> (we aim to reply within 7 days).</p>
<h3>What we collect and why</h3>
<ul>
<li><b>Account:</b> name, email, optional contact number you add in Settings, role, status and your theme/language/location/notifications preferences. Passwords and emailed codes/tokens are stored only as salted hashes, never in plain text.</li>
<li><b>Sessions:</b> hashed session token in an HttpOnly cookie, up to 7 days, revoked on logout, password change/reset, suspension or account deletion.</li>
<li><b>Orders:</b> name, mobile, delivery address, instructions, dishes, totals and payment method are recorded, then sent to the restaurant as a WhatsApp message for confirmation. Zaiqa takes no online payment. Guest orders are not linked to your account; orders placed while signed in are linked so they appear in My orders.</li>
<li><b>Contact / newsletter:</b> name, email, subject and message; newsletter email only if you subscribe and tap the emailed confirmation link (double opt-in; links expire in 48 hours, tokens stored hashed).</li>
<li><b>Saved places, reviews, flags, listing reports, notifications:</b> linked to your account where you were signed in; reviews show publicly without your name.</li>
<li><b>Restaurant data:</b> business details, menu, hours, halal status, gallery photos, certificates and subscription payment references/proofs managers submit. Proofs/certificates are private (owner + uploader only).</li>
<li><b>Abuse prevention:</b> a one-way hash of your IP address with action type/time for rate-limiting, pruned after about 24 hours — not your raw IP.</li>
<li><b>On your device:</b> cart, chosen city, theme/language/location/notifications preferences, an offline copy (restaurants/menus/plans for guests; your own profile, saved places and last orders when signed in as a customer; manager/staff/admin dashboards are never saved on the device) and any offline drafts waiting to sync, in localStorage. The offline copy is cleared on logout/account deletion; clear browser/app data to remove everything. No advertising cookies.</li>
</ul>
<p><b>GPS / precise location:</b> Zaiqa asks for location permission only when you tap “Use my location”, “Show route from my location” or “Use my location for delivery pin” — never in the background. Your exact position is used on your device (nearest city, distance sorting, map route) for that tab session only and is not saved in your account or sent to Zaiqa's server. Two exceptions you control: if you keep the GPS pin text in your delivery address and place the order, that pin goes to the restaurant with the order; and if you tap Show route, OpenStreetMap receives your start point. Denying permission changes nothing else — pick your city and type your address manually. Zaiqa does not collect contacts, camera or microphone data.</p>
<h3>Sharing</h3>
<p>Your order goes to the restaurant you chose (via WhatsApp, whose policy applies to the chat). Vercel hosts the app, Neon/Postgres stores the database and uploads, Brevo sends account emails, and Unsplash serves some generic food photos (loading them sends your IP/browser details to Unsplash). Restaurant map tiles are served by Zaiqa itself (from OpenStreetMap data), so your browser does not contact OpenStreetMap to show the map. Only if you tap “Open in OpenStreetMap” or the turn-by-turn route link does OpenStreetMap receive your IP/browser details (and, for directions, your GPS start point) under its own policy. Zaiqa sends OpenStreetMap no account, cart or order details. We may disclose data if required by law. We never sell it or share it for advertising.</p>
<h3>Security and retention</h3>
<p>HTTPS in transit, hashed passwords/codes, HttpOnly session cookies with CSRF protection, access-checked private uploads. Account/saved/reviews are kept until you delete your account; codes expire in about 10 minutes, reset links in 30 minutes, sessions in up to 7 days, IP-hash throttle records in about 24 hours. Order records and contact messages are kept up to 12 months, unconfirmed newsletter signups are deleted when their 48-hour link expires, unattached uploads are deleted after 7 days, manager payment proofs/certificates up to 2 years after the plan ends (or until the manager deletes their account), audit entries up to 24 months, and backups rotate out within 30 days. Periods are maximums, removed in periodic operator reviews or sooner on request — full detail on the <a href="/privacy.html">privacy page</a>.</p>
<h3>Delete your account</h3>
<p>Customers, staff and managers: sign in, then <b>Profile → Danger zone (bottom) → Delete my account</b> with password + typing DELETE. Guests cannot delete an account; the public <a href="/delete-account.html">account deletion page</a> only explains the process. That deletes your account, saved places, reviews, notifications and uploads, deletes contact/newsletter records for your email, anonymises reports/flags/audit entries and revokes all sessions. A manager's listings are unassigned and taken offline (not deleted, not left public) with staff access removed, and their payments/certificates are deleted. Guest order records are not linked to accounts; signed-in orders are linked for My orders but not auto-deleted, and WhatsApp messages already sent cannot be recalled — contact us with your order reference and phone number to request order-record deletion. See <a href="/delete-account.html">account deletion</a>.</p>
<h3>Your rights</h3>
<p>Ask us to access, correct, export or delete your data, or to stop newsletter emails, by emailing mhkh3200@gmail.com; we may verify it is you first. Zaiqa is not directed at children. Sample listings are examples, not real restaurants, and cannot take orders.</p>`); }
function renderTerms(){ renderStatic('Terms of Use',`
<p class="muted">Last updated: 29 December 2026 · Full page: <a href="/terms.html">terms.html</a></p>
<p>By using Zaiqa you agree to these terms and the <a href="#/privacy">Privacy Policy</a>.</p>
<p>Zaiqa is operated by <b>Muhammad Hashir</b>, Pakistan. Support: <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a> or the <a href="#/contact">Contact form</a>. These terms are governed by the laws of Pakistan.</p>
<h3>Directory and sample listings</h3>
<p>Listings marked <b>Sample</b> are examples, not real restaurants, and cannot take orders or reviews. Real listings are reviewed before they appear, but menu, prices, hours, delivery promises and halal declarations are the restaurant's responsibility. “Halal verified by Zaiqa”, “as listed by restaurant” and “not verified” mean exactly what they say.</p>
<h3>Ordering and payment</h3>
<p>Ordering records your order, then opens WhatsApp to the restaurant, which confirms availability, price and delivery. No order is confirmed until the restaurant says so. Zaiqa takes no online payment — you pay the restaurant directly. Give correct contact/address details; fake or abusive orders may be blocked.</p>
<h3>Accounts and deletion</h3>
<p>Keep your password and emailed codes private; you are responsible for your account. Restaurant owners may self-register as managers; their restaurant goes public only after admin approval and an active plan. Staff accounts are invited by their manager/admin. There is no admin self-registration. We may suspend accounts that break these terms. Customers, staff and managers can delete their account in Profile; a manager's listings are then unassigned and taken offline for the operator to reassign or close.</p>
<h3>Reviews and content</h3>
<p>Reviews must be honest and free of abuse, threats, spam and private contact details. Only submit content you have the right to share; you licence Zaiqa to display and moderate it. We may hide/remove content that breaks these rules.</p>
<h3>Restaurants</h3>
<p>Listings must be real businesses you may represent, with accurate details and truthful halal claims. Name/phone/link changes need approval. Listing plans are paid manually by reference/proof for verification — no card gateway — and start/extend only after approval. If a plan payment is not approved or the plan has not started, it is refunded in full; duplicate/mistaken payments are refunded; once a plan is live the fee is not refundable for the period already used (unused part refunded pro-rata if Zaiqa ends a listing without the manager breaking these terms). Food-order refunds are from the restaurant, which took the payment. Full refund terms: <a href="/terms.html">terms page</a>.</p>
<h3>Fair use and liability</h3>
<p>Do not scrape, overload, attack or misuse the service or access others' accounts/private files. Zaiqa is provided “as is” without guarantee that a restaurant is open or details are error-free; confirm important details with the restaurant. To the extent allowed by law, Zaiqa is not liable for restaurants' food, delivery or payment handling.</p>`); }
// v1.4.76: About is the single help/legal + copyright place (also
// reached from Profile and Login). No footer repeats it anywhere.
// Signed-in delete stays in Profile's Danger zone, last.
function renderAbout(){
  app.innerHTML=`<h1>About Zaiqa</h1><div class="panel"><p>Zaiqa helps you find restaurants, karahi houses, BBQ spots and sweet shops across Pakistan — menus, prices, opening hours and halal status in one place.</p><p>Listings marked <b>Sample</b> are examples only, not real restaurants, and cannot take orders. Real listings are reviewed by the Zaiqa team before they appear.</p><p>Own a food business? <a href="#/register?role=manager">Register — “I own a restaurant”</a>, then follow the steps in your Profile.</p></div>
  <div class="panel" style="margin-top:16px"><h3>Help &amp; legal</h3>
  <p><a href="#/contact">Contact Zaiqa</a> · <a href="#/privacy">Privacy Policy</a> · <a href="#/terms">Terms of Use</a> · <a href="/delete-account.html">Account deletion</a></p>
  <p class="muted">To delete your account, sign in, then open Profile → Danger zone (bottom) → Delete my account. Guests cannot delete an account — the account deletion page only explains the process.</p>
  <p class="muted">© Zaiqa Pakistan by Muhammad Hashir · Rs 0 order commission</p></div>
`;
}
function renderContact(){
  app.innerHTML=`<div class="narrow-page"><h1>Contact Zaiqa</h1>${offlinePanel()}<div class="panel"><p>Support email: <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a> — or send the form below and we aim to reply within 7 days.</p><form onsubmit="sendContact(event)">
  <label>Name</label><input name="name" required autocomplete="name"><label>Email</label><input name="email" type="email" required autocomplete="email" inputmode="email">
  <label>Subject</label><input name="subject" required><label>Message (10+ characters)</label><textarea name="message" rows="4" required></textarea>
  <button class="btn auth-submit" style="margin-top:10px">Send message</button><span id="cMsg" class="muted"></span></form></div></div>`;
}
window.sendContact=async(e)=>{ e.preventDefault(); const f=e.target; const btn=f.querySelector('button'); if(btn) btn.disabled=true;
  try{ const el=n=>f.elements.namedItem(n); const j=await api('POST','/api/contact',{name:el('name').value,email:el('email').value,subject:el('subject').value,message:el('message').value});
    f.reset(); for(const n of ['name','email','subject','message']){ const c=el(n); if(c) c.value=''; }
    document.getElementById('cMsg').textContent=' ✓ '+(j.message||j.note||'Message sent.'); }
  catch(err){ document.getElementById('cMsg').textContent=' ✗ '+err.message; }
  finally{ if(btn) btn.disabled=false; } };
function renderAdminSetup(){
  app.innerHTML=`<h1>Admin setup</h1>${signedInNotice()}<div class="panel" style="max-width:520px">
  <p class="muted">One-time setup. Enter the setup token and choose your admin password. After this, setup is permanently disabled and you sign in normally.</p>
  <form onsubmit="doAdminSetup(event)">
  <label>Admin email</label><input name="email" type="email" autocomplete="username" required>
  <label>Setup token</label><input name="token" type="password" autocomplete="one-time-code" required>
  <label>New admin password (8+ characters)</label><input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>
  <label>Confirm password</label><input name="confirm" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>
  <button class="btn" style="margin-top:12px">Set admin password</button><span id="asMsg" class="muted"></span></form></div>`;
  window.doAdminSetup=async(e)=>{ e.preventDefault(); const f=e.target,msg=document.getElementById('asMsg');
    if(f.password.value!==f.confirm.value){ msg.textContent=' ✗ Passwords do not match.'; return; }
    try{ const j=await api('POST','/api/auth/admin-setup',{email:f.email.value,token:f.token.value,password:f.password.value});
      clearPrivilegedUi(); csrfToken=j.csrf_token||csrfToken; me=j.user||me; meServerVerified=true; msg.textContent=' ✓ '+(j.note||'Admin password set.'); location.hash=roleHomeHash(j.user||'owner'); }
    catch(err){ msg.textContent=' ✗ '+err.message; } };
}
function signedInNotice(){
  if(!me) return '';
  const role={customer:'Customer',manager:'Manager',staff:'Staff',owner:'Admin'}[me.role]||me.role;
  return `<div class="ok signed-in-notice" role="status">You are already signed in as <b>${esc(me.name)}</b> (${esc(role)}${me.email?' · '+esc(me.email):''}). <a href="${roleHomeHash(me)}">Go to ${esc(roleHomeLabel(me))}</a> — or log out below to use a different account. <button class="small" type="button" onclick="logout()">Log out</button></div>`;
}
let loginCreds=null;
function maskEmail(e){ const [u,d]=String(e||'').split('@'); if(!d)return 'your email'; return (u.slice(0,2)||'*')+'•••@'+d; }
async function renderLogin(my){ my = my ?? ++renderSeq;
  const health=await fetch('/api/health').then(r=>r.json()).catch(()=>({}));
  if(my!==renderSeq) return; // a newer navigation already won
  const codeCopy=!offOnline?'📴 You are offline — login needs internet. If you signed in on this device before, your saved profile opens from Profile. Guests can browse saved restaurants, menus and plans meanwhile.':health.email_codes_available?'We\'ll email you a login code to finish signing in.':'Sign in with your email and password.';
  app.innerHTML=`<div class="auth-page"><h1>Log in</h1>${offlinePanel()}${signedInNotice()}<div class="panel auth-panel"><p class="muted">${codeCopy}</p><form onsubmit="doLogin(event)">
  <label>Email</label><input id="loginEmail" name="identifier" type="email" required placeholder="you@example.com" autocomplete="username" inputmode="email">
  <label>Password</label><input id="loginPassword" name="password" type="password" required autocomplete="current-password">
  <button class="btn" style="margin-top:10px">Log in</button><span id="lMsg" class="muted"></span></form>
  <div id="otpBox"></div>
  <nav class="auth-links" aria-label="Account help"><a href="#/forgot-password">Forgot your password?</a><span>No account yet? <a href="#/register">Register here</a></span><a href="#/about">About &amp; help</a></nav></div></div>`;
}
window.doLogin=async(e)=>{ e.preventDefault(); const f=e.target; if(f.dataset.busy)return; f.dataset.busy='1'; const btn=f.querySelector('button[type="submit"],button:not([type])'); if(btn)btn.disabled=true;
  document.getElementById('otpBox').innerHTML=''; // never leave a stale code box from an earlier attempt
  document.getElementById('lMsg').textContent='';
  loginCreds={email:f.identifier.value,password:f.password.value};
  try{ const j=await api('POST','/api/auth/login',loginCreds);
    if(j.needs_login_code){
      const note = j.dev_code ? 'Your code: <b>'+esc(j.dev_code)+'</b>'
        : j.resend_cooldown ? esc(j.note||'A login code was already sent — enter that code.')
        : 'A login code was emailed to your email — check your inbox (and spam).';
      const masked=maskEmail(j.email||loginCreds.email);
      document.getElementById('otpBox').innerHTML=`<div class="ok" role="status">${note}<br><span>Sent to <b>${esc(masked)}</b> · expires in about 10 minutes. Only the newest code works.</span></div>
      <form onsubmit="doLoginVerify(event,decodeURIComponent('${encArg(j.email||loginCreds.email)}'))"><label for="loginCode">Login code (6 digits)</label><input id="loginCode" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required><button class="btn auth-submit" style="margin-top:10px">Verify &amp; log in</button><span id="lcMsg" class="muted" role="alert"></span></form>
      <p class="muted"><button type="button" class="link-btn" id="loginResendBtn" onclick="doLoginResend()">Code did not arrive? Send a new one</button> <span id="loginResendWait" class="muted"></span></p>`;
      delete f.dataset.busy; if(btn){btn.disabled=true;btn.textContent='Code sent — enter it below';}
      const codeEl=document.getElementById('loginCode'); if(codeEl){codeEl.scrollIntoView({behavior:'smooth',block:'center'}); setTimeout(()=>codeEl.focus(),250);} return;
    }
    clearPrivilegedUi(); csrfToken=j.csrf_token||csrfToken; me=j.user; meServerVerified=true; document.getElementById('lMsg').textContent=' ✓ Logged in as '+roleLabelOf(j.user); location.hash=(()=>{try{const r=sessionStorage.getItem('zaiqa-after-login');sessionStorage.removeItem('zaiqa-after-login');if(r&&/^#\/(vendor\/|saved|cart|track|$)/.test(r))return r;}catch(e){}return roleHomeHash(j.user);})(); // location.hash=roleHomeHash(j.user); // one simple Login for all — return path honoured above for all — each role lands on its own home
  }catch(err){ delete f.dataset.busy; if(btn)btn.disabled=false; const failedEmail=loginCreds?loginCreds.email:''; loginCreds=null; document.getElementById('lMsg').textContent=' ✗ '+err.message;
    const email=failedEmail;
    if(/setup code/i.test(err.message)){
      document.getElementById('otpBox').innerHTML=`<div class="panel"><h3>Activate your account</h3>
      <p class="muted">Your account was invited by Zaiqa or your manager. Set your password with the setup code on the <a href="#/register">Register page setup form</a>.</p>
      <p><button type="button" class="link-btn" onclick="doResendCode(decodeURIComponent('${encArg(email)}'))">Setup code expired or missing? Send a new setup code</button></p></div>`;
    } else if(/not verified/i.test(err.message)){
      document.getElementById('otpBox').innerHTML=`<div class="panel"><h3>Verify your email</h3>
      <p class="muted">Enter the 6-digit code we emailed you. No code, or it expired? Request a new one.</p>
      <form onsubmit="doLoginVerifyEmail(event)"><label>Email</label><input name="identifier" required value="${esc(email)}">
      <label>6-digit code</label><input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6">
      <button class="btn" style="margin-top:10px">Verify &amp; log in</button><span id="lvMsg" class="muted"></span></form>
      <p class="muted"><button type="button" class="link-btn" onclick="doResendCode(decodeURIComponent('${encArg(email)}'))">Send a new verification code</button></p></div>`;
    }
  } };
window.doResendCode=async(email)=>{
  const vals=email?{identifier:email}:await openFormModal('Send a new code', [
    {key:'identifier', label:'Email used at registration / invite', type:'text', required:true, placeholder:'you@example.com'}], 'Send new code');
  if(!vals) return;
  try{ const j=await api('POST','/api/auth/request-code',{email:vals.identifier});
    alert(j.dev_code ? 'Your code: '+j.dev_code : 'If an unverified account exists for that email, a new code was sent. Wait a minute between requests.');
  }catch(err){ alert(err.message); }
};
window.doLoginVerifyEmail=async(e)=>{ e.preventDefault(); const f=e.target; if(e.target.dataset.busy)return; e.target.dataset.busy='1'; const _b=e.target.querySelector('button'); if(_b)_b.disabled=true;
  try{ const j=await api('POST','/api/auth/verify',{email:f.identifier.value,code:f.code.value.trim()});
    clearPrivilegedUi(); csrfToken=j.csrf_token||csrfToken; me=j.user; meServerVerified=true; document.getElementById('lvMsg').textContent=' ✓ Verified — you are signed in.';
    location.hash=roleHomeHash(j.user); render();
  }catch(err){ delete f.dataset.busy; if(_b)_b.disabled=false; document.getElementById('lvMsg').textContent=' ✗ '+err.message; } };
window.doLoginResend=async()=>{ const rb=document.getElementById('loginResendBtn'), rw=document.getElementById('loginResendWait'); if(rb&&rb.disabled)return; if(rb){rb.disabled=true; let left=60; if(rw)rw.textContent='Wait '+left+'s before resending.'; const iv=setInterval(()=>{left--; if(rw)rw.textContent=left>0?('Wait '+left+'s before resending.'):''; if(left<=0){clearInterval(iv); if(rb)rb.disabled=false;}},1000);}
  if(!loginCreds){ alert('Enter your email and password again, then tap Log in to get a new code.'); return; }
  try{ const j=await api('POST','/api/auth/login',loginCreds);
    const note = j.dev_code ? 'Your code: <b>'+esc(j.dev_code)+'</b>'
      : j.resend_cooldown ? esc(j.note||'A code was already sent — enter that code; a new one can be requested in a minute.')
      : 'A new login code was emailed to you. The previous code no longer works.';
    const box=document.getElementById('otpBox');
    if(box){ const okEl=box.querySelector('.ok'); if(okEl) okEl.innerHTML=note; }
    alert(note.replace(/<[^>]+>/g,''));
  }catch(err){ alert(err.message); }
};
window.doLoginVerify=async(e,email)=>{ e.preventDefault(); if(e.target.dataset.busy)return; e.target.dataset.busy='1'; const _b=e.target.querySelector('button'); if(_b)_b.disabled=true;
  const msg=document.getElementById('lcMsg'); if(msg) msg.textContent='';
  try{ const j=await api('POST','/api/auth/login-verify',{email,code:e.target.code.value.trim()}); clearPrivilegedUi(); csrfToken=j.csrf_token||csrfToken; me=j.user; meServerVerified=true;
    location.hash=roleHomeHash(j.user);
  }catch(err){ delete e.target.dataset.busy; if(_b)_b.disabled=false; const friendly=/invalid or expired code/i.test(err.message)
      ? 'That code is invalid or expired — check the newest email, or send a new code below.'
      : err.message;
    if(msg) msg.textContent=' \u2717 '+friendly; else alert(friendly); } };
async function renderForgot(my){ my = my ?? ++renderSeq; const health=await fetch('/api/health').then(r=>r.json()).catch(()=>({})); if(my!==renderSeq) return; const paused=health.email_codes_available===false;
  app.innerHTML=`<h1>Forgot password</h1>${signedInNotice()}<div class="panel"><form onsubmit="doForgot(event)">
  <label>Email</label><input name="email" type="email" required placeholder="you@example.com">
  <button class="btn" style="margin-top:10px">Email me a reset link</button><span id="fpMsg" class="muted"></span></form>
  ${paused?'<p class="err">Password reset by email is paused right now. Please contact Zaiqa for help.</p>':'<p class="muted">The link expires in 30 minutes.</p>'}
  <p class="muted">Remembered it? <a href="#/login">Log in</a>.</p></div>`;
}
window.doForgot=async(e)=>{ e.preventDefault(); const f=e.target,btn=f.querySelector('button'); btn.disabled=true;
  try{ const j=await api('POST','/api/auth/forgot-password',{email:f.email.value});
    document.getElementById('fpMsg').textContent=' ✓ '+(j.note||'Check your email.');
    if(j.dev_link) document.getElementById('fpMsg').innerHTML=' ✓ Your reset link: <a href="'+esc(j.dev_link)+'">open reset page</a>';
  }catch(err){ document.getElementById('fpMsg').textContent=' ✗ '+err.message; }
  finally{ btn.disabled=false; } };
function renderReset(){
  const q=new URLSearchParams((location.hash.split('?')[1]||''));
  app.innerHTML=`<h1>Reset password</h1>${signedInNotice()}<div class="panel"><form onsubmit="doReset(event)">
  <label>Email</label><input name="email" type="email" required value="${esc(q.get('email')||'')}">
  ${q.get('token')?`<input name="token" type="hidden" value="${esc(q.get('token'))}">`:'<label>Reset code (from the email link)</label><input name="token" required>'}
  <label>New password (8+ characters)</label><input name="new_password" type="password" required minlength="8" maxlength="128" autocomplete="new-password"><label>Confirm new password</label><input name="confirm_password" type="password" required minlength="8" maxlength="128" autocomplete="new-password">
  <button class="btn" style="margin-top:10px">Set new password</button><span id="rpMsg" class="muted"></span></form>
  <p class="muted">Link expired? <a href="#/forgot-password">Request a new one</a>.</p></div>`;
}
window.doReset=async(e)=>{ e.preventDefault(); const f=e.target,btn=f.querySelector('button[type="submit"],button:not([type])'); if(f.confirm_password&&f.new_password.value!==f.confirm_password.value){document.getElementById('rpMsg').textContent=' ✗ Passwords do not match.';return;} btn.disabled=true;
  try{ const j=await api('POST','/api/auth/reset-password',{email:f.email.value,token:f.token.value,new_password:f.new_password.value});
    document.getElementById('rpMsg').innerHTML=' ✓ '+esc(j.note||'Password reset.')+' <a href="#/login">Log in</a>'; f.reset();
  }catch(err){ document.getElementById('rpMsg').textContent=' ✗ '+err.message; }
  finally{ btn.disabled=false; } };
async function renderRegister(my){ my = my ?? ++renderSeq; const health=await fetch('/api/health').then(r=>r.json()).catch(()=>({})); if(my!==renderSeq) return; const paused=health.email_codes_available===false; const wantManager=/[?&]role=manager/.test(location.hash);
  app.innerHTML=`<div class="auth-page"><h1>Register</h1>${offlinePanel()}${signedInNotice()}${offOnline?'':'<p class="err">📴 Register needs internet and an emailed code. Guests can browse saved restaurants, menus and plans offline meanwhile.</p>'}
  <div class="panel"><p class="muted"><b>Step 1</b> Account · <b>Step 2</b> Certificate (owners) · <b>Step 3</b> Email code / review</p><h3>Who are you?</h3>
  <p><button class="btn" type="button" id="regChoiceCustomer" onclick="regChoice('customer')">Order food</button>
  <button class="btn" type="button" id="regChoiceManager" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)" onclick="regChoice('manager')">I own a restaurant</button></p>
  <p class="muted" id="regChoiceHelp">${wantManager?'Restaurant owner account — after the emailed code, your Manager dashboard shows: 1 Register + food certificate · 2 Approval pending (at most 2 working days) · 3 Add restaurant · 4 Choose plan & pay · 5 Admin approval → public.':'Customer account — order food, save places, track orders.'}</p>
  <p class="muted">Restaurant owner? First see <a href="#/offers">Plans &amp; pricing</a> (live prices, no account needed).</p>
  <form onsubmit="doRegister(event)"><input type="hidden" name="role" id="regRole" value="${wantManager?'manager':'customer'}">
  ${paused?'<p class="err">New registration is paused right now. Existing accounts can still log in.</p>':'<p class="muted">We\'ll email you a verification code — same easy steps for customers and restaurant owners.</p>'}
  <label for="regName">Name</label><input id="regName" name="name" required autocomplete="name">
  <label for="regEmail">Email</label><input id="regEmail" name="email" type="email" required placeholder="you@example.com" autocomplete="email">
  <label for="regPassword">Password (8+ characters)</label><input id="regPassword" name="password" type="password" required autocomplete="new-password" minlength="8" maxlength="128">
  <label for="regConfirm">Confirm password</label><input id="regConfirm" name="confirm_password" type="password" required autocomplete="new-password" minlength="8" maxlength="128">
  <div id="regCertFields" ${wantManager?'':'hidden'}>
  <h3>Restaurant owner checklist</h3><ol class="owner-checklist"><li>Authentic food certificate file + number, authority and expiry (below)</li><li>Emailed 6-digit code</li><li>Admin approval — at most 2 working days, pending page only</li><li>Add restaurant, then choose plan &amp; pay</li><li>Admin approves payment → listing goes public</li></ol>
  <h3>Authentic food certificate — required for restaurant owners</h3>
  <p class="muted">Admin verifies this before you can buy any plan. The file stays private (you + Zaiqa admin).</p>
  <label for="regCertType">Certificate type</label><select id="regCertType" name="certificate_type"><option>Food Licence</option><option>Food Authority Certificate</option><option>Food Safety Certificate</option><option>Halal Certificate</option></select>
  <label for="regCertNumber">Certificate number</label><input id="regCertNumber" name="certificate_number" autocomplete="off" placeholder="e.g. PFA-2026-12345">
  <label for="regCertAuthority">Issuing authority</label><input id="regCertAuthority" name="issuing_authority" autocomplete="off" placeholder="e.g. Punjab Food Authority">
  <label for="regCertExpiry">Certificate expiry date</label><input id="regCertExpiry" name="certificate_expires_at" type="date">
  <label for="regCertFile">Certificate file (PNG/JPEG/WebP/PDF, under 5 MB)</label><input id="regCertFile" name="certificate_file" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf">
  </div>
  <p class="muted">By registering you agree to the <a href="#/terms">Terms of Use</a> and <a href="#/privacy">Privacy Policy</a>.</p>
  <button class="btn" style="margin-top:10px" id="regSubmit">${wantManager?'Register — I own a restaurant':'Register — Order food'}</button><span id="rcMsg" class="muted"></span></form><div id="rcCode"></div></div>
  <p class="muted">Already registered but not verified yet? <button type="button" class="link-btn" onclick="document.getElementById('verifyPanel').hidden=false;document.getElementById('verifyPanel').scrollIntoView({behavior:'smooth',block:'center'})">Verify your account / resend code</button></p>
  <div class="panel" id="verifyPanel" hidden><h3>Verify your account</h3><p class="muted">Enter the 6-digit code we sent to your email.</p><form onsubmit="doVerify(event)">
  <label>Email used at registration</label><input name="identifier" type="email" required autocomplete="username" inputmode="email">
  <label>6-digit code</label><input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6">
  <button class="btn" style="margin-top:10px">Verify</button><span id="vMsg" class="muted"></span></form>
  <p class="muted">Didn't get the code? <button type="button" class="link-btn" onclick="doRequestCode()">Send a new one</button></p></div>
  <p class="muted">Invited by Zaiqa or your manager? <button type="button" class="link-btn" onclick="document.getElementById('invitedPanel').hidden=false;document.getElementById('invitedPanel').scrollIntoView({behavior:'smooth',block:'center'})">Activate setup code</button></p>
  <div class="panel" id="invitedPanel" hidden><h3>Invited by Zaiqa or your manager?</h3><p class="muted">Managers, staff and customers invited by admin/manager: activate your emailed setup code here and set your own password — no password was set for you. Then log in normally; your dashboard is inside your Profile.</p>
  <form onsubmit="doManagerSetup(event)">
  <label>Email</label><input name="email" type="email" required autocomplete="username" inputmode="email">
  <label>Setup code (6 digits, from the email)</label><input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6">
  <label>Your new password (8+ characters)</label><input name="password" type="password" required autocomplete="new-password" minlength="8" maxlength="128">
  <label>Confirm password</label><input name="confirm_password" type="password" required autocomplete="new-password" minlength="8" maxlength="128">
  <button class="btn" style="margin-top:10px">Activate my account</button><span id="msMsg" class="muted"></span></form>
  <p class="muted">Setup code expired or never arrived? <button type="button" class="link-btn" onclick="doResendSetupCode(this)">Send a new setup code</button></p></div>
  <p class="muted">Already have an account? <a href="#/login">Login</a> — one Login for customer, restaurant owner, staff and admin. After login you land on your own home — only your role's tools, in order.</p></div>`;
  regChoice(wantManager?'manager':'customer');
}
window.regChoice=(role)=>{
  document.getElementById('regRole').value=role;
  document.getElementById('regSubmit').textContent=role==='manager'?'Register — I own a restaurant':'Register — Order food';
  document.getElementById('regChoiceHelp').textContent=role==='manager'
    ?'Restaurant owner account — after the emailed code, your Manager dashboard shows: 1 Register + food certificate · 2 Approval pending (at most 2 working days) · 3 Add restaurant · 4 Choose plan & pay · 5 Admin approval → public. (۱ سرٹیفکیٹ · ۲ ریسٹورنٹ · ۳ ایڈمن تصدیق · ۴ پلان/ادائیگی · ۵ منظوری)'
    :'Customer account — order food, save places, track orders.';
  const certBox=document.getElementById('regCertFields');
  if(certBox){ certBox.hidden=role!=='manager';
    certBox.querySelectorAll('input,select').forEach(el=>{ el.required=role==='manager'; el.disabled=role!=='manager'; }); }
  const c=document.getElementById('regChoiceCustomer'),m=document.getElementById('regChoiceManager');
  if(c&&m){ const on='background:var(--btn-primary-bg);color:#fff;border:2px solid var(--btn-primary-bg)',off='background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)';
    c.style.cssText=role==='customer'?on:off; m.style.cssText=role==='manager'?on:off; }
};
window.doRegister=async(e)=>{ e.preventDefault(); const f=e.target; if(f.confirm_password&&f.password.value!==f.confirm_password.value){ document.getElementById('rcMsg').textContent=' ✗ Passwords do not match — type the same password twice.'; f.confirm_password.focus(); return; } const role=f.role.value==='manager'?'manager':'customer';
  const body={name:f.name.value,password:f.password.value,email:f.email.value};
  try{
    if(role==='manager'){
      const file=f.certificate_file.files[0];
      if(!file) throw new Error('Upload your authentic food certificate file first.');
      Object.assign(body,{certificate_type:f.certificate_type.value,certificate_number:f.certificate_number.value,
        issuing_authority:f.issuing_authority.value,certificate_expires_at:f.certificate_expires_at.value,
        certificate_file_base64:await fileToBase64(file)});
    }
    const j=await api('POST',role==='manager'?'/api/auth/register-manager':'/api/auth/register-customer',body);
    const note = j.dev_code
      ? 'Account created. Your code: <b>'+esc(j.dev_code)+'</b> — enter it in the verify form below.'
      : role==='manager'?'Account created and food certificate submitted for admin verification. We emailed your verification code — enter it below. Plan purchase unlocks after admin approves the certificate.':'Account created. We emailed your verification code — enter it in the verify form below.';
    document.getElementById('rcCode').innerHTML=`<div class="ok">${note}</div>`;
    const vp=document.getElementById('verifyPanel'); if(vp){ vp.hidden=false; const idf=vp.querySelector('input[name="identifier"]'); if(idf&&body.email) idf.value=body.email; vp.scrollIntoView({behavior:'smooth',block:'center'}); }
  }
  catch(err){ document.getElementById('rcMsg').textContent=' ✗ '+err.message;
    if(/unverified account/i.test(err.message)){
      const vp=document.getElementById('verifyPanel');
      if(vp){ vp.hidden=false; const idf=vp.querySelector('input[name="identifier"]'); if(idf) idf.value=body.email; vp.scrollIntoView({behavior:'smooth',block:'center'}); }
    }
  } };
window.doRegCustomer=window.doRegister;
window.doManagerSetup=async(e)=>{ e.preventDefault(); const f=e.target; if(f.confirm_password&&f.password.value!==f.confirm_password.value){ document.getElementById('msMsg').textContent=' ✗ Passwords do not match.'; return; } if(e.target.dataset.busy)return; e.target.dataset.busy='1'; const _b=e.target.querySelector('button[type="submit"],button:not([type])'); if(_b)_b.disabled=true;
  try{ const j=await api('POST','/api/auth/manager-setup',{email:f.email.value,code:f.code.value.trim(),password:f.password.value});
    document.getElementById('msMsg').innerHTML=' ✓ '+esc(j.message||j.note||'Password set.')+' <a href="#/login">Login</a>'; f.reset();
  }
  catch(err){ delete f.dataset.busy; if(_b)_b.disabled=false; document.getElementById('msMsg').textContent=' ✗ '+err.message; } };
window.doResendSetupCode=async(link)=>{
  const form=link.closest('.panel')?link.closest('.panel').querySelector('form'):null;
  const email=form&&form.email?form.email.value.trim():'';
  return doResendCode(email||undefined);
};
window.doRequestCode=async()=>{
  const vals=await openFormModal('Send a new verification code', [
    {key:'identifier', label:'Email used at registration', type:'text', required:true, placeholder:'you@example.com'},
  ], 'Send new code');
  if(!vals) return;
  try{ const j=await api('POST','/api/auth/request-code',{email:vals.identifier});
    alert(j.dev_code ? 'Your code: '+j.dev_code : 'If an unverified account exists for that email, a new code was sent.');
  }catch(err){ alert(err.message); }
};
window.doVerify=async(e)=>{ e.preventDefault(); const f=e.target; if(e.target.dataset.busy)return; e.target.dataset.busy='1'; const _b=e.target.querySelector('button'); if(_b)_b.disabled=true;
  try{ const j=await api('POST','/api/auth/verify',{email:f.identifier.value,code:f.code.value.trim()}); clearPrivilegedUi(); csrfToken=j.csrf_token||csrfToken; me=j.user; meServerVerified=true; document.getElementById('vMsg').textContent=' ✓ Verified — you are signed in.'; location.hash=roleHomeHash(j.user); render(); }
  catch(err){ delete f.dataset.busy; if(_b)_b.disabled=false; document.getElementById('vMsg').textContent=' ✗ '+err.message; } };
// ---- Dashboards v2 (2026-11-20): glass sidebar shell ---------------------
// Every account dashboard (admin / manager / staff) now opens as a sidebar
// of feature buttons; tapping one shows only that section, arranged
// systematically inside. Same API calls, same rules, same actions as the
// old FoodScope v1 panels — only the layout changed. Sections switch with
// a fade/slide animation and no refetch; data actions still re-render.
let dashAdmin = 'overview', dashMgr = 'overview';
let adminData = null, adminMy = 0, mgrData = null, mgrMy = 0, mgrPlans = null;

function dashShell(title, sub, items, active, goFn, content){
  const publicLabel=me&&me.role==='manager'?'View as customer':'View public site';
  const sideFoot=`<div class="dash-side-foot">
    <a href="#/account">Profile &amp; settings</a>
    ${me&&me.role!=='staff'?`<a href="#/">${publicLabel}</a>`:''}
    <button type="button" class="dash-logout" onclick="logout()">Log out</button></div>`;
  return `<div class="dash-wrap">${offlinePanel()}<div class="dash-head"><h1>${esc(title)} ${roleBadgeHtml()}</h1><p class="muted">${me?esc(me.name)+' · ':''}${esc(sub)}</p></div>
  <div class="dash"><aside class="dash-side" role="tablist" aria-label="Dashboard sections">${items.map(it=>`<button type="button" role="tab" aria-selected="${it[0]===active}" ${it[0]===active?'aria-current="page"':''} class="${it[0]===active?'active':''}" onclick="${goFn}('${it[0]}')"><span class="dot"></span><span class="dash-tab-label">${esc(it[1])}</span>${it[2]?` <span class="side-count">${it[2]}</span>`:''}</button>`).join('')}${sideFoot}</aside>
  <div class="dash-main">${content}</div></div></div>`;
}
window.dashGo = (k)=>{ dashAdmin = k; if(adminData) paintAdmin(); };
window.dashMgrGo = (k)=>{ dashMgr = k; if(mgrData) paintManager(); };


async function renderManagerPending(my){ my = my ?? ++renderSeq;
  if(!me){ location.hash='#/login'; return; }
  if(me.role!=='manager'){ paint(my, wrongRolePanel('Approval pending')); return; }
  if(me.certificate_approved){ location.hash='#/manager'; return; }
  document.body.classList.add('manager-pending-lock');
  let onb=null,certs=[],notifs=[],unread=0;
  try{ [onb,certs,notifs]=await Promise.all([
    api('GET','/api/manager/onboarding').catch(()=>null),
    api('GET','/api/manager/certificates').then(j=>j.certificates||[]).catch(()=>[]),
    api('GET','/api/notifications').then(j=>{unread=j.unread||0;return j.notifications||[];}).catch(()=>[])]);
  }catch(e){}
  const fc=(onb&&onb.food_certificate)||{status:me.certificate_status||'pending',message:'Waiting for admin verification.',approval_time:'at most 2 working days',approval_due_date:me.approval_due_date||null};
  const latest=certs[0]||null;
  const needUpload=['missing','rejected','expired'].includes(fc.status);
  const title=fc.status==='rejected'?'Certificate rejected — upload again'
    :fc.status==='missing'?'Upload your food certificate'
    :fc.status==='expired'?'Certificate expired — upload renewed certificate'
    :'Approval pending';
  paint(my, `<div class="pending-page">
    <div class="pending-topbar">
      <div class="pending-brand"><span class="pending-logo">Z</span><span>Zaiqa</span></div>
      <div class="pending-top-actions">
        <button type="button" class="pending-bell" id="pendingBellBtn" aria-label="Notifications" title="Notifications" aria-expanded="false" onclick="togglePendingNotifs()">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          ${unread?`<span class="pending-bell-dot" aria-label="${unread} unread">${unread>99?'99+':unread}</span>`:''}
        </button>
        <button type="button" class="small ghost" onclick="logout()">Log out</button>
      </div>
    </div>
    <div class="panel pending-notifs" id="pendingNotifs" hidden>
      <h3>Notifications</h3>
      ${notifs.length?notifs.map(n=>`<button type="button" class="notif-item${n.is_read?'':' unread'}" onclick="openPendingNotification(${n.id})"><span class="notif-ico" aria-hidden="true">${notifIcon(n.type)}</span><span class="notif-main"><span class="notif-title">${esc(n.title)}</span>${n.body?`<span class="notif-body">${esc(n.body)}</span>`:''}<span class="notif-when">${esc(notifWhen(n.created_at))}</span></span>${n.is_read?'':'<span class="notif-unread-dot" aria-label="Unread"></span>'}</button>`).join(''):'<p class="muted">No notifications yet. Admin approval will appear here.</p>'}
      ${unread?'<p><button class="small" type="button" onclick="markPendingNotifsRead()">Mark all read</button></p>':''}
    </div>
    <div class="panel pending-card">
      <p class="pending-clock" aria-hidden="true">⏳</p>
      <h1>${esc(title)}</h1>
      <p><span class="badge plan">Status: ${esc(fc.status)}</span> <span class="badge">${esc(me.name)} · Manager</span></p>
      <p class="pending-time"><b>Approval time: at most 2 working days.</b></p>
      ${fc.submitted_at?`<p class="muted">Submitted: ${esc(String(fc.submitted_at).slice(0,10))}${fc.approval_due_date?' · Approval by: <b>'+esc(fc.approval_due_date)+'</b>':''}</p>`:''}
      <p>${esc(fc.message||'')}</p>
      ${latest?`<p class="muted">Certificate: <b>${esc(latest.cert_type)}</b>${latest.certificate_number?' '+esc(latest.certificate_number):''}${latest.issuing_authority?' · '+esc(latest.issuing_authority):''}${latest.expires_at?' · expires '+esc(String(latest.expires_at).slice(0,10)):''}${latest.admin_note?' · Admin: '+esc(latest.admin_note):''}</p>`:''}
      <p class="muted">This is your only page until admin approves your food certificate. Dashboard, restaurant, menu and plans unlock after approval — nothing else is open before that.</p>
      ${needUpload?`<form onsubmit="submitPendingCert(event)">
        <label>Certificate type</label><select name="cert_type" required><option>Food Licence</option><option>Food Authority Certificate</option><option>Food Safety Certificate</option><option>Halal Certificate</option></select>
        <label>Certificate number</label><input name="certificate_number" required placeholder="e.g. PFA-2026-12345">
        <label>Issuing authority</label><input name="issuing_authority" required placeholder="e.g. Punjab Food Authority">
        <label>Certificate expiry date</label><input name="certificate_expires_at" type="date" required>
        <label>Certificate file (PNG/JPEG/WebP/PDF, under 5 MB) — required</label><input name="cert_file" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf" required>
        <button class="btn" style="margin-top:10px">Submit for admin verification</button><span id="pendingCertMsg" class="muted"></span></form>`
      :'<p><button class="btn" type="button" onclick="checkPendingApproval()">Check approval status</button></p>'}
      <p class="muted">Need help? Email <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a></p>
    </div></div>`);
  window.togglePendingNotifs=()=>{ const box=document.getElementById('pendingNotifs');
    const btn=document.getElementById('pendingBellBtn'); if(!box) return;
    box.hidden=!box.hidden; if(btn) btn.setAttribute('aria-expanded',box.hidden?'false':'true'); };
  window.markPendingNotifsRead=async()=>{ try{ await api('POST','/api/notifications/read',{}); render(); }catch(e){ alert(e.message); } };
  window.openPendingNotification=async(id)=>{ try{ await api('POST','/api/notifications/'+id+'/read',{}); }catch(e){}
    await refreshMe();
    if(me&&me.certificate_approved){ document.body.classList.remove('manager-pending-lock'); location.hash='#/manager'; }
    render(); };
  window.checkPendingApproval=async()=>{ await refreshMe();
    if(me&&me.certificate_approved){ document.body.classList.remove('manager-pending-lock'); location.hash='#/manager'; }
    else render(); };
  window.submitPendingCert=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const file=f.cert_file.files[0]; if(!file) throw new Error('Upload the certificate file first.');
      const up=await api('POST','/api/uploads',{kind:'certificate',content_base64:await fileToBase64(file)});
      await api('POST','/api/manager/certificates',{cert_type:f.cert_type.value,certificate_number:f.certificate_number.value,
        issuing_authority:f.issuing_authority.value,certificate_expires_at:f.certificate_expires_at.value,file_key:up.key});
      await refreshMe(); render();
    }catch(err){ const m=document.getElementById('pendingCertMsg'); if(m)m.textContent=' ✗ '+err.message; } };
}
async function renderManager(my){ my = my ?? ++renderSeq; mgrMy = my;
  if(me&&me.role!=='manager'&&me.role!=='staff'){ paint(my, wrongRolePanel('Manager dashboard')); return; }
  if(!me || !meServerVerified || !offOnline){ meServerVerified=false; app.innerHTML='<h1>Login</h1><div class="panel"><p>Log in with your email and password (internet needed — dashboards are never shown from a saved copy). You will land on your Manager dashboard with your next steps.</p><p>New restaurant owner? <a href="#/register?role=manager">Register — “I own a restaurant”</a>.</p><p><a class="btn" href="#/login">Login</a> <a class="btn" href="#/register" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Register</a></p></div>'; return; }
  if(me.role==='staff'){
    const j0=await api('GET','/api/manager/vendors').catch(e=>({error:e.message}));
    if(j0.error){ paint(my, `<div class="err">${esc(j0.error)}</div>`); return; }
    const chosenS=Number(sessionStorage.getItem('zaiqa-mgr-vendor')||0); const sv=normalizeVendor((j0.vendors||[]).find(v=>Number(v.id)===chosenS)||(j0.vendors||[])[0]);
    if(!sv){ paint(my, `<h1>Staff dashboard ${roleBadgeHtml()}</h1><div class="panel"><p>No restaurant assigned to your staff account yet. Ask your manager to assign you, then log in again.</p><p><a class="btn" href="#/account">Profile &amp; settings</a> <button class="btn" type="button" onclick="logout()" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">Log out</button></p></div>`); return; }
    const ordJ=await api('GET','/api/manager/order-intents?vendor_id='+sv.id+'&limit=100').catch(()=>({order_intents:[]}));
    const myOrders=ordJ.order_intents||[];
    const nextOf={sent_to_whatsapp:'confirmed',confirmed:'preparing',preparing:'on_the_way',on_the_way:'delivered'};
    const ordersHtml=`<div class="panel"><h3>Orders — ${esc(sv.name)}</h3><p class="muted">Update each order as it moves. The customer sees the new status in My orders / Track order.</p>${myOrders.length?myOrders.map(o=>`<div class="order-row" data-focus="order-${o.id}"><b>ZQ-${o.id}</b> ${esc(o.customer_name)} ${esc(o.customer_phone)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — <b>${esc(statusLabel(o))}</b> ${actionRow(nextOf[o.status]?`<button class="small primary" onclick="orderNext(${o.id},'${nextOf[o.status]}')">Mark ${nextOf[o.status].replace(/_/g,' ')}</button>`:'',['sent_to_whatsapp','confirmed','preparing','on_the_way'].includes(o.status)?`<button class="manage-item danger-item" type="button" onclick="orderNext(${o.id},'cancelled')">Cancel order</button>`:'')}<br><span class="muted">${esc(o.delivery_address)}</span></div>`).join(''):'<p class="muted">No orders yet. New WhatsApp orders will appear here.</p>'}</div>`;
    const menuHtml = `<div class="panel"><h3>Menu availability — ${esc(sv.name)}</h3><p class="muted">Staff can change dish availability and order status for the assigned restaurant only.</p>${sv.menu.map(m=>`<div class="menu-item"><span>${esc(m.name)} — PKR ${m.price_pkr}</span><span class="dash-row-actions">${statusBadge(m.available?'active':'hidden')}<button class="small ghost" aria-pressed="${m.available}" onclick="staffToggle(${m.id},${m.available?0:1})">${m.available?'Make unavailable':'Make available'}</button></span></div>`).join('')}</div>`;
    paint(my, dashShell('Staff dashboard', sv.name+' — orders and dish availability only', [['orders','Orders',myOrders.length],['menu','Menu availability',sv.menu.length]], dashMgr==='menu'?'menu':'orders', 'dashStaffGo', dashMgr==='menu'?menuHtml:ordersHtml));
    window.dashStaffGo = (k)=>{ dashMgr=k; renderManager(); };
    window.staffToggle=async(id,avail)=>{ await api('PATCH','/api/manager/vendors/'+sv.id+'/menu',{menu_item_id:id,available:!!avail}); renderManager(); };
    window.orderNext=async(id,st)=>{ try{ await api('PATCH','/api/manager/order-intents/'+id,{status:st}); renderManager(); }catch(e){ alert(e.message); } };
    return;
  }
  if(me.role!=='manager'){ paint(my, wrongRolePanel('Manager dashboard')); return; }
  const jv=await api('GET','/api/manager/vendors');
  const chosen=Number(sessionStorage.getItem('zaiqa-mgr-vendor')||0); const mv=normalizeVendor((jv.vendors||[]).find(v=>Number(v.id)===chosen)||(jv.vendors||[])[0]); if(mv) mv._all=(jv.vendors||[]).map(x=>({id:x.id,name:x.name}));
  const j={vendor:mv};
  if(mv){
    const ordJ=await api('GET','/api/manager/order-intents?vendor_id='+mv.id+'&limit=100').catch(()=>({order_intents:[]}));
    mv.orders=ordJ.order_intents||[];
    const [payJ,certJ]=await Promise.all([
      api('GET','/api/manager/payments').catch(()=>({payments:[]})),
      api('GET','/api/manager/certificates').catch(()=>({certificates:[]}))]);
    mv.payments=(payJ.payments||[]).filter(x=>Number(x.vendor_id)===Number(mv.id));
    mv.certificates=certJ.certificates||[];
    // Vercel API has no manager-side list for update requests / listing
    // reports yet; shown empty rather than faked.
    const [urJ,rpJ]=await Promise.all([api('GET','/api/manager/update-requests').catch(()=>({update_requests:[]})),api('GET','/api/manager/reports').catch(()=>({reports:[]}))]); mv.update_requests=(urJ.update_requests||[]).filter(x=>Number(x.vendor_id)===Number(mv.id)); mv.reports=(rpJ.reports||[]).filter(x=>Number(x.vendor_id)===Number(mv.id)); mv.gallery=mv.gallery_all||mv.gallery; mv.certificates=mv.certificates.filter(x=>x.vendor_id==null||Number(x.vendor_id)===Number(mv.id));
    const staffJ=await api('GET','/api/manager/staff?vendor_id='+mv.id).catch(()=>({staff:[]})); mv.staff=staffJ.staff||[];
    mv.ai=await api('GET','/api/manager/ai?vendor_id='+mv.id).catch(()=>null);
  }
  if(!j.vendor){ await fetchLocations(true);
    paint(my, `<h1>Manager dashboard ${roleBadgeHtml()}</h1><p class="muted">${esc(me.name)} · No restaurant assigned to your account yet. You can submit your own below, or ask the Zaiqa team to assign an existing listing to your email.</p><div class="panel"><h3>Submit your restaurant</h3><form onsubmit="submitVendor(event)">
    <label>Business name</label><input name="name" required>
    <div class="row"><div><label>Category</label><select name="category"><option>Desi</option><option>BBQ</option><option>Karahi</option><option>Fast Food</option><option>Sweets</option><option>Chinese</option><option>Bakery</option><option>Beverages</option></select></div>
    <div><label>Location (city)</label><select name="city" required>${cityOptionsHtml('')}</select></div></div>
    <label>Area</label><input name="area"><label>Address</label><input name="address">
    <div class="row"><div><label>Restaurant latitude (optional, for distance)</label><input name="latitude" inputmode="decimal" placeholder="e.g. 34.0151"></div>
    <div><label>Restaurant longitude (optional)</label><input name="longitude" inputmode="decimal" placeholder="e.g. 71.5249"></div></div>
    <p><button class="small ghost" type="button" onclick="gpsFillPin(this)">◎ Use this device's GPS as restaurant pin</button> <span class="muted gps-fill-note" aria-live="polite">Tap only while at the restaurant. The pin is public so customers can sort by distance.</span></p>
    <label>Description</label><textarea name="description" rows="3"></textarea>
    <label>Delivery phone</label><input name="delivery_phone"><label>Google Maps URL</label><input name="google_maps_url">
    <label>Primary image URL</label><input name="primary_image_url">
    <div class="row"><div><label><input type="checkbox" name="delivery_enabled" style="width:auto"> Delivery enabled</label></div>
    <div><label>Delivery fee (PKR)</label><input name="delivery_fee_pkr" type="number" value="0"></div>
    <div><label>Min order (PKR)</label><input name="min_order_pkr" type="number" value="0"></div></div>
    <button class="btn" style="margin-top:10px">Submit for review</button><span id="svMsg" class="muted"></span></form></div>`);
    window.submitVendor=async(e)=>{ e.preventDefault(); const f=e.target;
      const body={name:f.name.value,category:f.category.value,city:f.city.value,area:f.area.value,address:f.address.value,latitude:f.latitude.value,longitude:f.longitude.value,description:f.description.value,delivery_phone:f.delivery_phone.value,google_maps_url:f.google_maps_url.value,primary_image_url:f.primary_image_url.value,delivery_enabled:f.delivery_enabled.checked,delivery_fee_pkr:+f.delivery_fee_pkr.value,min_order_pkr:+f.min_order_pkr.value};
      try{ await api('POST','/api/manager/vendors',body); renderManager(); }catch(err){ document.getElementById('svMsg').textContent=' ✗ '+err.message; } };
    return;
  }
  mgrPlans=await fetchPlans(); await fetchLocations(true);
  mgrData=j; paintManager();
}
function paintManager(){
  const my=mgrMy, j=mgrData; if(!j || !j.vendor) return;
  const v=j.vendor;
  const plansJ=mgrPlans;
  const hasPlans=!!(plansJ&&plansJ.plans&&Object.keys(plansJ.plans).length);
  const planLine=hasPlans
    ? Object.entries(plansJ.plans).map(([n,p])=>`${n} ${p.days} days PKR ${Number(p.price).toLocaleString()}`).join(' · ')
    : 'No plans are published right now — please contact the Zaiqa team.';
  const catOpts=['Desi','BBQ','Karahi','Fast Food','Sweets','Chinese','Bakery','Beverages']
    .map(c=>`<option${c===v.category?' selected':''}>${c}</option>`).join('');
  const pendingPay=(v.payments||[]).filter(p=>p.status==='pending').length;
  const pendingReq=(v.update_requests||[]).filter(r=>r.status==='pending').length;
  const secs={
  overview:`${v._all&&v._all.length>1?`<p><label>Restaurant</label><select onchange="sessionStorage.setItem('zaiqa-mgr-vendor',this.value);renderManager()">${v._all.map(x=>`<option value="${x.id}"${Number(x.id)===Number(v.id)?' selected':''}>${esc(x.name)}</option>`).join('')}</select></p>`:''}${v.status==='approved'&&!v.is_public&&!v.is_sample?'<div class="err">Your listing is approved but NOT public yet — it needs an active plan. <button class="small primary" type="button" onclick="dashMgrGo(\'payments\')">Plan &amp; payments</button> Pay there, then wait for Zaiqa approval.</div>':''}<p><span class="badge plan">${esc(v.status)}</span> <span class="badge">${esc(v.subscription_plan||'No plan yet')}</span> ${v.subscription_started_at?`<span class="badge">Plan from ${esc(v.subscription_started_at.slice(0,10))}</span>`:''} ${v.subscription_expires_at?`<span class="badge">Subscription until ${esc(v.subscription_expires_at.slice(0,10))}</span>`:''} ${v.subscription_pending_days?`<span class="badge">Plan paid: ${v.subscription_pending_days} day(s) banked — clock starts on Zaiqa approval</span>`:''}</p>
  <div class="cards"><div class="card"><div class="num">${v.menu.length}</div><div class="lbl">Menu items</div></div><div class="card"><div class="num">${v.reviews.length}</div><div class="lbl">Reviews</div></div><div class="card"><div class="num">${v.payments.filter(p=>p.status==='approved').reduce((a,p)=>a+p.amount_pkr,0).toLocaleString()}</div><div class="lbl">PKR approved payments</div></div><div class="card"><div class="num">${pendingPay}</div><div class="lbl">Payments pending</div></div></div>
  <div class="panel next-step"><h3>Next step</h3><p>${!v.menu.length?'Add your first dish in Menu.':pendingPay?'Payment is waiting for Zaiqa approval — nothing else to pay.':!v.is_public?'Choose a plan in Plan & payments so the listing can go public after approval.':'You are public — keep menu, hours and order status updated.'}</p><p><button class="btn" type="button" onclick="dashMgrGo('${!v.menu.length?'menu':pendingPay?'payments':!v.is_public?'payments':'orders'}')">${!v.menu.length?'Add menu':pendingPay?'See payment':!v.is_public?'Plan & payments':'See orders'}</button></p></div>
  <div class="panel"><h3>Your listing at a glance</h3><p><b>${esc(v.name)}</b> · ${esc(v.category)} · ${esc(v.city)} · ${esc(v.area||'')}</p><p class="muted">${esc(v.description||'')}</p><p>${statusLine(v)} · Delivery ${v.delivery_enabled?'enabled':'off'} · ${esc(v.payment_methods||'Cash on Delivery')}</p><p><a class="btn" href="#/vendor/${v.id}">View public page</a> <a class="btn" href="#/offers" style="background:var(--btn-secondary-bg);color:var(--btn-secondary-text);border:2px solid var(--btn-border)">See plans</a></p></div>
  ${pendingPay||pendingReq?`<div class="panel"><h3>Needs your attention</h3>${pendingPay?`<p>${pendingPay} payment(s) waiting for Zaiqa approval.</p>`:''}${pendingReq?`<p>${pendingReq} update request(s) waiting for Zaiqa approval.</p>`:''}</div>`:''}`,
  details:`<div class="panel"><h3>Edit details</h3><p class="muted">Description, area, address, city, category, open/closed and delivery settings change here instantly. Name, maps link, delivery phone, images need a Zaiqa-approved update request (see Update requests).</p>
  <form onsubmit="editDetails(event,${v.id})">
    <div class="row"><div><label>Category</label><select name="category">${catOpts}</select></div>
    <div><label>Location (city)</label><select name="city" required>${cityOptionsHtml(v.city)}</select></div></div>
    <label>Area</label><input name="area" value="${esc(v.area||'')}">
    <label>Address</label><input name="address" value="${esc(v.address||'')}">
    <div class="row"><div><label>Restaurant latitude (optional, for distance)</label><input name="latitude" inputmode="decimal" value="${v.latitude??''}" placeholder="e.g. 34.0151"></div>
    <div><label>Restaurant longitude (optional)</label><input name="longitude" inputmode="decimal" value="${v.longitude??''}" placeholder="e.g. 71.5249"></div></div>
    <p><button class="small ghost" type="button" onclick="gpsFillPin(this)">◎ Use this device's GPS as restaurant pin</button> <span class="muted gps-fill-note" aria-live="polite">Tap only while at the restaurant, then Save details. Clear both fields to remove the pin.</span></p>
    <label>Description</label><textarea name="description" rows="3">${esc(v.description||'')}</textarea>
    <div class="row"><div><label><input type="checkbox" name="open" style="width:auto"${v.open?' checked':''}> Open now</label></div>
    <div><label><input type="checkbox" name="delivery_enabled" style="width:auto"${v.delivery_enabled?' checked':''}> Delivery enabled</label></div>
    <div><label>Delivery fee (PKR)</label><input name="delivery_fee_pkr" type="number" min="0" value="${v.delivery_fee_pkr||0}"></div>
    <div><label>Min order (PKR)</label><input name="min_order_pkr" type="number" min="0" value="${v.min_order_pkr||0}"></div></div>
    <label>Delivery time (e.g. 30-45 min)</label><input name="delivery_time" value="${esc(v.delivery_time||'')}">
    <label><input type="checkbox" name="halal_declared" style="width:auto"${v.halal_declared?' checked':''}> Our food is Halal (shown as restaurant-declared; Zaiqa marks it verified only after we verify it)</label>
    <label>Payment methods you accept</label>
    <div>${['Cash on Delivery','JazzCash','Easypaisa','Bank Transfer'].map(m=>`<label style="display:inline-block;margin-right:14px"><input type="checkbox" name="pay_${m}" style="width:auto"${(v.payment_methods||'').includes(m)?' checked':''}> ${m}</label>`).join('')}</div>
    <button class="btn" style="margin-top:10px">Save details</button><span id="edMsg" class="muted"></span></form>
    ${v.status==='approved'?'<p class="muted">Note: name, phone and link changes need Zaiqa approval (Update requests); other details save instantly.</p>':''}</div>`,
  hours:`<div class="panel"><h3>Opening hours</h3><p class="muted">The page shows a live "Open now" badge from these hours (Pakistan time). Tick a day as closed when the kitchen is shut.</p>
  <form onsubmit="saveHours(event,${v.id})">
  ${[0,1,2,3,4,5,6].map(d=>{ const h=(v.hours||[]).find(x=>x.day===d); return `<div class="hours-row"><b style="width:90px">${DAY_NAMES[d]}</b>
  <label style="display:inline"><input type="checkbox" name="closed_${d}" style="width:auto"${h&&h.closed?' checked':''}> Closed</label>
  <input name="open_${d}" type="time" value="${h&&h.open?esc(h.open):'11:00'}" style="width:120px">
  <input name="close_${d}" type="time" value="${h&&h.close?esc(h.close):'23:00'}" style="width:120px"></div>`; }).join('')}
  <button class="btn" style="margin-top:10px">Save hours</button><span id="hoursMsg" class="muted"></span></form></div>`,
  menu:`<div class="panel"><h3>Add menu item</h3><form onsubmit="addMenu(event)"><div class="row"><div><label>Name</label><input name="name" required></div><div><label>Price (PKR)</label><input name="price_pkr" type="number" min="0" required></div><div><label>Category</label><input name="category" placeholder="e.g. Karahi"></div></div>
  <label>Description</label><input name="description" placeholder="Short, tasty description">
  <label>Dish photo (PNG/JPEG/WebP, under 5 MB, optional)</label><input name="photo_file" type="file" accept=".png,.jpg,.jpeg,.webp">
  <label><input type="checkbox" name="available" style="width:auto" checked> Available now</label>
  <button class="btn" style="margin-top:10px">Add item</button><span id="menuMsg" class="muted"></span></form>
  <h4>Menu</h4><p class="muted">Edit fixes a dish name, price, category or description in place — no need to delete and re-add it.</p>${v.menu.length?v.menu.map(m=>`<div class="menu-item"><span><b>${esc(m.name)}</b> — PKR ${m.price_pkr}${m.category?(' · '+esc(m.category)):''}${m.description?('<br><span class="muted">'+esc(m.description)+'</span>'):''}</span><span class="dash-row-actions">${statusBadge(m.available?'active':'hidden')}${actionRow(`<button class="small" type="button" onclick="mgrEdit(${m.id})">Edit</button><button class="small ghost" aria-pressed="${m.available}" onclick="mgrToggle(${m.id},${m.available?0:1})">${m.available?'Make unavailable':'Make available'}</button>`,`<button class="manage-item danger-item" onclick="mgrDelete(${m.id})">Delete dish</button>`)}</span></div>`).join(''):'<p class="muted">No dishes yet — add your first dish above.</p>'}</div>`,
  payments:`<div class="panel"><h3>Subscription payment</h3>${v.food_certificate&&!v.food_certificate.can_buy_plan?`<div class="err">🔒 Plan purchase locked — ${esc(v.food_certificate.message)} <button class="small primary" type="button" onclick="dashMgrGo('certificates')">Food certificate</button></div>`:v.food_certificate?`<p class="ok">✓ ${esc(v.food_certificate.message)}</p>`:''}<form onsubmit="payPlan(event,${v.id})">
    <div class="row"><div><label>Plan</label><select name="plan" ${hasPlans?'':'disabled'}>${hasPlans?Object.keys(plansJ.plans).map(n=>`<option>${esc(n)}</option>`).join(''):'<option>No plans published</option>'}</select></div>
    <div><label>Method</label><select name="method" ${plansJ&&plansJ.methods&&plansJ.methods.length?'':'disabled'}>${(plansJ&&plansJ.methods||[]).map(m=>`<option>${esc(m)}</option>`).join('')||'<option>No methods published</option>'}</select></div>
    <div><label>Reference / transaction ID</label><input name="reference_text" required></div></div>
    <label>Note for Zaiqa (optional — e.g. sent from my JazzCash)</label><input name="note">
    <label>Payment proof file (PNG/JPEG/PDF, under 5 MB, optional)</label><input name="proof_file" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf">
    <p class="muted">${esc(planLine)}. We check every proof before approving it.</p>
    <button class="btn" ${hasPlans&&plansJ.methods&&plansJ.methods.length&&(!v.food_certificate||v.food_certificate.can_buy_plan)?'':'disabled'}>Submit payment</button><span id="payMsg" class="muted"></span></form>
    <h4>Payments</h4>${v.payments.map(p=>`<p data-focus="payment-${p.id}">${esc(p.plan)}${p.plan_days?' ('+p.plan_days+' days)':''} — PKR ${p.amount_pkr} — ${esc(p.method)} — ref ${esc(p.reference_text||'')} — <b>${esc(p.status)}</b>${p.admin_note?' — '+esc(p.admin_note):''}</p>`).join('')||'<p class="muted">No payments yet. Choose a plan above, pay Zaiqa by JazzCash/Easypaisa/bank, then submit the reference — your plan starts after we verify it.</p>'}</div>`,
  requests:`<div class="panel"><h3>Sensitive-field update request</h3><p class="muted">Name, Google Maps URL, delivery phone, image URLs can only change after Zaiqa approval.</p>
  <form onsubmit="updateReq(event,${v.id})"><label>New business name (optional)</label><input name="name"><label>New delivery / WhatsApp phone (optional)</label><input name="delivery_phone" placeholder="03xxxxxxxxx"><label>New Google Maps URL (optional)</label><input name="google_maps_url"><label>Main photo URL (optional)</label><input name="primary_image_url" placeholder="https://…"><label>Banner photo URL (optional)</label><input name="banner_url" placeholder="https://…"><button class="btn" style="margin-top:10px">Request update</button><span id="urMsg" class="muted"></span></form>
  <h4>Update requests</h4>${v.update_requests.length?v.update_requests.map(r=>`<p>#${r.id} — ${esc(r.status)} — ${esc(r.fields_json)}${r.admin_note?' — '+esc(r.admin_note):''}</p>`).join(''):'<p class="muted">No update requests yet.</p>'}</div>`,
  certificates:`<div class="panel"><h3>Food certificate — required before buying a plan</h3>
  ${v.food_certificate?`<p class="${v.food_certificate.can_buy_plan?'ok':'err'}">${v.food_certificate.can_buy_plan?'✓':'🔒'} ${esc(v.food_certificate.message)} <b>Status: ${esc(v.food_certificate.status)}</b></p>`:''}
  <p class="muted">Sequence: 1 Upload authentic certificate → 2 Admin verifies → 3 Plan purchase unlocks. File stays private (you + Zaiqa admin); an approved certificate shows only as a badge on your public page.</p>
  <form onsubmit="addCert(event,${v.id})">
  <label>Certificate type</label><select name="cert_type" required><option>Food Licence</option><option>Food Authority Certificate</option><option>Food Safety Certificate</option><option>Halal Certificate</option></select>
  <label>Certificate number</label><input name="certificate_number" required placeholder="e.g. PFA-2026-12345">
  <label>Issuing authority</label><input name="issuing_authority" required placeholder="e.g. Punjab Food Authority">
  <label>Certificate expiry date</label><input name="certificate_expires_at" type="date" required>
  <label>Certificate file (PNG/JPEG/WebP/PDF, under 5 MB) — required</label><input name="cert_file" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf" required>
  <button class="btn" style="margin-top:10px">Submit for admin verification</button><span id="certMsg" class="muted"></span></form>
  <h4>Your certificates</h4>
  ${v.certificates.map(c=>`<p><b>${esc(c.cert_type)}</b>${c.certificate_number?' '+esc(c.certificate_number):''}${c.issuing_authority?' · '+esc(c.issuing_authority):''}${c.expires_at?' · expires '+esc(String(c.expires_at).slice(0,10)):''} — <b>${esc(c.expired?'expired':c.status)}</b>${c.admin_note?' — '+esc(c.admin_note):''}${c.file_url?` <a href="${esc(c.file_url)}" target="_blank" rel="noopener">View file</a>`:' — <span class="muted">no file</span>'}</p>`).join('')||'<p class="muted">No food certificate yet — upload it above. You cannot buy a plan until admin approves it.</p>'}</div>`,
  gallery:`<div class="panel"><h3>Gallery photo (needs Zaiqa approval before it shows publicly)</h3><form onsubmit="addGallery(event)">
  <label>Upload a photo (PNG/JPEG/WebP, under 5 MB)</label><input name="photo_file" type="file" accept=".png,.jpg,.jpeg,.webp">
  <label>…or paste an image URL</label><input name="url" placeholder="https://…"><label>Caption</label><input name="caption"><button class="btn" style="margin-top:10px">Submit gallery photo</button><span id="galMsg" class="muted"></span></form>
  <h4>Gallery</h4><div class="gallery-row">${v.gallery.map(g=>`<figure class="gallery-fig">${imgTag(g.url,'',g.caption||'Gallery photo')}<figcaption>${esc(g.caption||'')} ${esc(g.status||'')}</figcaption></figure>`).join('')||'<p class="muted">No gallery photos yet.</p>'}</div></div>`,
    reviews:`<div class="panel"><h3>Reviews for ${esc(v.name)}</h3><p class="muted">Reply to a customer comment — they get a notification and your reply shows under their review.</p>${v.reviews.length?v.reviews.map(r=>`<div data-focus="review-${r.id}" style="border-bottom:1px solid var(--line);padding:10px 0"><p><b>${esc(r.customer_name||'Customer')}</b> — ★ ${esc(r.overall)}/5 — ${esc(r.comment||'')} <span class="muted">${esc(String(r.created_at||'').slice(0,10))}</span></p>${r.manager_reply?`<p class="muted">↩ Your reply: ${esc(r.manager_reply)}</p>`:''}${r.admin_reply?`<p class="muted">↩ Zaiqa reply: ${esc(r.admin_reply)}</p>`:''}<form onsubmit="replyReview(event,${r.id})" style="display:flex;gap:8px;flex-wrap:wrap"><input name="reply" required maxlength="1000" placeholder="Reply to this customer…" aria-label="Reply to this review" style="flex:1;min-width:200px"><button class="small primary" type="submit">${r.manager_reply?'Update reply':'Reply'}</button></form></div>`).join(''):'<p class="muted">No reviews yet.</p>'}</div>`,
  reports:`<div class="panel"><h3>Reports about your listing</h3>${v.reports.length?v.reports.map(r=>`<p>#${r.id} — ${esc(r.type)} — ${esc(r.status)} — ${esc(r.message)}</p>`).join(''):'<p class="muted">No reports about your listing.</p>'}</div>`,
  orders:`<div class="panel"><h3>Orders</h3><p class="muted">Move each order forward as you confirm, prepare and deliver it. Customers see the status in My orders / Track order, and can review only after delivery.</p>${(v.orders||[]).length?v.orders.map(o=>{const nx={sent_to_whatsapp:'confirmed',confirmed:'preparing',preparing:'on_the_way',on_the_way:'delivered'}[o.status];return `<div class="order-row" data-focus="order-${o.id}"><b>ZQ-${o.id}</b> ${esc(o.customer_name)} ${esc(o.customer_phone)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — ${esc(o.payment_method)} — <b>${esc(statusLabel(o))}</b> ${actionRow(nx?`<button class="small primary" onclick="mgrOrderNext(${o.id},'${nx}')">Mark ${nx.replace(/_/g,' ')}</button>`:'',['sent_to_whatsapp','confirmed','preparing','on_the_way'].includes(o.status)?`<button class="manage-item danger-item" type="button" onclick="mgrOrderNext(${o.id},'cancelled')">Cancel order</button>`:'')}<br><span class="muted">${esc(o.delivery_address)}</span></div>`;}).join(''):'<p class="muted">No orders yet. When a customer orders on WhatsApp, the order appears here for status updates.</p>'}</div>`,
  ai:`<div class="panel"><h3>✦ AI insights — ${esc(v.name)}</h3>
  ${v.ai&&v.ai.insights?(()=>{const a=v.ai.insights,d=a.demand,sent=a.review_sentiment;
    const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    const busiestDay=d.by_weekday.indexOf(Math.max(...d.by_weekday));
    return `
  <p class="muted">${esc(a.data_basis.note)} Customer names, phones and addresses are never used.</p>
  <div class="cards"><div class="card"><div class="num">${d.orders_total}</div><div class="lbl">Orders (all time)</div></div>
  <div class="card"><div class="num">PKR ${Number(d.delivered_revenue_pkr).toLocaleString()}</div><div class="lbl">Delivered revenue</div></div>
  <div class="card"><div class="num">${esc(d.trend)}</div><div class="lbl">Trend (7 days: ${d.last_7_days} vs ${d.prior_7_days})</div></div>
  <div class="card"><div class="num">${d.forecast_next_7_days_orders}</div><div class="lbl">Forecast orders (next 7 days)</div></div></div>
  <p><b>Peak hour:</b> ${d.peak_hour_pkt==null?'not enough orders yet':esc(d.peak_hour_pkt)+':00 PKT'} ·
  <b>Busiest day:</b> ${d.orders_total?days[busiestDay]:'not enough orders yet'} ·
  <b>Repeat customers:</b> ${d.repeat_customers} of ${d.known_customers} identified</p>
  <h4>Top dishes</h4>${a.top_dishes.length?a.top_dishes.map(x=>`<p><b>${esc(x.name)}</b> — ${x.qty} sold</p>`).join(''):'<p class="muted">No dish sales yet.</p>'}
  <h4>Review feeling</h4><p>${sent.positive} positive · ${sent.negative} negative · ${sent.mixed} mixed</p>
  ${sent.themes.length?`<p>${sent.themes.map(t=>`<span class="ai-chip">${esc(t.theme)} ${t.mentions}×</span>`).join(' ')}</p>`:''}
  <h4>Menu health</h4>${a.menu_health.issues.length?a.menu_health.issues.map(i=>`<p>• ${esc(i)}</p>`).join(''):'<p class="muted">Menu looks complete.</p>'}
  ${a.menu_health.unavailable_but_popular.length?`<p><b>Popular but unavailable:</b> ${a.menu_health.unavailable_but_popular.map(esc).join(', ')}</p>`:''}
  <p class="muted">${esc(a.menu_health.tip)} ETA today: ${a.eta.eta_min}–${a.eta.eta_max} min (${esc(a.eta.basis)}).</p>`;})()
  :'<p class="muted">AI insights could not load right now. Your orders and menu are safe — try again shortly.</p>'}
  </div>
  <div class="panel"><h3>✦ AI menu description helper</h3>
  <p class="muted">Writes a clean description from facts you give. It never invents halal, ingredients or spice claims — check the draft before saving it in Menu.</p>
  <form onsubmit="aiDescribe(event,${v.id})"><div class="row"><div><label>Dish name</label><input name="name" required placeholder="e.g. Chicken Karahi (half)"></div>
  <div><label>Category</label><input name="category" placeholder="e.g. Karahi"></div>
  <div><label>Price (PKR)</label><input name="price_pkr" type="number" min="0"></div></div>
  <label>True ingredients / style (optional)</label><input name="ingredients" placeholder="e.g. chicken, tomato, green chilli, ginger">
  <button class="btn" style="margin-top:10px">Draft description</button><span id="aiDescMsg" class="muted" aria-live="polite"></span></form>
  <div id="aiDescOut"></div></div>`,
  staff:`<div class="panel"><h3>Your staff</h3>
  ${(v.staff||[]).length?v.staff.map(u=>`<p><b>${esc(u.name)}</b> (${esc(u.email)}) — ${u.setup_pending?'setup code pending — not activated yet':u.status==='suspended'?'suspended':'active'} ${menuButton('Manage',`<button class="manage-item danger-item" type="button" onclick="revokeStaff(${u.id},decodeURIComponent('${encArg(u.name)}'))">Revoke access</button>`)}</p>`).join(''):'<p class="muted">No staff yet. Add a staff member below — they only see orders and dish availability for this restaurant.</p>'}
  <p class="muted">Revoking removes their access to this restaurant at once and signs them out. If they have no other restaurant, their account is suspended.</p></div>
  <div class="panel"><h3>Add staff (orders + dish availability only, for this vendor)</h3><form onsubmit="addStaff(event)"><label>Staff name</label><input name="name" required><label>Staff email</label><input name="email" type="email" required><p class="muted">A setup code is emailed to the staff member; they set their own password from the Register page. Code expired? They can request a new setup code there.</p><button class="btn" style="margin-top:10px">Add staff</button><span id="staffMsg" class="muted"></span></form>
  <p class="muted">Staff can update order status and dish availability for your restaurant only — no prices, payments or settings.</p></div>`,
  };
  const items=[['overview','Overview'],['orders','Orders',(v.orders||[]).filter(o=>!['delivered','cancelled'].includes(o.status)).length||null],['menu','Menu',v.menu.length],['certificates','Food certificate',v.food_certificate&&v.food_certificate.status==='pending'?1:null],['payments','Plan & payments',pendingPay||null],['ai','AI insights'],['details','Restaurant details'],['hours','Opening hours'],['gallery','Gallery'],['requests','Update requests',pendingReq||null],['reviews','Reviews',v.reviews.length||null],['reports','Reports'],['staff','Staff']];
  paint(my, dashShell('Manager dashboard', v.name+' — '+(v.is_public?'public':v.status), items, dashMgr in secs ? dashMgr : 'overview', 'dashMgrGo', secs[dashMgr in secs ? dashMgr : 'overview']));
  animateCounters();
  window.mgrOrderNext=async(id,st)=>{ try{ await api('PATCH','/api/manager/order-intents/'+id,{status:st}); renderManager(); }catch(e){ alert(e.message); } };
  window.editDetails=async(e,id)=>{ e.preventDefault(); const f=e.target;
    try{ await api('PATCH','/api/manager/vendors/'+id,{category:f.category.value,city:f.city.value,area:f.area.value,address:f.address.value,latitude:f.latitude.value,longitude:f.longitude.value,description:f.description.value,open:f.open.checked,delivery_enabled:f.delivery_enabled.checked,delivery_fee_pkr:+f.delivery_fee_pkr.value,min_order_pkr:+f.min_order_pkr.value,delivery_time:f.delivery_time.value,halal_declared:f.halal_declared.checked,payment_methods:['Cash on Delivery','JazzCash','Easypaisa','Bank Transfer'].filter(m=>f['pay_'+m].checked).join(', ')||'Cash on Delivery'});
      document.getElementById('edMsg').textContent=' ✓ Details saved.'; renderManager(); }
    catch(err){ document.getElementById('edMsg').textContent=' ✗ '+err.message; } };
  window.payPlan=async(e,id)=>{ e.preventDefault(); const f=e.target;
    try{ const body={plan:f.plan.value,method:f.method.value,reference_text:f.reference_text.value,note:f.note.value,vendor_id:id};
      const file=f.proof_file.files[0];
      if(file){ const up=await api('POST','/api/uploads',{kind:'proof',content_base64:await fileToBase64(file)}); body.proof_key=up.key; }
      const j=await api('POST','/api/manager/payments',body); document.getElementById('payMsg').textContent=' ✓ Payment submitted (PKR '+j.amount_pkr+', pending Zaiqa approval).'; renderManager(); }
    catch(err){ document.getElementById('payMsg').textContent=' ✗ '+err.message; } };
  window.addGallery=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ let url=f.url.value.trim();
      const file=f.photo_file.files[0];
      if(file){ const up=await uploadFile('gallery',file); url=up.url; }
      if(!url) throw new Error('Choose a photo file or paste an image URL.');
      await api('POST','/api/manager/vendors/'+v.id+'/gallery',{url,caption:f.caption.value}); renderManager(); }
    catch(err){ document.getElementById('galMsg').textContent=' ✗ '+err.message; } };
  window.addStaff=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const j=await api('POST','/api/manager/staff',{vendor_id:v.id,name:f.name.value,email:f.email.value}); document.getElementById('staffMsg').textContent=' ✓ Staff added. '+(j.note||''); f.reset(); renderManager(); }
    catch(err){ document.getElementById('staffMsg').textContent=' ✗ '+err.message; } };
  window.revokeStaff=async(staffId,name)=>{
    const vals=await openFormModal('Revoke staff access for '+name+'? They are signed out at once and can no longer see orders or change dish availability for this restaurant.', [], 'Revoke access');
    if(!vals) return;
    try{ const j=await api('DELETE','/api/manager/staff',{vendor_id:v.id,staff_id:staffId});
      alert(j.note||'Staff access revoked.'); renderManager(); }
    catch(err){ alert(err.message); } };
  window.updateReq=async(e,id)=>{ e.preventDefault(); const f=e.target; const body={}; for(const k of ['name','delivery_phone','google_maps_url','primary_image_url','banner_url']) if(f[k].value.trim()) body[k]=f[k].value.trim(); if(!Object.keys(body).length){ document.getElementById('urMsg').textContent=' ✗ Fill at least one field to request a change.'; return; }
    try{ const r=await api('PATCH','/api/manager/vendors/'+id,body); document.getElementById('urMsg').textContent=' ✓ '+(r.note||'Update requested.'); renderManager(); }catch(err){ document.getElementById('urMsg').textContent=' ✗ '+err.message; } };
  window.aiDescribe=async(e,vendorId)=>{ e.preventDefault(); const f=e.target;
    try{ const j=await api('POST','/api/manager/ai-description',{vendor_id:vendorId,
        name:f.name.value,category:f.category.value,price_pkr:f.price_pkr.value||null,
        ingredients:f.ingredients.value});
      document.getElementById('aiDescOut').innerHTML='<p class="ai-draft"><b>Draft:</b> '+esc(j.description)+'</p><p class="muted">'+esc(j.note)+'</p>';
      document.getElementById('aiDescMsg').textContent=' ✓ Draft ready — copy it into Menu if it is true.';
    }catch(err){ document.getElementById('aiDescMsg').textContent=' ✗ '+err.message; } };
  window.addMenu=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const body={name:f.name.value,price_pkr:+f.price_pkr.value,category:f.category.value,description:f.description.value,available:f.available.checked};
      const file=f.photo_file.files[0];
      if(file){ const up=await uploadFile('menu',file); body.image_url=up.url; }
      await api('POST','/api/manager/vendors/'+v.id+'/menu',body); renderManager(); }
    catch(err){ const m=document.getElementById('menuMsg'); if(m) m.textContent=' ✗ '+err.message; else alert(err.message); } };
  window.mgrToggle=async(id,avail)=>{ await api('PATCH','/api/manager/vendors/'+v.id+'/menu',{menu_item_id:id,available:!!avail}); renderManager(); };
  window.mgrEdit=async(id)=>{
    const m=(v.menu||[]).find(x=>Number(x.id)===Number(id)); if(!m) return;
    const vals=await openFormModal('Edit dish', [
      {key:'name', label:'Dish name', type:'text', required:true, value:m.name},
      {key:'price_pkr', label:'Price (PKR)', type:'text', required:true, value:String(m.price_pkr)},
      {key:'category', label:'Category (e.g. Karahi)', type:'text', value:m.category||''},
      {key:'description', label:'Description', type:'textarea', value:m.description||''},
      {key:'available', label:'Availability', type:'select', value:m.available?'1':'0',
       options:[{value:'1',label:'Available now'},{value:'0',label:'Unavailable'}]},
    ], 'Save dish');
    if(!vals) return;
    const price=Number(vals.price_pkr);
    if(!Number.isInteger(price)||price<0){ alert('Price must be a whole number of PKR (0 or more).'); return; }
    try{ await api('PATCH','/api/manager/vendors/'+v.id+'/menu',{menu_item_id:id,
        name:vals.name,price_pkr:price,category:vals.category,
        description:vals.description,available:vals.available==='1'});
      showToast('Dish updated ✓'); renderManager(); }
    catch(err){ alert(err.message); } };
  window.mgrDelete=async(id)=>{ const vals=await openFormModal('Delete this dish from the menu?', [], 'Delete'); if(!vals) return; await api('DELETE','/api/manager/vendors/'+v.id+'/menu',{menu_item_id:id}); renderManager(); };
  window.addCert=async(e,id)=>{ e.preventDefault(); const f=e.target;
    try{ const body={cert_type:f.cert_type.value,certificate_number:f.certificate_number.value,
        issuing_authority:f.issuing_authority.value,certificate_expires_at:f.certificate_expires_at.value,vendor_id:id};
      const file=f.cert_file.files[0];
      if(!file) throw new Error('Upload the authentic food certificate file first.');
      const up=await api('POST','/api/uploads',{kind:'certificate',content_base64:await fileToBase64(file)}); body.file_key=up.key;
      await api('POST','/api/manager/certificates',body); renderManager(); }catch(err){ document.getElementById('certMsg').textContent=' ✗ '+err.message; } };
  window.saveHours=async(e,id)=>{ e.preventDefault(); const f=e.target;
    const hours=[];
    for(let d=0; d<7; d++){ hours.push({day_of_week:d, closed:f['closed_'+d].checked, open_time:f['open_'+d].value, close_time:f['close_'+d].value}); }
    try{ await api('PUT','/api/manager/vendors/'+id+'/hours',{hours}); document.getElementById('hoursMsg').textContent=' ✓ Hours saved.'; renderManager(); }
    catch(err){ document.getElementById('hoursMsg').textContent=' ✗ '+err.message; } };
}
async function renderAdmin(my){ my = my ?? ++renderSeq; adminMy = my;
  if(me&&me.role!=='owner'){ app.innerHTML=wrongRolePanel('Admin dashboard'); return; }
  if(!me || !meServerVerified || !offOnline){ meServerVerified=false; app.innerHTML='<h1>Admin sign-in</h1><div class="panel"><p>This area is for the Zaiqa team only. Managers and staff sign in from their own pages.</p><p><a class="btn" href="#/login">Admin log in</a></p></div>'; return; }
  if(me.role!=='owner'){ app.innerHTML=wrongRolePanel('Admin dashboard'); return; }
  const [lreports, vendors, pays, reqs0, reviews, certs, gallery, users, contacts, plans, locationsJ, auditJ, ordersJ, aiJ] = await Promise.all([
    api('GET','/api/admin/reports'), api('GET','/api/admin/vendors'), api('GET','/api/admin/payments'),
    api('GET','/api/admin/update-requests'), api('GET','/api/admin/reviews'),
    api('GET','/api/admin/certificates'), api('GET','/api/admin/gallery'), api('GET','/api/admin/users'), api('GET','/api/admin/contacts'),
    api('GET','/api/admin/plans'), api('GET','/api/admin/locations').catch(()=>({locations:[]})), api('GET','/api/admin/audit-log').catch(()=>({log:[]})), api('GET','/api/admin/order-intents').catch(()=>({order_intents:[]})), api('GET','/api/admin/ai').catch(()=>null),
  ]).catch(e=>{ paint(my, `<div class="err">${esc(e.message)}</div>`); return []; });
  if(!vendors) return;
  // Vercel API has no admin totals/activity/audit-log endpoints yet:
  // totals + activity are computed here from the real lists above;
  // the audit section says so instead of faking entries.
  vendors.vendors=(vendors.vendors||[]).map(normalizeVendor);
  const reqs={requests:reqs0.update_requests||reqs0.requests||[]};
  const auditLog={log:(auditJ&&auditJ.log)||[]};
  const byDay={};
  for(const r of (reviews.reviews||[])){ const d=String(r.created_at||'').slice(0,10); if(d) byDay[d]=(byDay[d]||0)+1; }
  const activity={activity:Array.from({length:14},(_,i)=>{const dt=new Date(Date.now()-(13-i)*86400000);const d=dt.toISOString().slice(0,10);return{d,n:byDay[d]||0};})};
  const catTotals={};
  for(const v of vendors.vendors) catTotals[v.category]=(catTotals[v.category]||0)+1;
  const rated=vendors.vendors.filter(v=>v.ratings.overall!=null);
  const rep={totals:{
      vendors_total:vendors.vendors.length,
      vendors_approved:vendors.vendors.filter(v=>v.status==='approved').length,
      vendors_pending:vendors.vendors.filter(v=>v.status==='pending'||v.status==='pending_update').length,
      reviews_active:(reviews.reviews||[]).filter(r=>r.status==='active').length,
      payments_approved_total_pkr:(pays.payments||[]).filter(x=>x.status==='approved').reduce((a,x)=>a+Number(x.amount_pkr||0),0),
      listing_reports_pending:(lreports.reports||[]).filter(r=>r.status==='pending').length},
    top_by_rating:rated.slice().sort((a,b)=>b.ratings.overall-a.ratings.overall).slice(0,5)
      .map(v=>({name:v.name,city:v.city,avg_overall:v.ratings.overall,n:v.ratings.count})),
    top_by_review_count:rated.slice().sort((a,b)=>b.ratings.count-a.ratings.count).slice(0,5)
      .map(v=>({name:v.name,city:v.city,avg_overall:v.ratings.overall,n:v.ratings.count})),
    category_totals:Object.entries(catTotals).map(([category,n])=>({category,n})),
    stale_menus:[]};
  adminData={rep, vendors, pays, reqs, reviews, auditLog, certs, gallery, users, contacts, activity, lreports, plans, locationsJ, ordersJ, aiJ};
  paintAdmin();
}

/* v1.4.27 dashboard action sequence: status = badge (never a button),
   primary actions first in fixed order, secondary actions in Manage menu. */
function statusBadge(st){const map={approved:['Approved','ok'],active:['Active','ok'],pending:['Pending','warn'],pending_update:['Update pending','warn'],suspended:['Suspended','bad'],rejected:['Rejected','bad'],delivered:['Delivered','ok'],cancelled:['Cancelled','bad'],published:['Published','ok'],hidden:['Hidden','muted'],sample:['Sample','muted']};const m=map[String(st||'').toLowerCase()]||[String(st||''),'muted'];return `<span class="status-badge sb-${m[1]}">${esc(m[0])}</span>`;}
function paintAdmin(){
  const my=adminMy, d=adminData; if(!d) return;
  const {rep, vendors, pays, reqs, reviews, auditLog, certs, gallery, users, contacts, activity, lreports, plans, locationsJ, ordersJ, aiJ}=d;
  const t=rep.totals;
  const pendingVendors=vendors.vendors.filter(v=>v.status==='pending'||v.status==='pending_update').length;
  const pendingPays=pays.payments.filter(p=>p.status==='pending').length;
  const pendingCerts=certs.certificates.filter(c=>c.status==='pending').length;
  const pendingGallery=gallery.gallery.filter(g=>g.status==='pending').length;
  const pendingReqs=reqs.requests.filter(r=>r.status==='pending').length;
  const pendingReports=(lreports.reports||[]).filter(r=>r.status==='pending').length;
  const pendingApprovals=pendingCerts+pendingGallery+pendingReqs;
  const secs={
  overview:`<div class="cards">
    <div class="card"><div class="num" data-count="${t.vendors_total}">0</div><div class="lbl">Vendors total</div></div>
    <div class="card"><div class="num" data-count="${t.vendors_approved}">0</div><div class="lbl">Approved</div></div>
    <div class="card"><div class="num" data-count="${t.vendors_pending}">0</div><div class="lbl">Pending</div></div>
    <div class="card"><div class="num" data-count="${t.reviews_active}">0</div><div class="lbl">Active reviews</div></div>
    <div class="card"><div class="num" data-count="${t.payments_approved_total_pkr}">0</div><div class="lbl">PKR approved payments</div></div>
  </div>
  <div class="panel"><h3>Recent activity — reviews per day (last 14 days)</h3>${activity.activity.some(a=>a.n)?`<div class="stat-days">${activity.activity.map(a=>`<span class="stat-day"><b>${a.n}</b><small>${esc(a.d.slice(5))}</small></span>`).join('')}</div>`:'<p class="muted">No reviews in the last 14 days. Next: check Approvals for certificates/payments, then Restaurants for pending listings.</p><p><button class="btn" type="button" onclick="dashGo(\'approvals\')">Open approvals</button></p>'}</div>
  <div class="panel"><h3>Top 5 by rating</h3><div class="table-wrap"><table><tr><th>Vendor</th><th>City</th><th>Avg</th><th>Reviews</th></tr>${rep.top_by_rating.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.city)}</td><td>${x.avg_overall}</td><td>${x.n}</td></tr>`).join('')||'<tr><td colspan="4">No rated vendors yet</td></tr>'}</table></div>
  <h3>Top 5 by review count</h3><div class="table-wrap"><table><tr><th>Vendor</th><th>City</th><th>Reviews</th><th>Avg</th></tr>${rep.top_by_review_count.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.city)}</td><td>${x.n}</td><td>${x.avg_overall}</td></tr>`).join('')||'<tr><td colspan="4">None yet</td></tr>'}</table></div>
  <h3>Category totals</h3><p>${rep.category_totals.map(c=>`${esc(c.category)}: ${c.n}`).join(' · ')}</p>
  <p>Listing reports pending: <b>${t.listing_reports_pending||0}</b></p></div>`,
  vendors:`<div class="panel"><h3>Restaurants</h3><p class="muted">Public only when <b>approved</b> with an <b>active plan</b> (sample listings are the labelled exception, ordering off). Normal flow: manager pays, you verify in <b>Payments</b>. Assign plan here only when payment is already verified or complimentary — a reason is required and audited.</p><div class="table-wrap dash-table"><table><thead><tr><th>Restaurant</th><th>City</th><th>Status</th><th>Plan</th><th>Manager</th><th>Actions</th></tr></thead><tbody>${vendors.vendors.map(v=>{const sample=!!(v.is_sample||v.is_demo);
    const primary=(v.status==='pending'||v.status==='pending_update')?`<button class="small primary" onclick="adminVendor(${v.id},'approve')">Approve</button><button class="small ghost" onclick="adminVendorReason(${v.id},'reject')">Reject</button>`
      :v.status==='approved'?`<button class="small danger-ghost" onclick="adminVendorReason(${v.id},'suspend')">Suspend</button>`
      :v.status==='suspended'?`<button class="small primary" onclick="adminVendor(${v.id},'approve')">Unsuspend</button>`
      :v.status==='rejected'?`<button class="small primary" onclick="adminVendor(${v.id},'approve')">Approve</button>`:'';
    const manage=`<button class="manage-item" onclick="adminAssign(${v.id})">Assign manager</button><button class="manage-item" onclick="adminAssignStaff(${v.id})">Assign staff</button>${sample?'':plans.plans.some(p=>Number(p.published))?`<button class="manage-item" onclick="adminAssignPlan(${v.id})">Assign plan</button>`:`<button class="manage-item" disabled title="Publish a plan in the Plans tab first">Assign plan (publish a plan first)</button>`}<button class="manage-item" ${v.halal_verified?'disabled':''} onclick="adminVerifyHalal(${v.id})">${v.halal_verified?'Halal verified ✓':'Verify halal'}</button>${sample?`<button class="manage-item" onclick="adminMarkReal(${v.id})">Mark as real</button>`:''}<button class="manage-item" onclick="adminEmergencyEdit(${v.id})">Rename (emergency)</button>`;
    return `<tr><td><span class="cell-main">${esc(v.name)}</span>${sample?'<br>'+statusBadge('sample'):''}</td><td>${esc(v.city)}</td><td>${statusBadge(v.status)}</td><td>${sample?'<span class="cell-main">No plan needed</span><br><span class="muted">Public exception · ordering off</span>':esc(v.subscription_plan||'No plan')+(v.subscription_expires_at?'<br><span class="muted">until '+esc(v.subscription_expires_at.slice(0,10))+'</span>':'')+(v.subscription_pending_days?'<br><span class="muted">'+v.subscription_pending_days+' paid day(s) banked</span>':'')+'<br><span class="muted">'+(v.is_public?'Public':'Not public')+'</span>'}</td><td>${v.manager_id?('Manager #'+v.manager_id):'<span class="muted">Unassigned</span>'}</td><td class="actions-cell">${actionRow(primary,manage)}</td></tr>`;}).join('')}</tbody></table></div>
  <p class="muted">Rename (emergency) needs a safety reason (5+ characters).</p></div>`,
  managers:`<div class="panel"><h3>Create an account</h3><p class="muted">Create manager, staff or customer accounts with name + email only — no password needed. A setup code is emailed and they set their own password on the Register page. Staff can be assigned to a vendor ID; a manager assigned to a vendor ID becomes its manager.</p>
  <form onsubmit="adminCreateAccount(event)"><div class="row"><div><label>Role</label><select name="role"><option value="manager">Manager</option><option value="staff">Staff</option><option value="customer">Customer</option></select></div>
  <div><label>Name</label><input name="name" required></div><div><label>Email</label><input name="email" type="email" required></div>
  <div><label>Vendor ID (optional)</label><input name="vendor_id" type="number" min="1"></div></div>
  <button class="btn" style="margin-top:10px">Create account</button><span id="cmMsg" class="muted"></span></form></div>
  <div class="panel"><h3>Users</h3><p class="muted">Suspend = deactivate (sign-in blocked, sessions revoked). Delete removes the account; a manager's listings stay, unassigned and offline. Password reset is by the user via Forgot password.</p><label>Search accounts</label><input id="acctSearch" placeholder="name, email or role" oninput="let n=0;document.querySelectorAll('[data-acct]').forEach(el=>{const hit=el.dataset.acct.toLowerCase().includes(this.value.toLowerCase());el.style.display=hit?'':'none';if(hit)n++});document.getElementById('acctCount').textContent=n+' accounts shown';document.getElementById('acctEmpty').hidden=n>0"><p class="muted" id="acctCount" role="status">${(users.users||[]).length} accounts shown</p><p class="muted" id="acctEmpty" ${(users.users||[]).length?'hidden':''}>No accounts match — clear the search, or create an account above. The admin/owner account itself is not listed here.</p>${(users.users||[]).map(u=>`<div class="dash-row" data-acct="${esc(u.name+' '+u.email+' '+u.role)}"><span class="dash-row-main"><span class="cell-main">${esc(u.name)}</span> <span class="muted">#${u.id} · ${esc(u.email||u.phone||'')} · ${esc(u.role)}</span> ${statusBadge(u.status)}</span>${u.role!=='owner'?actionRow(u.status==='suspended'?`<button class="small primary" onclick="adminUser(${u.id},'activate')">Activate</button>`:`<button class="small danger-ghost" onclick="adminUser(${u.id},'suspend')">Suspend</button>`,`<button class="manage-item danger-item" onclick="adminDeleteUser(${u.id})">Delete account</button>`):''}</div>`).join('')}</div>
  <div class="panel"><h3>Clean old test accounts</h3><p class="muted">Deletes only manager/staff/customer accounts that look like test/demo/sample accounts. Listings are kept and unassigned; your admin account is never touched.</p><p class="muted"><b>Test-residue cleanup order:</b> 1) Vendors: suspend TEST listings (test-named ones are already hidden publicly). 2) Plans: unpublish any TEST plan. 3) Orders/Reviews: check TEST orders/reviews and soft-delete test reviews. 4) Here: delete old test accounts. 5) Audit log: confirm the cleanup entries. SAMPLE listings stay labelled with ordering off unless you convert one with Mark as real.</p>
  <button class="btn danger" onclick="adminDeleteTestAccounts()">Delete old test accounts</button><span id="dtMsg" class="muted"></span></div>`,
  plans:`<div class="panel"><h3>Subscription plans — published by you</h3><p class="muted">Only published plans appear on the public Plans &amp; pricing page and can be bought by restaurant managers. Unpublishing a plan stops new sales; payments already submitted for it still work.</p>
  ${plans.plans.map(p=>`<div class="dash-row"><span class="dash-row-main"><span class="cell-main">${esc(p.name)}</span> <span class="muted">#${p.id} · ${p.days} days · PKR ${Number(p.price_pkr).toLocaleString()}${p.description?' · '+esc(p.description):''}</span> ${statusBadge(p.published?'published':'hidden')}</span>${actionRow(`<button class="small ${p.published?'ghost':'primary'}" onclick="adminPlanToggle(${p.id},${p.published?0:1})">${p.published?'Unpublish':'Publish'}</button>`,`<button class="manage-item" onclick="adminPlanEdit(${p.id},${p.days},${p.price_pkr})">Edit plan</button>`)}</div>`).join('')||'<p class="muted">No plans yet.</p>'}
  <form onsubmit="adminCreatePlan(event)"><div class="row"><div><label>New plan name</label><input name="name" required placeholder="e.g. Starter"></div><div><label>Days</label><input name="days" type="number" min="1" max="365" required value="30"></div><div><label>Price (PKR)</label><input name="price_pkr" type="number" min="0" required value="500"></div>
  <div><label>Description (optional)</label><input name="description" placeholder="e.g. For new restaurants"></div>
  <div><label><input type="checkbox" name="published" style="width:auto" checked> Publish now (untick = draft)</label></div></div>
  <button class="btn" style="margin-top:10px">Add plan</button><span id="planMsg" class="muted"></span></form></div>`,
  locations:`<div class="panel"><h3>Locations</h3><p class="muted">These are the cities customers choose at the top of Zaiqa and managers choose for their restaurant. <b>All Pakistan</b> is built in. Add each city's centre latitude/longitude so “Use my location” can detect the nearest city. Unpublish to hide a location without deleting it. A location used by restaurants cannot be deleted — move those restaurants first. Renaming updates its restaurants automatically.</p>
  ${(locationsJ.locations||[]).map(l=>`<p class="loc-admin-row"><span><b>${esc(l.name)}</b> <span class="muted">· ${Number(l.vendor_count||0)} restaurant(s) · order ${Number(l.sort_order||100)} · ${l.published?'Published':'Hidden'} · ${l.latitude!=null?('GPS centre '+Number(l.latitude).toFixed(4)+', '+Number(l.longitude).toFixed(4)):'No GPS centre yet'}</span></span>${actionRow(`<button class="small ${l.published?'ghost':'primary'}" onclick="adminLocationToggle(${l.id},${l.published?0:1})">${l.published?'Unpublish':'Publish'}</button>`,`<button class="manage-item" onclick="adminLocationEdit(${l.id},decodeURIComponent('${encArg(l.name)}'),${Number(l.sort_order||100)},${l.published?1:0},${l.latitude??'null'},${l.longitude??'null'})">Edit location</button><button class="manage-item danger-item" onclick="adminLocationDelete(${l.id},decodeURIComponent('${encArg(l.name)}'))">Delete location</button>`)}</p>`).join('')||'<p class="muted">No locations yet — add your first city below.</p>'}
  <form onsubmit="adminCreateLocation(event)"><div class="row"><div><label>New location (city)</label><input name="name" required maxlength="60" placeholder="e.g. Islamabad"></div><div><label>Order (lower first)</label><input name="sort_order" type="number" min="0" max="100000" value="100"></div>
  <div><label>City centre latitude (optional)</label><input name="latitude" inputmode="decimal" placeholder="e.g. 33.7294"></div>
  <div><label>City centre longitude (optional)</label><input name="longitude" inputmode="decimal" placeholder="e.g. 73.0931"></div>
  <div><label><input type="checkbox" name="published" style="width:auto" checked> Publish now</label></div></div>
  <button class="btn" style="margin-top:10px">Add location</button><span id="locMsg" class="muted"></span></form></div>`,
  payments:`<div class="panel"><h3>Payments — verify before a plan starts</h3><p class="muted">Manual payments only (no card gateway): check the reference/proof against your JazzCash/Easypaisa/bank, then Approve — the plan starts that day if the restaurant is approved; before approval the days are banked and the clock starts on approval. Reject needs a reason the manager can see. A plan payment cannot be approved until the manager's food certificate is verified.</p>${pays.payments.map(p=>`<p data-focus="payment-${p.id}">#${p.id} Manager #${p.manager_id} · Vendor #${p.vendor_id||'—'} — ${esc(p.plan)}${p.plan_days?' ('+p.plan_days+' days)':''} PKR ${Number(p.amount_pkr).toLocaleString()} — ${esc(p.method)} — ref <b>${esc(p.reference_text||'')}</b>${p.note?' — '+esc(p.note):''} — <b>${esc(p.status)}</b> ${p.proof_path?`<a href="/api/uploads?key=${encodeURIComponent(p.proof_path)}" target="_blank" rel="noopener">View proof</a>`:''} ${p.status==='pending'?`<button class="small primary" onclick="adminPay(${p.id},'approve')">${(()=>{const vv=vendors.vendors.find(x=>Number(x.id)===Number(p.vendor_id));return vv&&vv.status==='approved'?'Verify &amp; start plan':'Verify payment (days banked until approval)';})()}</button> <button class="small ghost" onclick="adminPay(${p.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">No payments yet. When a manager pays for a plan and submits the reference/proof, it will appear here for your verification — nothing goes public on payment alone.</p>'}</div>`,
  approvals:`<div class="panel"><h3>Food certificates — verify before plan</h3><p class="muted">Check the file is authentic and matches the number, authority and expiry. Plan purchase/payment approval stays locked until you approve. Files are private (admin + uploading manager); approving shows only a badge publicly.</p>${certs.certificates.map(c=>`<p>#${c.id} <b>${esc(c.vendor_name||('Vendor #'+c.vendor_id))}</b> — ${esc(c.manager_name||('Manager #'+c.manager_id))}${c.manager_email?' ('+esc(c.manager_email)+')':''} — ${esc(c.cert_type)}${c.certificate_number?' '+esc(c.certificate_number):''}${c.issuing_authority?' · '+esc(c.issuing_authority):''}${c.expires_at?' · expires '+esc(String(c.expires_at).slice(0,10)):''} — <b>${esc(c.expired?'expired':c.status)}</b>${c.admin_note?' — '+esc(c.admin_note):''} ${c.file_url?`<a href="${esc(c.file_url)}" target="_blank" rel="noopener">View certificate file</a>`:'<span class="muted">no file</span>'} ${c.status==='pending'?`<button class="small primary" onclick="adminCert(${c.id},'approve')">Verify &amp; approve</button> <button class="small ghost" onclick="adminCert(${c.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">No certificates yet. Manager-submitted certificates will appear here to approve or reject.</p>'}</div>
  <div class="panel"><h3>Gallery images (pending approval)</h3>${gallery.gallery.filter(g=>g.status==='pending').map(g=>`<div class="gallery-fig">${imgTag(g.url,'','Pending gallery photo for vendor '+g.vendor_id)}<p>#${g.id} Vendor #${g.vendor_id} ${esc(g.caption||'')} <button class="small primary" onclick="adminGallery(${g.id},'approve')">Approve</button> <button class="small ghost" onclick="adminGallery(${g.id},'reject')">Reject</button></p></div>`).join('')||'<p class="muted">No pending gallery images. Manager gallery photos wait here before showing publicly.</p>'}</div>
  <div class="panel"><h3>Update requests</h3>${reqs.requests.map(r=>`<p>#${r.id} Vendor #${r.vendor_id} — ${esc(r.status)} — ${esc(r.fields_json)} ${r.status==='pending'?`<button class="small primary" onclick="adminUpd(${r.id},'approve')">Approve</button> <button class="small ghost" onclick="adminUpd(${r.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">No update requests. Name/phone/link changes by managers wait here for approval.</p>'}</div>`,
  reports:`<div class="panel"><h3>Listing reports — wrong info / wrong prices</h3>${lreports.reports.map(r=>`<p>#${r.id} Vendor #${r.vendor_id} — ${esc(r.type)} — ${esc(r.status)} — ${esc(r.message)} ${r.status==='pending'?`<button class="small primary" onclick="adminReport(${r.id},'resolve')">Resolve</button> <button class="small ghost" onclick="adminReport(${r.id},'dismiss')">Dismiss</button>`:''}</p>`).join('')||'<p class="muted">No reports.</p>'}</div>`,
  orders:`<div class="panel"><h3>Order intents (${(ordersJ.order_intents||[]).length})</h3>${(ordersJ.order_intents||[]).map(o=>`<p data-focus="order-${o.id}"><b>ZQ-${o.id}</b> Vendor #${o.vendor_id} — ${esc(o.customer_name)} ${esc(o.customer_phone)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — ${esc(o.payment_method)} — ${esc(statusLabel(o))}<br><span class="muted">${esc(o.delivery_address)}</span></p>`).join('')||'<p class="muted">No orders yet. Customer WhatsApp orders are recorded here; the restaurant updates status (confirmed → preparing → on the way → delivered) from its dashboard.</p>'}</div>`,
  reviews:`<div class="panel"><h3>Reviews — moderation (${reviews.reviews.length})</h3><p class="muted">Reviews come only from delivered orders. Food photos stay hidden until you approve them here.</p>${reviews.reviews.map(r=>`<div data-focus="review-${r.id}" style="border-bottom:1px solid var(--line);padding:8px 0"><p>#${r.id} ${esc(r.vendor_name||('Vendor #'+r.vendor_id))} — ${esc(r.customer_name||('Customer #'+r.customer_id))}${Number(r.verified_order)?' · Verified order':''} — ★ ${r.overall==null?'no rating':esc(r.overall)+'/5'} — ${esc(r.status)}${Number(r.flag_count||r.flag_score||0)?' · '+Number(r.flag_count||r.flag_score)+' report(s)':''} — ${esc(String(r.comment||'').slice(0,160))} ${r.photo_url&&r.photo_status==='pending'?`<br>${imgTag(r.photo_url,'review-photo','Customer food photo awaiting approval')} <button class="small primary" onclick="adminReviewPhoto(${r.id},'photo-approve')">Approve photo</button> <button class="small ghost" onclick="adminReviewPhoto(${r.id},'photo-reject')">Reject photo</button>`:r.photo_status==='approved'?'· Photo approved':r.photo_status==='rejected'?'· Photo rejected':''} ${actionRow('',(r.status!=='active'?`<button class="manage-item" type="button" onclick="adminReview(${r.id},'restore')">Restore (clears reports)</button>`:'')+(r.status!=='deleted'?`<button class="manage-item danger-item" type="button" onclick="adminReview(${r.id},'delete')">Soft-delete review</button>`:''))}</p>${r.manager_reply?`<p class="muted">↩ Restaurant reply: ${esc(r.manager_reply)}</p>`:''}${r.admin_reply?`<p class="muted">↩ Zaiqa reply: ${esc(r.admin_reply)}</p>`:''}<form onsubmit="replyReview(event,${r.id})" style="display:flex;gap:8px;flex-wrap:wrap"><input name="reply" required maxlength="1000" placeholder="Reply as Zaiqa…" aria-label="Reply to this review as Zaiqa" style="flex:1;min-width:200px"><button class="small primary" type="submit">${r.admin_reply?'Update reply':'Reply'}</button></form></div>`).join('')||'<p class="muted">No reviews yet. After a customer order is marked delivered, their review (and any food photo for your approval) will appear here.</p>'}</div>`,
  messages:`<div class="panel"><h3>Contact messages (${(contacts.contacts||[]).length})</h3><p class="muted">Reply opens your email app addressed to the sender. Delete removes the message from Zaiqa after confirmation.</p>${(contacts.contacts||[]).map(c=>`<div class="dash-row" style="align-items:flex-start"><span class="dash-row-main"><span class="cell-main">${esc(c.subject||'No subject')}</span> <span class="muted">from ${esc(c.name)} (${esc(c.email)})${c.created_at?' · '+esc(String(c.created_at).replace('T',' ').slice(0,16)):''}</span><br>${esc(c.message)}</span>${actionRow(`<a class="small primary" href="mailto:${esc(c.email)}?subject=${encodeURIComponent('Re: '+(c.subject||'Your Zaiqa message'))}">Reply by email</a>`,`<button class="manage-item danger-item" type="button" onclick="adminDeleteContact(${c.id})">Delete message</button>`)}</div>`).join('')||'<p class="muted">No contact messages yet. Messages from the Contact page will appear here with Reply and Delete actions.</p>'}</div>`,
  ai:`<div class="panel"><h3>✦ AI risk signals</h3>
  ${aiJ?`<p class="muted">${esc(aiJ.note)} Model: ${esc(aiJ.model.name)} ${esc(aiJ.model.version)} — trained on ${aiJ.training_signals.delivered_orders} delivered order(s), ${aiJ.training_signals.active_reviews} active review(s), ${aiJ.training_signals.opted_in_ai_events} opted-in AI event(s). No fake training claim: scores update as real data grows.</p>
  ${aiJ.risks.length?aiJ.risks.map(r=>`<div class="ai-risk"><p><b>${esc(r.title)}</b> <span class="status-badge ${r.level==='high'?'sb-bad':r.level==='medium'?'sb-warn':'sb-muted'}">${esc(r.level)} · score ${r.score}</span></p>
    <p>${esc(r.evidence)}</p><p class="muted">${esc(r.action)}</p></div>`).join('')
    :'<p class="muted">No fraud or fake-review signals right now. Signals appear here as evidence when patterns look unusual — nothing is auto-punished.</p>'}`
  :'<p class="muted">AI risk signals could not load right now.</p>'}
  </div>`,
  audit:`<div class="panel"><h3>Audit log (${auditLog.log.length})</h3>${auditLog.log.length?auditLog.log.map(a=>`<p>#${a.id} <b>${esc(a.action)}</b> — ${esc(a.actor_role||'system')}${a.actor_id?' #'+a.actor_id:''} — ${esc(a.target_type||'')}${a.target_id?' #'+a.target_id:''} ${a.details?'— '+esc(a.details):''} <span class="muted">${esc(String(a.created_at||'').replace('T',' ').slice(0,19))}</span></p>`).join(''):'<p class="muted">No audit entries yet. Admin actions will appear here.</p>'}</div><div class="panel"><h3>Backup export</h3><p class="muted">Download a JSON backup (no passwords/codes/sessions).</p><p><button class="btn" onclick="adminExport()">Download export</button></p></div>`,
  };
  const items=[['overview','Overview'],['approvals','Approvals',pendingApprovals||null],['vendors','Restaurants',pendingVendors||null],['managers','Accounts'],['plans','Plans'],['payments','Payments',pendingPays||null],['locations','Locations'],['ai','AI risk'],['reports','Reports',pendingReports||null],['orders','Orders'],['reviews','Reviews'],['messages','Messages'],['audit','Audit log']];
  paint(my, dashShell('Admin dashboard', 'Zaiqa team overview — approvals first, then restaurants, accounts, plans and payments.', items, dashAdmin in secs ? dashAdmin : 'overview', 'dashGo', secs[dashAdmin in secs ? dashAdmin : 'overview']));
  animateCounters();
  window.adminVendor=async(id,act)=>{ await api('POST',`/api/admin/vendors/${id}/${act}`,{}); renderAdmin(); };
  window.adminVendorReason=async(id,act)=>{ const noun=act==='reject'?'rejection':act==='suspend'?'suspension':act; const vals=await openFormModal('Reason for '+noun, [{key:'reason', label:'Reason (required)', type:'textarea', required:true}], 'Send'); if(!vals) return; await api('POST',`/api/admin/vendors/${id}/${act}`,{reason:vals.reason}); renderAdmin(); };
  window.adminPay=async(id,act)=>{ const body={}; if(act==='reject'){ const vals=await openFormModal('Reject payment', [{key:'reason', label:'Rejection reason', type:'textarea', required:true}], 'Reject payment'); if(!vals) return; body.reason=vals.reason; } await api('POST',`/api/admin/payments/${id}/${act}`,body); renderAdmin(); };
  window.adminUpd=async(id,act)=>{ const body={}; if(act==='reject'){ const vals=await openFormModal('Reject update request', [{key:'reason', label:'Rejection reason', type:'textarea', required:true}], 'Reject request'); if(!vals) return; body.reason=vals.reason; } await api('POST',`/api/admin/update-requests/${id}/${act}`,body); renderAdmin(); };
  window.adminReport=async(id,act)=>{ await api('POST',`/api/admin/reports/${id}/${act}`,{}); renderAdmin(); };
  window.adminExport=async()=>{ const j=await api('GET','/api/admin/export'); const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'application/json'})); a.download='zaiqa-export.json'; a.click(); };
  window.adminReviewPhoto=async(id,act)=>{ await api('POST',`/api/admin/reviews/${id}/${act}`,{}); renderAdmin(); };
  window.adminReview=async(id,act)=>{ await api('POST',`/api/admin/reviews/${id}/${act}`,{reason:'Moderated from admin panel'}); renderAdmin(); };
  window.adminCert=async(id,act)=>{ const body={}; if(act==='reject'){ const vals=await openFormModal('Reject certificate', [{key:'reason', label:'Rejection reason', type:'textarea', required:true}], 'Reject certificate'); if(!vals) return; body.reason=vals.reason; } await api('POST',`/api/admin/certificates/${id}/${act}`,body); renderAdmin(); };
  window.adminGallery=async(id,act)=>{ await api('POST',`/api/admin/gallery/${id}/${act}`,{}); renderAdmin(); };
  window.adminUser=async(id,act)=>{ await api('POST',`/api/admin/users/${id}/${act}`,{}); renderAdmin(); };
  window.adminDeleteContact=async(id)=>{ const vals=await openFormModal('Delete this contact message?',[{key:'confirm',label:'Type DELETE to confirm',type:'text',required:true}],'Delete message');
    if(!vals)return; if(vals.confirm.trim()!=='DELETE'){alert('Type DELETE to confirm.');return;}
    try{ await api('DELETE','/api/admin/contacts/'+id,{}); renderAdmin(); }catch(e){ alert(e.message); } };
  window.adminVerifyHalal=async(id)=>{ await api('POST',`/api/admin/vendors/${id}/verify-halal`,{}); renderAdmin(); };
  window.adminMarkReal=async(id)=>{ const v=(adminData?.vendors?.vendors||[]).find(x=>Number(x.id)===Number(id))||{};
    const cleanName=String(v.name||'').replace(/^SAMPLE\s*[—-]?\s*/i,'');
    const vals=await openFormModal('Mark as real restaurant', [
      {key:'name', label:'Real restaurant name (no SAMPLE/TEST)', type:'text', required:true, value:cleanName},
      {key:'manager_id', label:'Manager account ID (see Accounts)', type:'text', required:true, value:v.manager_id?String(v.manager_id):'', placeholder:'e.g. 3'},
      {key:'delivery_phone', label:'Real delivery / WhatsApp phone (03xxxxxxxxx)', type:'text', required:true, value:v.delivery_phone||'', placeholder:'03xxxxxxxxx'},
      {key:'reason', label:'How did you verify it is real? (real phone/prices/hours checked)', type:'textarea', required:true}], 'Mark as real');
    if(!vals) return;
    try{ const j=await api('POST',`/api/admin/vendors/${id}/mark-real`,{name:vals.name,manager_id:Number(vals.manager_id),delivery_phone:vals.delivery_phone,reason:vals.reason});
      await renderAdmin(); alert('Marked real: '+j.name+'. '+(j.next_step||'')); }
    catch(e){ alert('Not marked real: '+e.message); } };
  window.adminAssign=async(id)=>{ const vals=await openFormModal('Assign vendor to a manager', [{key:'manager_id', label:'Manager ID (see Accounts)', type:'text', required:true, placeholder:'e.g. 3'}], 'Assign'); if(!vals) return; try{ await api('POST',`/api/admin/vendors/${id}/assign-manager`,{manager_id:Number(vals.manager_id)}); renderAdmin(); }catch(e){ alert(e.message); } };
  window.adminAssignPlan=async(id)=>{ const published=(adminData?.plans?.plans||[]).filter(p=>Number(p.published));
    if(!published.length){ alert('Publish a plan in the Plans tab first.'); return; }
    const vals=await openFormModal('Assign plan directly', [
      {key:'plan_id', label:'Published plan', type:'select', required:true,
        options:published.map(p=>({value:String(p.id),label:p.name+' — '+p.days+' days — PKR '+Number(p.price_pkr).toLocaleString()}))},
      {key:'reason', label:'Reason (required, audited — e.g. payment verified in bank, or complimentary)', type:'textarea', required:true,
        placeholder:'Normal flow is manager pays, then verify in Payments. Use this only when payment is already verified.'}], 'Assign plan');
    if(!vals) return;
    try{ const j=await api('POST',`/api/admin/vendors/${id}/assign-plan`,{plan_id:Number(vals.plan_id),reason:vals.reason});
      await renderAdmin(); alert(j.clock_started?(j.plan+' assigned until '+String(j.subscription_expires_at||'').slice(0,10)+(j.is_public?' — restaurant is public.':' — not public yet.')):(j.plan+' assigned: '+j.subscription_pending_days+' day(s) banked — clock starts when the restaurant is approved.')); }
    catch(e){ alert(e.message); } };
  window.adminAssignStaff=async(id)=>{ const vals=await openFormModal('Assign staff to this restaurant', [{key:'staff_id', label:'Staff ID (see Accounts; blank/0 removes all staff)', type:'text', required:true, placeholder:'e.g. 4'}], 'Assign staff'); if(!vals) return; try{ const sid=Number(vals.staff_id); await api('POST',`/api/admin/vendors/${id}/assign-staff`,{staff_id:sid||null}); renderAdmin(); }catch(e){ alert(e.message); } };
    window.adminEmergencyEdit=async(id)=>{ const vals=await openFormModal('Emergency rename', [{key:'reason', label:'Safety reason (5+ characters, required)', type:'textarea', required:true}, {key:'name', label:'New vendor name', type:'text', required:true}], 'Save edit'); if(!vals) return; if(vals.reason.trim().length<5){ alert('Safety reason must be 5+ characters.'); return; } try{ await api('PATCH','/api/manager/vendors/'+id,{name:vals.name}); renderAdmin(); }catch(e){ alert(e.message); } };
  window.adminCreateAccount=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const j=await api('POST','/api/admin/accounts',{role:f.role.value,name:f.name.value,email:f.email.value,
        vendor_id:f.vendor_id.value?Number(f.vendor_id.value):null});
      f.reset(); await renderAdmin();
      const el=document.getElementById('cmMsg'); if(el) el.textContent=' ✓ '+(j.note||'Account created.'); }
    catch(err){ const el=document.getElementById('cmMsg'); if(el) el.textContent=' ✗ '+err.message; } };
  window.adminDeleteTestAccounts=async()=>{ const vals=await openFormModal('Delete old test accounts',
      [{key:'confirm',label:'Type DELETE TEST ACCOUNTS to confirm',type:'text',required:true}],'Delete test accounts');
    if(!vals) return;
    try{ const j=await api('POST','/api/admin/accounts/delete-test',{confirm:vals.confirm}); await renderAdmin();
      const el=document.getElementById('dtMsg'); if(el) el.textContent=' ✓ Deleted '+j.deleted+' test account(s).'; }
    catch(e){ alert(e.message); } };
  window.adminDeleteUser=async(id)=>{ const vals=await openFormModal('Delete this account permanently?',
      [{key:'reason',label:'Reason (kept in audit log)',type:'textarea'},{key:'confirm',label:'Type DELETE to confirm',type:'text',required:true}],'Delete account');
    if(!vals) return;
    try{ await api('DELETE','/api/admin/users/'+id,{confirm:vals.confirm,reason:vals.reason}); renderAdmin(); }
    catch(e){ alert(e.message); } };
  window.adminCreatePlan=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ await api('POST','/api/admin/plans',{name:f.name.value,days:+f.days.value,price_pkr:+f.price_pkr.value,description:f.description.value,published:f.published.checked});
      f.reset(); await renderAdmin();
      const el=document.getElementById('planMsg'); if(el) el.textContent=' ✓ Plan added and published.'; }
    catch(err){ const el=document.getElementById('planMsg'); if(el) el.textContent=' ✗ '+err.message; } };
  window.adminPlanToggle=async(id,published)=>{ await api('PATCH','/api/admin/plans/'+id,{published:!!published}); renderAdmin(); };
  window.adminPlanEdit=async(id,days,price)=>{ const vals=await openFormModal('Edit plan', [{key:'days', label:'Days (1-365)', type:'text', value:String(days), required:true}, {key:'price_pkr', label:'Price in PKR', type:'text', value:String(price), required:true}], 'Save plan'); if(!vals) return;
    try{ await api('PATCH','/api/admin/plans/'+id,{days:+vals.days,price_pkr:+vals.price_pkr}); renderAdmin(); }
    catch(e){ alert(e.message); } };
  window.adminCreateLocation=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ await api('POST','/api/admin/locations',{name:f.name.value,sort_order:+f.sort_order.value,latitude:f.latitude.value,longitude:f.longitude.value,published:f.published.checked});
      locationsCache=null; await renderAdmin();
      const el=document.getElementById('locMsg'); if(el) el.textContent=' ✓ Location added.'; }
    catch(err){ const el=document.getElementById('locMsg'); if(el) el.textContent=' ✗ '+err.message; } };
  window.adminLocationToggle=async(id,published)=>{ try{ await api('PATCH','/api/admin/locations/'+id,{published:!!published}); locationsCache=null; renderAdmin(); }catch(e){ alert(e.message); } };
  window.adminLocationEdit=async(id,name,sortOrder,published,latitude,longitude)=>{ const vals=await openFormModal('Edit location',
      [{key:'name',label:'Location (city)',type:'text',value:name,required:true},
       {key:'sort_order',label:'Order (lower first)',type:'text',value:String(sortOrder),required:true},
       {key:'latitude',label:'City centre latitude (blank = no GPS centre)',type:'text',value:latitude==null?'':String(latitude)},
       {key:'longitude',label:'City centre longitude',type:'text',value:longitude==null?'':String(longitude)}],'Save location');
    if(!vals) return;
    try{ const j=await api('PATCH','/api/admin/locations/'+id,{name:vals.name,sort_order:+vals.sort_order,latitude:vals.latitude,longitude:vals.longitude});
      locationsCache=null; await renderAdmin();
      if(j.vendors_updated) alert('Location renamed — '+j.vendors_updated+' restaurant(s) updated.'); }
    catch(e){ alert(e.message); } };
  window.adminLocationDelete=async(id,name)=>{ const vals=await openFormModal('Delete location?',
      [{key:'confirm',label:'Type DELETE to remove '+name,type:'text',required:true}],'Delete location');
    if(!vals) return; if(vals.confirm.trim()!=='DELETE'){ alert('Type DELETE to confirm.'); return; }
    try{ await api('DELETE','/api/admin/locations/'+id,{}); locationsCache=null; renderAdmin(); }
    catch(e){ alert(e.message); } };
}
window.addEventListener('hashchange', render);
paintLocation();
render();
