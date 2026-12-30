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
try{ state.city = localStorage.getItem('zaiqa-city')||''; }catch(e){}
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
const prefs={theme:'system',language:'en',location:true,notifications:true};
try{ prefs.theme=localStorage.getItem('zaiqa-theme')||'system';
  prefs.language=localStorage.getItem('zaiqa-language')||'en';
  prefs.location=localStorage.getItem('zaiqa-location')!=='off';
  prefs.notifications=localStorage.getItem('zaiqa-notifications')!=='off'; }catch(e){}
function applyTheme(){ const dark=prefs.theme==='dark'||(prefs.theme==='system'&&window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.documentElement.dataset.themePref=prefs.theme;
  const m=document.querySelector('meta[name="theme-color"]'); if(m)m.setAttribute('content',dark?'#12251a':'#2e7d32'); }
if(window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{ if(prefs.theme==='system')applyTheme(); });
const NAV_UR={home:'ہوم',saved:'محفوظ',cart:'کارٹ',track:'آرڈر ٹریک کریں',login:'لاگ ان',register:'رجسٹر',profile:'پروفائل',offers:'پلان اور قیمتیں',download:'ایپ انسٹال کریں'};
const NAV_EN={home:'Home',saved:'Saved',cart:'Cart',track:'Track order',login:'Login',register:'Register',profile:'Profile',offers:'Plans & pricing',download:'Download app'};
function applyLanguage(){ const ur=prefs.language==='ur';
  document.documentElement.lang=ur?'ur':'en'; document.documentElement.dir=ur?'rtl':'ltr';
  document.querySelectorAll('[data-bnav]').forEach(a=>{ const k=a.dataset.bnav; const dict=ur?NAV_UR:NAV_EN; if(!dict[k])return;
    const lbl=a.querySelector('[data-bnav-label]')||a.querySelector('span:last-child'); if(!lbl)return;
    lbl.innerHTML=dict[k]+(k==='cart'?'<span class="cart-count"></span>':''); });
  updateCartNav(); }
function applyPrefs(){ applyTheme(); applyLanguage();
  if(!prefs.location&&state.city){ state.city=''; try{localStorage.removeItem('zaiqa-city');}catch(e){}
    const ct=document.getElementById('deliverCityText'); if(ct)ct.textContent='All Pakistan'; } }
function savePrefsLocal(){ try{ localStorage.setItem('zaiqa-theme',prefs.theme);
  localStorage.setItem('zaiqa-language',prefs.language);
  localStorage.setItem('zaiqa-location',prefs.location?'on':'off');
  localStorage.setItem('zaiqa-notifications',prefs.notifications?'on':'off'); }catch(e){} }
function syncPrefsFromUser(){ if(!me)return;
  if(me.theme_preference)prefs.theme=me.theme_preference;
  if(me.language_preference)prefs.language=me.language_preference;
  if(me.location_enabled!==undefined)prefs.location=!!me.location_enabled;
  if(me.notifications_enabled!==undefined)prefs.notifications=!!me.notifications_enabled;
  savePrefsLocal(); applyPrefs(); }
applyPrefs();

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
function vendorVisual(v, cls){
  const photo=safeImgSrc(v.primary_image_url)||safeImgSrc(v.banner_url);
  if(photo) return imgTag(photo, cls||'vimg', v.name+' — restaurant photo');
  if(v.is_sample){
    // Decent front-page picture, honestly labelled: a generic category
    // food photo, never claimed as this (sample) restaurant's own.
    const art=CAT_HERO[v.category]||FALLBACK_IMG;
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
    const exempt = ['/api/auth/login','/api/auth/register-customer','/api/auth/register-manager','/api/auth/verify','/api/auth/request-code','/api/auth/login-verify','/api/auth/manager-setup','/api/auth/forgot-password','/api/auth/reset-password','/api/auth/admin-setup'].includes(path);
    if(!exempt){ if(!csrfToken) await getCsrf(); opts.headers['X-CSRF-Token']=csrfToken; }
    if(body!==undefined) opts.body = JSON.stringify(body);
  }
  const r = await fetch(path, opts);
  const j = await r.json().catch(()=>({error:'Bad response'}));
  if(!r.ok) throw new Error(j.error || ('Request failed ('+r.status+')'));
  return j;
}
async function refreshMe(){
  try{ const j = await fetch('/api/auth/me',{credentials:'include'}).then(r=>r.json()); me=j.user; csrfToken=j.csrf_token||null; }catch(e){ me=null; }
  syncPrefsFromUser();
  const av = document.getElementById('avatarBox');
  if(av) av.textContent = me ? (me.name||'Z').trim()[0].toUpperCase() : 'Z';
  updateBellDot();
  if (me && me.role === 'customer') { try { const j = await fetch('/api/saved', {credentials:'include'}).then(r=>r.json()); savedIds = new Set((j.vendors||[]).map(v=>v.id)); } catch(e){ savedIds = new Set(); } }
  else savedIds = new Set();
}
async function updateBellDot(){
  const dot = document.getElementById('bellDot');
  if(!dot) return;
  dot.hidden = true;
  if(!me) return;
  try{
    const j = await api('GET','/api/notifications');
    if((j.unread||0) > 0) dot.hidden = false;
  }catch(e){ /* bell dot is best-effort only */ }
}
document.getElementById('bellBtn').onclick = ()=>{
  location.hash = me ? '#/account' : '#/login';
};
async function logout(){ try{ await api('POST','/api/auth/logout',{}); }catch(e){} me=null; csrfToken=null; savedIds=new Set(); location.hash='#/'; render(); }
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
    t.setAttribute('role','status'); t.setAttribute('aria-live','polite'); document.body.appendChild(t); }
  t.innerHTML='<span>'+esc(msg)+'</span><button type="button" class="toast-close" aria-label="Dismiss message" onclick="dismissToast()">×</button>';
  t.classList.add('show'); toastShownAt=Date.now();
  if(toastTimer) clearTimeout(toastTimer);
  toastTimer=setTimeout(dismissToast,6000);
}
// Route change dismisses a stale toast, but not one just shown to
// explain the navigation itself (e.g. Save -> Login).
window.addEventListener('hashchange',()=>{ if(Date.now()-toastShownAt>1200) dismissToast(); });
const app=document.getElementById('app');
// Render generation: a slow page must never paint over a newer one.
// render() bumps renderSeq on every navigation; each async page checks
// its token right before writing #app and bails if a newer render began.
let renderSeq = 0;
function paint(my, html){ if (my !== renderSeq) return; app.innerHTML = html;
  const tab=app.querySelector('.dash-side button.active');
  if(tab) requestAnimationFrame(()=>tab.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'})); }

function setActiveNav(){
  const hash=(location.hash.replace(/^#\//,'')||'').split('/')[0];
  const map={'':'home','vendor':'home','offers':'offers','manager':'manager','staff':'manager','admin':'manager','admin-setup':'manager','account':'profile','login':'login','register':'register','forgot-password':'profile','reset-password':'profile','saved':'saved','cart':'cart','track':'track'};
  const active=map[hash]||'';
  document.querySelectorAll('[data-bnav]').forEach(a=>{ const on=a.dataset.bnav===active; a.classList.toggle('active',on); if(on)a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
}

// SEO: per-route document title + meta description (hash SPA, so this
// helps shares/history/assistive tech; canonical stays the home URL).
function setSeo(title, desc){
  document.title = title;
  const m=document.querySelector('meta[name="description"]');
  if(m && desc) m.setAttribute('content', desc);
}
const SEO_TITLES={'':'Zaiqa — Taste Pakistan | Restaurants, Karahi, BBQ & Sweets Directory',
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
      if(/confirm/i.test(inp.name||'')){ const form=inp.form; const first=form&&[...form.querySelectorAll('input')].find(x=>x!==inp&&/password/i.test(x.name||''));
        hint.textContent=!v?'Type the same password again.':(first&&v===first.value?'✓ Passwords match.':'Passwords do not match yet.'); return; }
      if(min) hint.textContent=v.length>=min?'✓ Length is OK ('+v.length+' characters).':'Use at least '+min+' characters ('+v.length+'/'+min+').';
      else hint.textContent='Tap Show to check what you typed.'; };
    inp.addEventListener('input',update); update(); wrap.after(hint);
  });
}
new MutationObserver(()=>enhancePasswordFields(document)).observe(document.body,{childList:true,subtree:true});
async function render(){
  const my = ++renderSeq;
  // Clear the old page at once: without this, the previous page stays
  // visible while refreshMe() + the new page's fetches are still running
  // (seen as a stale-render flash when tapping Home from another page).
  // A short loading line keeps the area from collapsing empty meanwhile.
  app.innerHTML='<div class="loading-box" role="status" aria-live="polite" aria-busy="true"><span class="spinner" aria-hidden="true"></span>Loading…</div>';
  // Hide the home hero at once too — it lives outside #app, so clearing
  // #app alone left the old hero visible on the new route (vendor direction).
  const hero0=document.getElementById('homeHero');
  const hash0=location.hash.replace(/^#\//,'')||'';
  if(hero0) hero0.hidden = !(hash0==='' );
  const float0=document.getElementById('floatOrder');
  if(float0 && hash0!=='') float0.hidden = true;
  setActiveNav();
  // Title first: never leave the previous route's title during refreshMe().
  setSeo(SEO_TITLES[hash0.split('/')[0]]||'Zaiqa — Taste Pakistan');
  syncHeaderHeight(); await refreshMe();
  if (my !== renderSeq) return;
  // Public/customer UI is simple: guests see Login/Register only.
  // Admin/Manager/Staff dashboard links NEVER appear in header/bottom
  // nav or footer — the matching dashboard link lives inside Profile.
  document.querySelectorAll('[data-guest-only]').forEach(n=>n.style.display=me?'none':'');
  document.querySelectorAll('[data-user-only]').forEach(n=>n.style.display=me?'':'none');
  applyLanguage();
  document.querySelectorAll('[data-bnav="saved"]').forEach(n=>n.style.display=(!me||me.role==='customer')?'':'none');
  // Cart + Track order are for the public / customers; keep them visible
  // in header + bottom nav for those users, hidden for team roles.
  document.querySelectorAll('[data-bnav="cart"],[data-bnav="track"]').forEach(n=>n.style.display=(!me||me.role==='customer')?'':'none');
  updateCartNav();
  setActiveNav(); syncHeaderHeight();
  const hash=location.hash.replace(/^#\//,'')||'';
  const [route, param] = hash.split('/');
  // A search belongs to the home page: entering a vendor page drops it,
  // so a stale query can never override the vendor route.
  if(route==='vendor'){ state.q=''; const s=document.getElementById('topSearch'); if(s) s.value=''; }
  try{
    if(route==='' ) return await renderHome(my);
    if(route==='vendor') return await renderVendor(param, my);
    if(route==='offers') return await renderOffers(my);
    if(route==='download') return renderDownload();
    if(route==='saved') return await renderSaved(my);
    if(route==='about') return renderStatic('About Zaiqa','<p>Zaiqa helps you find restaurants, karahi houses, BBQ spots and sweet shops across Pakistan — menus, prices, opening hours and halal status in one place.</p><p>Listings marked <b>Sample</b> are examples only, not real restaurants, and cannot take orders. Real listings are reviewed by the Zaiqa team before they appear.</p><p>Own a food business? <a href="#/register">Register — “I own a restaurant”</a>, then follow the steps in your Profile.</p>');
    if(route==='contact') return renderContact();
    if(route==='privacy') return renderPrivacy();
    if(route==='terms') return renderTerms();
    if(route==='login') return renderLogin();
    if(route==='register') return renderRegister();
    if(route==='forgot-password') return renderForgot();
    if(route==='reset-password') return renderReset();
    if(route==='manager') return await renderManager(my);
    if(route==='staff') return renderStaff();
    if(route==='admin') return await renderAdmin(my);
    if(route==='admin-setup') return renderAdminSetup();
    if(route==='account') return renderAccount();
    if(route==='track') return renderTrack();
    if(route==='cart') return await renderCartPage(my);
    app.innerHTML='<p>Page not found. <a href="#/">Back to directory</a></p>';
  }catch(e){ paint(my, `<div class="err">${esc(e.message)}</div>`); }
}
async function loadVendors(over){
  const o=Object.assign({},state,over||{});
  const params=new URLSearchParams();
  if(o.cat) params.set('category',o.cat);
  if(o.city) params.set('city',o.city);
  if(o.q) params.set('q',o.q);
  const r=await fetch('/api/vendors?'+params.toString());
  const j=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(j.error||'Could not load restaurants. Check your connection and try again.');
  const list=(j.vendors||[]).map(normalizeVendor); if(!over) vendorsCache=list; return list;
}
window.scrollToVendors=()=>{ const el=document.getElementById('vendorsGrid'); if(el) el.scrollIntoView({behavior:'smooth'}); };
window.focusSearch=()=>{ const el=document.getElementById('topSearch'); if(el){ el.focus(); el.scrollIntoView({behavior:'smooth',block:'center'}); } return false; };
function goHome(){ if((location.hash.replace(/^#\//,'')||'')===''){ renderHome(); } else { location.hash='#/'; } }
// Clearing search/filters keeps the chosen city: city is a location
// preference, not part of the search the user is clearing.
window.clearSearch=()=>{ state.q=''; const s=document.getElementById('topSearch'); if(s)s.value=''; goHome(); };
window.clearFilters=()=>{ state.q=''; state.cat=''; state.openOnly=false; state.sort='';
  const s=document.getElementById('topSearch'); if(s) s.value='';
  goHome(); };
window.applyFilters=()=>{ const s=document.getElementById('topSearch'); state.q=s?s.value.trim():''; if(s)s.setAttribute('aria-busy','true'); scrollToResults=true;
  // Search results live on the home page: from any other page, go home
  // through the route instead of painting home content under a vendor URL
  // (which also left the page stuck when the URL never changed).
  if((location.hash.replace(/^#\//,'')||'')===''){ renderHome(); } else { location.hash='#/'; } };
document.getElementById('topSearch').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); applyFilters(); } });
async function buildCityMenu(){
  const menu=document.getElementById('cityMenu'); if(!menu) return;
  menu.innerHTML='<button type="button" onclick="setCity(\'\')">All Pakistan</button>';
  try{
    const j=await fetch('/api/vendors').then(r=>r.json());
    allVendorsCache=(j.vendors||[]).map(normalizeVendor);
    const cities=[...new Set(allVendorsCache.map(v=>v.city).filter(Boolean))].sort();
    menu.innerHTML='<button type="button" onclick="setCity(\'\')">All Pakistan</button>'
      +cities.map(c=>`<button type="button" onclick="setCity(decodeURIComponent('${encodeURIComponent(c)}'))">${esc(c)}</button>`).join('')
      +(cities.length?'<div class="city-note">More cities coming soon.</div>':'<button type="button" disabled>No city listings yet</button>');
  }catch(e){ /* All Pakistan stays available */ }
}
document.getElementById('deliverCityBtn').onclick=(e)=>{
  e.stopPropagation();
  const menu0=document.getElementById('cityMenu');
  if(!prefs.location){ menu0.innerHTML='<div class="city-note">Location is off, so Zaiqa shows All Pakistan and does not use your city. Turn it on in '+(me?'<a href="#/account">Profile → Settings</a>':'<a href="#/login">Login</a> → Profile → Settings')+'. Zaiqa never uses GPS.</div>'; menu0.hidden=!menu0.hidden; return; }
  buildCityMenu();
  const menu=document.getElementById('cityMenu');
  menu.hidden=!menu.hidden;
};
document.addEventListener('click',e=>{
  const menu=document.getElementById('cityMenu');
  if(menu && !menu.hidden && !e.target.closest('#cityMenu') && !e.target.closest('#deliverCityBtn')) menu.hidden=true;
});
window.setCity=(city)=>{ if(!prefs.location){ state.city=''; return; }
  state.city=city||'';
  try{ if(state.city) localStorage.setItem('zaiqa-city',state.city); else localStorage.removeItem('zaiqa-city'); }catch(e){}
  document.getElementById('deliverCityText').textContent = state.city||'All Pakistan';
  const menu=document.getElementById('cityMenu'); if(menu) menu.hidden=true;
  goHome();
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
  return `<div class="vendor">${planBadge}<a href="#/vendor/${v.id}">${vendorVisual(v,'vimg')}</a><div class="vbody">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><h3 style="margin:0"><a href="#/vendor/${v.id}">${esc(v.name)}</a></h3>
    <button class="heart-btn${saved?' saved':''}" type="button" data-save-id="${v.id}" onclick="toggleSave(${v.id}, event)" title="${saved?'Saved — tap to remove':'Save this place'}" aria-pressed="${saved}" aria-label="${saved?'Remove':'Save'} ${esc(v.name)}">${saved?'♥':'♡'}</button></div>
    <div><span class="badge">${esc(v.category)}</span><span class="badge">${esc(v.city)}</span>${v.delivery_enabled?'<span class="badge">Delivery</span>':''}${halalBadge(v)}</div>
    <p class="vmeta">${ratingsLine(v)}</p>
    <p class="vmeta">${openLine}</p>
    ${dishLine||''}
    <p class="vdesc">${esc((v.description||'').slice(0,110))}</p>
    <p><span class="price">${esc(priceText||'Prices on menu page')}</span> <span class="muted">· ${del}</span></p></div></div>`;
}

function dealCard(plan, price, days, tagline, description, cta){
  const action=cta||{href:'#/register',label:'Register restaurant'};
  return `<div class="deal-card"><img src="${esc(DEAL_PHOTOS[plan]||FALLBACK_IMG)}" alt="${esc(plan)} plan food photo" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">
    <div class="deal-body"><h3>${esc(tagline)}</h3><p>${esc(plan)} plan · ${days} days · PKR ${Number(price).toLocaleString()}</p><p class="muted">≈ PKR ${Math.round(Number(price)*365/Math.max(1,Number(days)||30)).toLocaleString()} per year if renewed all year · ≈ PKR ${Math.round(Number(price)*30/Math.max(1,Number(days)||30)).toLocaleString()} per month</p>
    ${description?`<p>${esc(description)}</p>`:''}
    <div class="deal-row"><span style="font-weight:700">${esc(plan)}</span><a class="claim-btn" href="${esc(action.href)}">${esc(action.label)}</a></div></div></div>`;
}

let deferredInstall=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;document.querySelectorAll('[data-install-btn]').forEach(b=>b.disabled=false);});
window.addEventListener('appinstalled',()=>{deferredInstall=null;showToast('Zaiqa installed ✓ Open it from your home screen or desktop.');});
window.installZaiqa=async()=>{ if(window.matchMedia&&matchMedia('(display-mode: standalone)').matches){showToast('Zaiqa is already installed on this device ✓');return;}
 if(deferredInstall){deferredInstall.prompt();const c=await deferredInstall.userChoice.catch(()=>null);deferredInstall=null;if(c&&c.outcome==='accepted')showToast('Installing Zaiqa…');else showToast('Install cancelled — you can install any time from Download / Install app.');return;}
 const ua=navigator.userAgent||''; const ios=/iphone|ipad|ipod/i.test(ua);
 showToast(ios?'iPhone/iPad: tap Share, then “Add to Home Screen”.':'Use your browser menu: “Install Zaiqa” / “Add to Home Screen” / “Install app”.'); location.hash='#/download'; };
function downloadPanel(){return `<div class="panel"><h3>Download / Install Zaiqa</h3>
<p class="muted">Install Zaiqa Pakistan as an app on <b>PC / Windows / Mac</b>, <b>Android</b> or <b>iPhone</b>. It is a free web app (PWA) from this website — no app-store account needed, and updates arrive here automatically.</p>
<p><button class="btn" type="button" data-install-btn onclick="installZaiqa()">⬇ Install Zaiqa app</button> <a class="btn" href="#/download" style="background:var(--card);color:var(--green-dark);border:2px solid var(--green)">How to install</a></p>
<p class="muted" style="font-size:13px">PC/Chrome/Edge: install icon in the address bar or menu → Install Zaiqa. Android Chrome: menu → Install app / Add to Home screen. iPhone Safari: Share → Add to Home Screen.</p></div>`;}
function renderDownload(){paint(renderSeq,`<h1>Download Zaiqa Pakistan</h1>${downloadPanel()}
<div class="panel"><h3>PC / Windows / Mac</h3><p>Open this site in Chrome or Edge, click the <b>install icon</b> in the address bar (or menu → <b>Install Zaiqa</b> / Apps → Install this site as an app). Zaiqa then opens in its own window with a desktop/start-menu icon.</p></div>
<div class="panel"><h3>Android</h3><p>Open in Chrome, tap <b>Install Zaiqa app</b> above, or menu ⋮ → <b>Install app</b> / Add to Home screen.</p></div>
<div class="panel"><h3>iPhone / iPad</h3><p>Open in Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>. Apple does not allow a one-tap install button on websites, so this is the real iPhone way.</p></div>
<p class="muted">Zaiqa Pakistan — food ordering & restaurant directory by Muhammad Hashir. Sample listings are examples only and cannot take orders.</p>`);}
let homeSeq=0;
async function renderHome(my){ my = my ?? ++renderSeq;
  const seq=++homeSeq;
  // Replace stale results at once with a loading state: searching,
  // clearing, sorting or changing city must never leave the previous
  // result set on screen looking like the new answer.
  paint(my, `<div class="loading-box" role="status" aria-live="polite" aria-busy="true"><span class="spinner" aria-hidden="true"></span>${state.q?('Searching for “'+esc(state.q)+'”'+(state.city?(' in '+esc(state.city)):'')+'…'):'Loading places…'}</div>`);
  const cats=await fetch('/api/categories'+(state.city?('?city='+encodeURIComponent(state.city)):'')).then(r=>r.json()).catch(()=>({categories:[]}));
  if(seq!==homeSeq||my!==renderSeq) return;
  const list=await loadVendors();
  if(seq!==homeSeq||my!==renderSeq) return;
  const sBusy=document.getElementById('topSearch'); if(sBusy)sBusy.removeAttribute('aria-busy');
  if(!state.cat&&!state.city&&!state.q) allVendorsCache=list;
  const q = state.q.toLowerCase();
  const priceTextOf=(v)=>v.price_from_pkr==null?'Prices on menu page'
    :(v.price_from_pkr===v.price_to_pkr?('PKR '+v.price_from_pkr):('PKR '+v.price_from_pkr+' – '+v.price_to_pkr));
  let shown = list.map(v=>({v, d:{priceText:priceTextOf(v), dishes:(v.matched_dishes||[]).map(m=>({name:m.name,price:m.price_pkr}))}}));
  if(state.openOnly) shown = shown.filter(({v})=>v.open_now);
  const sort=state.sort;
  if(sort==='rating') shown.sort((a,b)=>(b.v.ratings.overall??-1)-(a.v.ratings.overall??-1));
  else if(sort==='reviews') shown.sort((a,b)=>b.v.ratings.count-a.v.ratings.count);
  else if(sort==='name') shown.sort((a,b)=>a.v.name.localeCompare(b.v.name));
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
        crossCity=`<div class="panel cross-city"><p>No matches in <b>${esc(state.city)}</b>, but ${others.length} place${others.length===1?'':'s'} match${others.length===1?'es':''} elsewhere — most in <b>${esc(best[0])}</b> (${best[1]}).</p><p><button class="btn" type="button" onclick="setCity(decodeURIComponent('${encodeURIComponent(best[0])}'))">Show ${esc(best[0])}</button> <button class="btn" type="button" style="background:var(--card);color:var(--green-dark);border:2px solid var(--green)" onclick="setCity('')">Search all Pakistan</button></p></div>`; }
    }catch(e){}
  }
  const cards = shown.map(({v,d})=>{
    let dishLine='';
    if(q){ const hit=d.dishes.find(di=>di.name.toLowerCase().includes(q)); if(hit) dishLine=`<p class="dish-match">Serves: ${esc(hit.name)} — PKR ${hit.price}</p>`; }
    return vendorCard(v, d.priceText, dishLine);
  });
  const fast = shown.filter(({v})=>v.delivery_enabled);
  const fastCards = fast.slice(0,8).map(({v,d})=>vendorCard(v, d.priceText, ''));
  // Hide categories with no listed places (in the selected city) so a
  // tap never lands on zero results; show the honest count on the
  // rest. The active category stays visible even at 0 so it can be
  // cleared. Older API without counts: show all, no counts claimed.
  const catCounts=(cats&&cats.counts&&typeof cats.counts==='object')?cats.counts:null;
  const catCountOf=c=>c===''?Number(cats.total):Number(catCounts[c]);
  const catList=['', ...(cats.categories||[])].filter(c=>
    !catCounts || c==='' || c===state.cat || catCountOf(c)>0);
  const catRow = catList.map(c=>{
    const photo=CAT_PHOTOS[c]||CAT_PHOTOS['All'];
    const n=catCounts?catCountOf(c):null;
    const countHtml=n===null?'':`<span class="cat-count">${n} place${n===1?'':'s'}</span>`;
    const aria=(c===''?'All categories':c)+(n===null?'':(', '+n+' place'+(n===1?'':'s')));
    return `<button type="button" class="cat-item${state.cat===c?' active':''}" aria-pressed="${state.cat===c}" aria-label="${esc(aria)}" onclick="setCategory(decodeURIComponent('${encodeURIComponent(c)}'))"><img class="cat-img" src="${esc(photo)}" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'"><span>${c===''?'All':esc(c)}</span>${countHtml}</button>`;
  }).join('');
  // Plans & pricing is public (#/offers); home only links to it.
  paint(my, `
  <div class="section-head"><h2>Categories</h2><button class="see-all" type="button" onclick="setCategory('')">See All</button></div>
  <div class="cat-row">${catRow}</div>
  ${fast.length?`<div class="section-head"><h2>Delivery available</h2></div><div class="hscroll">${fastCards.join('')}</div>`:''}
  <div class="section-head" id="vendorsGrid"><h2>Restaurants</h2><span class="muted" id="resultCount">${shown.length} result${shown.length===1?'':'s'}${state.q?(' for “'+esc(state.q)+'”'):''}${state.city?(' in '+esc(state.city)):''}${hasFilters?' · filters on':''}</span>${state.q?'<button class="small ghost" type="button" title="Remove only the search text; city and filters stay" onclick="clearSearch()">Clear search</button>':''}${hasFilters?'<button class="small ghost" type="button" title="Remove category, open-now and sort; your city stays" onclick="clearFilters()">Clear filters</button>':''}${state.city?'<button class="small ghost" type="button" title="Show every city" onclick="setCity(\'\')">All Pakistan</button>':''}
    <span style="display:flex;gap:8px;align-items:center"><button class="small${state.openOnly?'':' ghost'}" type="button" aria-pressed="${state.openOnly}" onclick="toggleOpenOnly()">${state.openOnly?'● Open now only':'Open now only'}</button>
    <select id="sortSel" style="width:auto" onchange="setSort(this.value)">
      <option value="">Sort: Featured</option>
      <option value="rating"${sort==='rating'?' selected':''}>Top rated</option>
      <option value="reviews"${sort==='reviews'?' selected':''}>Most reviewed</option>
      <option value="name"${sort==='name'?' selected':''}>Name A–Z</option>
    </select></span></div>
  ${crossCity}
  <div class="grid${cards.length===1?' grid-single':''}">${cards.length?cards.join(''):`<div class="panel"><p class="muted">No restaurants match${state.q?(' “'+esc(state.q)+'”'):''}${state.city?(' in '+esc(state.city)):''} yet.</p><p>${state.q?'<button class="small ghost" type="button" onclick="clearSearch()">Clear search</button> ':''}${hasFilters?'<button class="small ghost" type="button" onclick="clearFilters()">Clear filters</button> ':''}${state.city?'<button class="small ghost" type="button" onclick="setCity(\'\')">Search all Pakistan</button>':''}</p></div>`}</div>
  <div class="panel"><h3>Own a restaurant?</h3><p class="muted">See live <a href="#/offers">Plans &amp; pricing</a> — register as “I own a restaurant”, choose a plan, and go public after approval.</p><p><a class="btn" href="#/offers">Plans &amp; pricing</a></p></div>
  ${downloadPanel()}
  <div class="panel"><h3>Stay in the loop</h3><p class="muted">New restaurants and food updates, now and then.</p><form onsubmit="subscribe(event)"><label>Email</label><input name="email" type="email" required placeholder="you@example.com"><button class="btn" style="margin-top:10px">Subscribe</button><span id="nlMsg" class="muted"></span></form>
  <p class="muted" style="font-size:13px">No spam. <a href="#" onclick="unsubscribe(event)">Unsubscribe</a> any time with the same email.</p></div>`);
  if(scrollToResults){ scrollToResults=false; const el=document.getElementById('vendorsGrid'); if(el) el.scrollIntoView({behavior:'smooth',block:'start'}); }
}

window.setSort=(val)=>{ state.sort=val||''; renderHome(); };
window.toggleOpenOnly=()=>{ state.openOnly=!state.openOnly; renderHome(); };
window.toggleSave=async(id, ev)=>{
  if(ev) ev.preventDefault();
  // Clear message, not a silent bounce: say why login is needed. The
  // toast survives the hash change, so it is readable on Login too.
  if(!me){ showToast('Log in as a customer to save places — saved places stay in your account.'); location.hash='#/login'; return; }
  if(me.role!=='customer'){
    const role=me.role==='owner'?'admin':me.role;
    showToast('You are signed in as '+role+' — saving places is for customer accounts. Sign out and log in as a customer to save.');
    return;
  }
  try{
    if(savedIds.has(id)){ await api('DELETE','/api/saved',{vendor_id:id}); savedIds.delete(id); }
    else { await api('POST','/api/saved',{vendor_id:id}); savedIds.add(id); }
    const on=savedIds.has(id);
    document.querySelectorAll('[data-save-id="'+id+'"]').forEach(b=>{
      b.classList.toggle('saved',on); b.textContent=on?'♥':'♡';
      b.setAttribute('aria-pressed',String(on));
      b.title=on?'Saved — tap to remove':'Save this place'; });
    showToast(on?'Saved to your places ♥':'Removed from saved places');
    if((location.hash.replace(/^#\//,'')||'')==='saved') render();
  }catch(e){ showToast(e.message); }
};
window.cartAdd=async(id, delta)=>{
  const item=(window.__menu||[]).find(m=>m.id===id); if(!item) return;
  if(delta>0 && window.__vendor && window.__vendor.is_sample){ alert('Sample listing — ordering is off, so dishes cannot be added to the cart.'); return; }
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
  if(delta>0 && !item.available){ alert('This dish is currently unavailable.'); return; }
  cart[id]=Math.min(20,Math.max(0,(cart[id]||0)+delta));
  if(cart[id]===0) delete cart[id];
  const el=document.getElementById('qty-'+id); if(el) el.textContent=cart[id]||0;
  saveCart(); renderCartBar();
};
window.cartRemove=(id)=>{ delete cart[id]; saveCart(); const el=document.getElementById('qty-'+id); if(el) el.textContent='0'; renderCartBar(); };
window.cartClear=()=>{ for(const k of Object.keys(cart)) delete cart[k]; if(window.__vendor){ cartVendorId=window.__vendor.id; cartVendorName=window.__vendor.name||''; } saveCart(); document.querySelectorAll('[id^="qty-"]').forEach(el=>el.textContent='0'); renderCartBar(); };
window.directWhatsAppOrder=(menuId)=>{
  const v=window.__vendor; if(!v) return;
  if(v.is_sample){ alert('Sample listing — WhatsApp ordering is off. This is not a real restaurant.'); return; }
  if(menuId && Object.keys(cart).length && cartVendorId && Number(cartVendorId)!==Number(v.id)){
    cartAdd(menuId,1); return; // warns about the other restaurant's cart first
  }
  if(menuId) cartAdd(menuId,1);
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
  else if(!v.open_now) block=`<p><b>${esc(vendorStatus(v).text)}</b>. You can browse the menu and order when it is open.</p>`;
  else if(!v.delivery_enabled) block='<p><b>No delivery</b> — dine-in / takeaway only. Please call the restaurant to confirm before going.</p>';
  else if(total < (v.min_order_pkr||0)) block=`<p><b>Minimum order PKR ${v.min_order_pkr}</b> — add PKR ${v.min_order_pkr-total} more to order.</p>`;
  const cartItems=(window.__menu||[]).filter(m=>cart[m.id]).map(m=>`<div class="cart-line"><span><b>${esc(m.name)}</b><br><span class="muted">PKR ${m.price_pkr} each · PKR ${m.price_pkr*cart[m.id]}</span></span><span class="qty"><button class="qty-btn" type="button" aria-label="Remove one ${esc(m.name)}" onclick="cartAdd(${m.id},-1)">−</button><b>${cart[m.id]}</b><button class="qty-btn" type="button" aria-label="Add one ${esc(m.name)}" onclick="cartAdd(${m.id},1)">+</button><button class="small ghost" type="button" onclick="cartRemove(${m.id})">Remove</button></span></div>`).join('');
  bar.innerHTML=`<div style="flex:1;min-width:260px"><b>${n} item${n>1?'s':''} · Items PKR ${total}${fee?' + delivery PKR '+fee+' = <b>PKR '+(total+fee)+'</b>':''}</b>
  <div class="cart-lines">${cartItems}</div>
  ${block?'':`<br><span class="muted">You\'ll finish your order with the restaurant on WhatsApp and pay them directly.</span>`}
  ${block}
  ${block?'':`<div style="display:grid;gap:6px;margin-top:8px">
    <input id="ordName" placeholder="Your name" autocomplete="name" value="${esc(prev.ordName||'')}">
    <input id="ordPhone" placeholder="Mobile, e.g. 0300-1234567" autocomplete="tel" value="${esc(prev.ordPhone||'')}">
    <input id="ordAddress" placeholder="Complete delivery address" autocomplete="street-address" value="${esc(prev.ordAddress||'')}">
    <select id="ordPay">${methods.map(m=>`<option${prev.ordPay===m?' selected':''}>${esc(m)}</option>`).join('')}</select>
    <input id="ordNotes" placeholder="Instructions (optional)" value="${esc(prev.ordNotes||'')}">
  </div>`}
  <div id="ordMsg" aria-live="polite"></div></div>
  ${block?'':`<button class="btn" id="ordBtn" onclick="placeWhatsAppOrder()">Order on WhatsApp</button>`}
  <button class="small ghost" onclick="cartClear()">Clear</button>`;
  bar.hidden=false;
}
window.placeWhatsAppOrder=async()=>{
  const v=window.__vendor; const btn=document.getElementById('ordBtn'); const msg=document.getElementById('ordMsg');
  const items=Object.entries(cart).map(([id,qty])=>({menu_item_id:Number(id),qty}));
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
      instructions:document.getElementById('ordNotes').value,
      payment_method:document.getElementById('ordPay').value })});
    const j=await r.json();
    if(!r.ok){ if(msg) msg.innerHTML='<p>'+esc(j.error||'Order could not be placed.')+'</p>'; return; }
    if(msg) msg.innerHTML=(j.duplicate
        ?'<p>✅ This order was already recorded — no second order was created.</p>'
        :'<p>✅ Order recorded — <b>not confirmed yet</b>. Open WhatsApp below and press Send; the restaurant confirms availability, price and delivery there.</p>')
      +'<p>Reference <b>'+esc(j.reference||'')+'</b>'
      +(j.tracking_code?' · Tracking code <b>'+esc(j.tracking_code)+'</b> — keep both':' — use the tracking code from your first attempt')
      +', then check status at <a href="#/track">Track order</a>. Status now: <b>'+esc(statusLabel(j))+'</b></p>'
      +(j.whatsapp_url?'<p><a class="btn" href="'+esc(j.whatsapp_url)+'" target="_blank" rel="noopener">Open WhatsApp to send it</a></p>':'');
    try{ sessionStorage.removeItem('zaiqa-order-req'); }catch(e){}
    for(const k of Object.keys(cart)) delete cart[k]; saveCart();
    document.querySelectorAll('[id^="qty-"]').forEach(el=>el.textContent='0');
    if(j.whatsapp_url) window.open(j.whatsapp_url,'_blank','noopener');
  }catch(e){ if(msg) msg.innerHTML='<p>Couldn\'t send your order. Check your connection and try again, or call the restaurant.</p>'; }
  finally{ if(btn){ btn.disabled=false; btn.textContent='Order on WhatsApp'; } }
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
  try{ await api('POST','/api/reports',{vendor_id:vendorId, menu_item_id:menuItemId||undefined, type:vals.type, message:vals.message}); alert('Thanks — we\'ll take a look.'); }
  catch(e){ alert(e.message); }
};
window.shareVendor=async(id)=>{ const url=location.origin+'/#/vendor/'+id;
  try{ await navigator.clipboard.writeText(url); showToast('Link copied — paste it anywhere to share this place.'); }
  catch(e){ await openFormModal('Copy this link', [{key:'url', label:'Link', type:'text', value:url}], 'Done'); } };
async function renderSaved(my){ my = my ?? ++renderSeq;
  if(!me){ app.innerHTML='<p>Please <a href="#/login">log in</a> as a customer to save places.</p>'; return; }
  if(me.role!=='customer'){ app.innerHTML='<p>Saved places are for customer accounts. <a href="#/account">Go to your profile</a></p>'; return; }
  const j=await api('GET','/api/saved');
  const list=(j.vendors||[]).map(normalizeVendor);
  const details=list.map(v=>({priceText:v.price_from_pkr==null?'Prices on menu page':('PKR '+v.price_from_pkr+(v.price_to_pkr&&v.price_to_pkr!==v.price_from_pkr?(' – '+v.price_to_pkr):''))}));
  paint(my, `<h1>Saved places</h1><p class="muted">Your favourite restaurants — tap the heart again on any card to remove it.</p>
  <div class="grid">${list.length?list.map((v,i)=>vendorCard(v, details[i].priceText, '')).join(''):'<p class="muted">Nothing saved yet. Tap ♡ on any restaurant to save it here.</p>'}</div>`);
}
window.unsubscribe=async(e)=>{ e.preventDefault();
  const vals=await openFormModal('Unsubscribe from Zaiqa emails', [{key:'email', label:'Email to unsubscribe', type:'text', required:true, placeholder:'you@example.com'}], 'Unsubscribe');
  if(!vals) return;
  try{ await api('DELETE','/api/newsletter',{email:vals.email}); alert('Unsubscribed. You will not get Zaiqa newsletter emails.'); }
  catch(err){ alert(err.message); } };
window.subscribe=async(e)=>{ e.preventDefault(); const email=e.target.email.value;
  try{ const j=await api('POST','/api/newsletter',{email}); document.getElementById('nlMsg').textContent=' ✓ '+(j.message||j.note||'Subscribed.'); }
  catch(err){ document.getElementById('nlMsg').textContent=' ✗ '+err.message; } };
async function renderVendor(id, my){ my = my ?? ++renderSeq;
  const j=await fetch('/api/vendors/'+encodeURIComponent(id)).then(r=>r.json()).catch(()=>({error:'network'}));
  if(j.error||!j.vendor){ setSeo('Restaurant not found — Zaiqa');
    paint(my, `<h1>Restaurant not found</h1><div class="panel"><p>This restaurant link is no longer available, or the restaurant is not public yet.</p><p><a class="btn" href="#/">Browse restaurants</a> <a class="btn" href="#/offers" style="background:var(--card);color:var(--green-dark);border:2px solid var(--green)">Own a restaurant?</a></p><p class="muted">Need help? Email <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a>.</p></div>`); return; }
  const v=normalizeVendor(j.vendor);
  setSeo(`${v.name} — ${v.category||'Food'} in ${v.city||'Pakistan'} | Zaiqa`, (v.description||'').slice(0,160)||undefined);
  window.__menu=v.menu; window.__vendor=v;
  const cartElsewhere=Object.keys(cart).length&&cartVendorId&&Number(cartVendorId)!==Number(v.id);
  if(!Object.keys(cart).length){ cartVendorId=v.id; cartVendorName=v.name||''; saveCart(); }
  const img=v.primary_image_url||FALLBACK_IMG;
  const addrParts=[v.address,v.area,v.city,'Pakistan'].filter(Boolean);
  const mapParts=addrParts.filter((part,i)=>!addrParts.some((other,j)=>j!==i && other.toLowerCase().includes(part.toLowerCase()) && other.length>part.length));
  const mapQ=encodeURIComponent(mapParts.join(', '));
  const mapCenterQ=v.is_sample?encodeURIComponent([v.area,v.city,'Pakistan'].filter(Boolean).join(', ')):mapQ;
  const mapSrc='https://maps.google.com/maps?q='+mapCenterQ+'&z='+(v.is_sample?'12':'16')+'&output=embed';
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
  <div class="map-wrap map-center" aria-label="Google Map centred on ${esc(v.name)}">
    <div class="map-loading" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span> Loading map…</div>
    <iframe src="${mapSrc}" title="Google Map — ${esc(v.name)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen onload="this.parentElement.classList.add('map-loaded')" onerror="this.parentElement.classList.add('map-failed')"></iframe>
    <div class="map-failed-note" role="status">Map could not load — check your connection, or use Open in Google Maps below.</div>
    <div class="map-center-pin" aria-hidden="true">📍</div>
    <div class="map-overlay">
      <button class="map-back" type="button" onclick="location.hash='#/'" aria-label="Back">←</button>
      <span class="map-pill" title="${esc(v.name)}">${esc(v.name)}${v.is_sample?' · sample area only':''}</span>
      <span class="map-live status-${vendorStatus(v).kind}"><span class="status-dot" aria-hidden="true"></span>${esc(vendorStatus(v).text)}</span>
    </div>
  </div>
  ${v.is_sample?'<p class="muted" style="text-align:center">Map shows the sample city area only — not a real restaurant location.</p>':!hasRealAddress?'<p class="muted" style="text-align:center">Map is centred on the listed area — exact address not listed yet.</p>':''}
  <div class="sheet-card">
    <div class="sheet-head">
      ${vendorVisual(v,'sheet-thumb')}
      <div><h1>${esc(v.name)}</h1>
      <p class="muted" style="margin:4px 0 0">${ratingsLine(v)} · ${esc(v.category)} · ${esc(v.city)}</p></div>
      <button class="heart-btn${savedIds.has(v.id)?' saved':''}" type="button" data-save-id="${v.id}" onclick="toggleSave(${v.id}, event)" title="${savedIds.has(v.id)?'Saved — tap to remove':'Save this place'}" aria-pressed="${savedIds.has(v.id)}" aria-label="${savedIds.has(v.id)?'Remove':'Save'} ${esc(v.name)}" style="margin-left:auto">${savedIds.has(v.id)?'♥':'♡'}</button>
    </div>
    <p style="margin:14px 0 4px">${esc(v.description||'')}</p>
    <p class="muted">${esc(v.address||'')} ${v.area?('· '+esc(v.area)):''}</p>
    <p>${v.is_sample?'<span class="badge">Sample — not a real restaurant</span>':''}${halalBadge(v)} ${v.certificates&&v.certificates.length?v.certificates.map(c=>`<span class="badge halal">✓ ${esc(c.cert_type)} — certificate approved by Zaiqa</span>`).join(' '):''}</p>
    <p class="muted">${v.is_sample?'Ordering is off for sample listings.':v.delivery_enabled?('Accepts: '+esc(v.payment_methods||'Cash on Delivery')):'Payment: pay at the restaurant (dine-in / takeaway).'}</p>
    <div class="rider-actions">
      ${v.delivery_phone?`<a class="call" href="tel:${esc(v.delivery_phone.replace(/[\s-]/g,''))}">☎ ${esc(v.delivery_phone)}</a>`:`<span class="msg no-phone" aria-disabled="true" title="This restaurant has not listed a phone number">No phone listed</span>`}
      <a class="msg" href="#/contact">✉ Contact Zaiqa</a>
    </div>
    <p>${v.google_maps_url?`<a class="btn" href="${esc(safeUrl(v.google_maps_url))}" target="_blank" rel="noopener">📍 Open in Google Maps</a>`:''}
    <button class="small ghost" onclick="shareVendor(${v.id})">Share</button>
    <button class="small ghost" onclick="reportListing(${v.id},'wrong_info',null)">Report</button></p>
  </div>
  <div class="panel"><h3>Opening hours</h3>
  ${v.hours && v.hours.length?`<table class="hours-table">${v.hours.map(h=>`<tr${h.day===pktDay?' class="today"':''}><td>${DAY_NAMES[h.day]}</td><td>${h.closed?'Closed':esc(h.open)+' – '+esc(h.close)}</td></tr>`).join('')}</table>`:'<p class="muted">Opening hours not set yet.</p>'}
  <p>${statusLine(v)}</p></div>
  ${v.ratings.count?`<div class="cards">
    <div class="card"><div class="num">${v.ratings.overall??'—'}</div><div class="lbl">Overall · ${reviewCountText(v.ratings.count)}</div></div>
    <div class="card"><div class="num">${v.ratings.food??'—'}</div><div class="lbl">Food</div></div>
    <div class="card"><div class="num">${v.ratings.hygiene??'—'}</div><div class="lbl">Hygiene</div></div>
    <div class="card"><div class="num">${v.ratings.value??'—'}</div><div class="lbl">Value</div></div>
    ${v.delivery_enabled?`<div class="card"><div class="num">${v.ratings.delivery??'—'}</div><div class="lbl">Delivery</div></div>`:''}
  </div>`:''}
  <div class="panel"><div class="menu-head"><h3>Menu</h3>${v.is_sample?'<button class="btn whatsapp-btn" type="button" disabled title="Sample listing — ordering is off">💬 WhatsApp order off — sample</button>':v.delivery_enabled&&v.open_now&&v.delivery_phone?'<button class="btn whatsapp-btn" type="button" onclick="directWhatsAppOrder()">💬 Direct WhatsApp order</button>':'<button class="btn whatsapp-btn" type="button" disabled>'+(!v.open_now?(vendorStatus(v).kind==='unknown'?'💬 WhatsApp order — hours not set':'💬 WhatsApp order — closed now'):!v.delivery_enabled?'💬 WhatsApp order — no delivery':'💬 WhatsApp number not listed')+'</button>'}</div>
  <p class="muted">${v.is_sample?'Sample menu — ordering is off.':v.delivery_enabled?('Tap Direct WhatsApp order on a dish, fill your details, then send. Pay the restaurant directly ('+esc(v.payment_methods||'Cash on Delivery')+').'):'Dine-in / takeaway — pay at the restaurant.'}</p>
  ${v.menu.length?v.menu.map(m=>`<div class="menu-item"><span class="menu-main">${m.image_url?imgTag(m.image_url,'menu-thumb',m.name):`<span class="menu-thumb menu-thumb-fallback" aria-hidden="true">${esc((m.category||v.category||'Z').trim()[0]||'Z')}</span>`}<span><b>${esc(m.name)}</b><br><span class="muted">${esc(m.description||'')}</span></span></span><span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="price">PKR ${m.price_pkr}</span> ${v.is_sample?'<button class="small whatsapp-btn" type="button" disabled title="Sample listing — ordering is off">💬 WhatsApp order off — sample</button>':m.available?`<span class="qty"><button class="qty-btn" type="button" aria-label="Remove one ${esc(m.name)}" ${(cart[m.id]||0)?'':'disabled'} onclick="cartAdd(${m.id},-1)">−</button><b id="qty-${m.id}">${cart[m.id]||0}</b><button class="qty-btn" type="button" aria-label="Add one ${esc(m.name)}" onclick="cartAdd(${m.id},1)">+</button></span>${v.delivery_enabled&&v.open_now&&v.delivery_phone?`<button class="small whatsapp-btn" type="button" onclick="directWhatsAppOrder(${m.id})">💬 WhatsApp order</button>`:''}`:'<span class="muted">unavailable</span>'}</span></div>`).join(''):'<p class="muted">Menu coming soon.</p>'}</div>
  <div class="cart-bar" id="cartBar" hidden></div>
  ${v.gallery.length?`<div class="panel"><h3>Photos</h3><div class="gallery-row">${v.gallery.map((g,i)=>`<figure class="gallery-fig">${imgTag(g.url,'',g.caption||(v.name+' photo '+(i+1)))}${g.caption?`<figcaption>${esc(g.caption)}</figcaption>`:''}</figure>`).join('')}</div></div>`:''}
  <div class="panel"><h3>Reviews${v.ratings.count?(' ('+v.ratings.count+')'):''}</h3>${v.reviews.length&&v.ratings.count>v.reviews.length?`<p class="muted">Showing the latest ${v.reviews.length} of ${reviewCountText(v.ratings.count)}.</p>`:''}${v.reviews.length?v.reviews.map(r=>`<div style="border-bottom:1px solid var(--line);padding:10px 0"><b>${esc(r.customer_name)}</b>${r.verified_order?' <span class="badge">Verified order</span>':''} · ${stars(r.overall)} <p>${esc(r.comment)}</p>${r.photo_url?`<p>${imgTag(r.photo_url,'review-photo','Customer review photo')}</p>`:''}${r.admin_reply?`<p class="muted">↩ Zaiqa reply: ${esc(r.admin_reply)}</p>`:''}<button class="small ghost" onclick="flagReview(${r.id})">Report review</button></div>`).join(''):(v.is_sample?'<p class="muted">No reviews — reviews are off for sample listings.</p>':'<p class="muted">No reviews yet. Reviews come from customers after a delivered order from this restaurant.</p>')}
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
  renderCartBar();
}

window.cartSwitchClear=(vid)=>{ for(const k of Object.keys(cart)) delete cart[k];
  cartVendorId=vid; cartVendorName=(window.__vendor&&window.__vendor.name)||''; saveCart();
  showToast('Old cart cleared — add dishes from this restaurant.'); render(); };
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
  if(!plans){ paint(my, `<h1>Plans &amp; pricing</h1><p class="muted">No plans are published right now. Please contact the Zaiqa team.</p><p><a class="btn" href="#/register">Register — I own a restaurant</a></p>`); return; }
  const methods = plansJ&&Array.isArray(plansJ.methods) ? plansJ.methods : [];
  const dealTaglines={Basic:'LIST YOUR PLACE, START SMALL',Premium:'STAND OUT IN THE DIRECTORY',Featured:'TOP SPOT IN THE DIRECTORY'};
  const cta=!me?{href:'#/register',label:'Register restaurant'}
    :me.role==='manager'?{href:'#/account',label:'Choose in Profile'}
    :{href:'#/register',label:'Register restaurant'};
  paint(my, `<h1>Plans &amp; pricing</h1>
  <p class="muted">Live prices for restaurants. Your listing stays public while your plan is active, after Zaiqa approval. No hidden charges — pay only the plan price.</p>
  <div class="deals-row">${Object.entries(plans).map(([n,pl])=>dealCard(n,pl.price,pl.days,dealTaglines[n]||n,pl.description,cta)).join('')}</div>
  <div class="panel"><h3>How it works</h3>
  <ul class="timeline">
    <li><b>1 · Register — “I own a restaurant”</b><span>Same easy Register as customers: name, email, password + emailed code. Then add your restaurant from your Profile.</span></li>
    <li><b>2 · Choose a plan &amp; pay</b><span>${esc(methods.join(' · '))} — submit the payment reference/proof from your dashboard.</span></li>
    <li><b>3 · We approve</b><span>Admin verifies payment and approves your restaurant; your plan starts and your listing goes public.</span></li>
  </ul><p>${me&&me.role==='manager'?'<a class="btn" href="#/account">Open your Profile</a>':'<a class="btn" href="#/register">Register — I own a restaurant</a> <a class="btn" href="#/login" style="background:var(--card);color:var(--green-dark);border:2px solid var(--green)">Login</a>'}</p></div>`);
}
function renderAccount(){
  if(!me){ app.innerHTML='<h1>Login</h1><div class="panel"><p>Log in to see your own account, orders, saved places and settings.</p><p><a class="btn" href="#/login">Login</a> <a class="btn" href="#/register" style="background:var(--card);color:var(--green-dark);border:2px solid var(--green)">Register</a></p></div>'; return; }
  const deleteBox = (me.role==='customer'||me.role==='staff'||me.role==='manager')
    ? `<div class="panel" style="margin-top:16px;border:2px solid #ef9a9a"><h3>Delete my account</h3>
  <p class="muted">This permanently deletes your account, saved places, reviews, notifications and uploaded files, removes contact/newsletter records for your email, and signs you out everywhere.${me.role==='manager'?' <b>Manager:</b> your listings will be unassigned and taken offline (not deleted, not left public) for the Zaiqa team to reassign or close, staff access to them will be removed, and your subscription payments and certificates will be deleted. Email mhkh3200@gmail.com afterwards to ask for a listing record itself to be removed.':''} Guest order records are not linked to your account; signed-in orders are linked for My orders but the record itself is not auto-deleted — see <a href="/delete-account.html">what deletion does and does not remove</a>. This cannot be undone.</p>
  <form onsubmit="doDeleteAccount(event)"><label>Your password</label><input name="password" type="password" required autocomplete="current-password">
  <label>Type DELETE to confirm</label><input name="confirm" required autocomplete="off" placeholder="DELETE">
  <button class="btn" style="margin-top:10px;background:#c62828">Delete my account permanently</button><span id="delMsg" class="muted"></span></form></div>`
    : `<div class="panel" style="margin-top:16px"><h3>Delete my account</h3>
  <p class="muted">The owner account is controlled by server configuration and cannot be deleted in the app. See <a href="/delete-account.html">account deletion</a>.</p></div>`;
  const roleLabel={customer:'Customer',manager:'Manager',staff:'Staff',owner:'Admin'}[me.role]||me.role;
  const dashLink=me.role==='owner'?'<a class="btn" href="#/admin">Admin dashboard</a>'
    :me.role==='manager'?'<a class="btn" href="#/manager">Restaurant dashboard</a>'
    :me.role==='staff'?'<a class="btn" href="#/manager">Staff dashboard</a>':'';
  const sel=(v,cur)=>v===cur?' selected':'';
  app.innerHTML=`<h1>Profile</h1>
  <div class="panel"><h3>${esc(me.name)}</h3>
  <p class="muted">${esc(roleLabel)} account · ${esc(me.email||'')}${me.phone?' · '+esc(me.phone):''}</p>
  <p>${dashLink} ${me.role==='customer'?'<a class="btn" href="#/saved">Saved places</a> <a class="btn" href="#/track">Track order</a>':''}</p></div>
  ${me.role==='manager'?'<div class="panel" style="margin-top:16px"><h3>Your restaurant — next steps</h3><p class="muted">1 Add restaurant · 2 Choose plan · 3 Pay admin · 4 Admin approval → public<br>۱ ریسٹورنٹ شامل کریں · ۲ پلان منتخب کریں · ۳ ایڈمن کو ادائیگی کریں · ۴ ایڈمن منظوری → پبلک</p><div id="mgrOnboarding"><span class="spinner" aria-hidden="true"></span> Loading your steps…</div></div>':''}
  ${me.role==='customer'?'<div class="panel" style="margin-top:16px"><h3>My orders</h3><div id="myOrders"><span class="spinner" aria-hidden="true"></span> Loading orders…</div></div>':''}
  <div class="panel" style="margin-top:16px"><h3>Notifications</h3><div id="myNotifs"><span class="spinner" aria-hidden="true"></span> Loading…</div><p><button class="small" onclick="markNotifsRead()">Mark all read</button></p></div>
  ${downloadPanel()}
  <div class="panel" style="margin-top:16px"><h3>Settings</h3>
  <form onsubmit="doProfile(event)">
  <label>Your name</label><input name="name" value="${esc(me.name)}" required autocomplete="name">
  <label>Contact number</label><input name="phone" value="${esc(me.phone||'')}" placeholder="0300-1234567 or +923001234567" autocomplete="tel" inputmode="tel">
  <p class="muted">Used for order/contact updates. Leave blank to remove it.</p>
  <label>Theme</label><select name="theme_preference">
    <option value="system"${sel('system',prefs.theme)}>System (match device)</option>
    <option value="light"${sel('light',prefs.theme)}>Light</option>
    <option value="dark"${sel('dark',prefs.theme)}>Dark</option></select>
  <label>Language / زبان</label><select name="language_preference">
    <option value="en"${sel('en',prefs.language)}>English</option>
    <option value="ur"${sel('ur',prefs.language)}>اردو (Urdu — main menus)</option></select>
  <p class="muted">Urdu translates the main menus and switches layout right-to-left; restaurant names/menus stay as the restaurant listed them.</p>
  <label class="check-row"><input type="checkbox" name="location_enabled" ${prefs.location?'checked':''}> Location on — use my chosen city</label>
  <p class="muted">When on, Zaiqa filters by the city you pick at the top. When off, it shows All Pakistan. Zaiqa never uses GPS or precise location.</p>
  <label class="check-row"><input type="checkbox" name="notifications_enabled" ${prefs.notifications?'checked':''}> Notifications on</label>
  <p class="muted">Order and account updates inside Zaiqa. Turning this off stops new in-app notifications.</p>
  <button class="btn" style="margin-top:10px">Save settings</button><span id="profMsg" class="muted" aria-live="polite"></span></form></div>
  <div class="panel" style="margin-top:16px"><h3>Change password</h3><p class="muted">Changing your password signs you out on other devices; this device stays signed in.</p>
  <form onsubmit="doChangePassword(event)"><label>Current password</label><input name="old_password" type="password" required autocomplete="current-password">
  <label>New password (8+ characters)</label><input name="new_password" type="password" required autocomplete="new-password" minlength="8">
  <button class="btn" style="margin-top:10px">Change password</button><span id="cpMsg" class="muted" aria-live="polite"></span></form></div>
  <div class="panel" style="margin-top:16px"><h3>Privacy &amp; terms</h3>
  <p><a href="#/privacy">Privacy Policy</a> · <a href="#/terms">Terms of Use</a> · <a href="#/contact">Contact Zaiqa</a></p></div>
  ${deleteBox}
  <div class="panel" style="margin-top:16px"><h3>Log out</h3><p class="muted">Signed in as ${esc(me.name)} (${esc(me.email||'')}).</p>
  <p><button class="btn" type="button" onclick="logout()">Log out</button></p></div>`;
  loadNotifs(); if(me.role==='customer') loadMyOrders(); if(me.role==='manager') loadOnboarding();
}
async function loadOnboarding(){ const box=document.getElementById('mgrOnboarding'); if(!box) return;
  try{ const j=await api('GET','/api/manager/onboarding');
    const icon={done:'✓',current:'→',waiting:'…',todo:'○'};
    box.innerHTML='<ol style="margin:8px 0;padding-left:20px">'+j.steps.map(st=>'<li><b>'+icon[st.status]+' '+esc(st.label_en)+' / '+esc(st.label_ur)+'</b> — '+esc(st.status)+'<br><span class="muted">'+esc(st.hint_en)+'<br>'+esc(st.hint_ur)+'</span></li>').join('')+'</ol>'
      +(j.is_public?'<p class="ok">Your restaurant is public ✓</p>':'<p><a class="btn" href="#/manager">Open Restaurant dashboard</a></p>');
  }catch(err){ box.innerHTML='<p class="err">'+esc(err.message)+'</p>'; } }
async function loadNotifs(){ const box=document.getElementById('myNotifs'); if(!box) return;
  try{ const j=await api('GET','/api/notifications');
    box.innerHTML=j.notifications.length?j.notifications.map(n=>`<p>${n.is_read?'':'<b>● </b>'}<b>${esc(n.title)}</b> ${esc(n.body||'')} <span class="muted">${esc(String(n.created_at||'').slice(0,10))}</span></p>`).join(''):'<p class="muted">No notifications yet.</p>';
  }catch(err){ box.innerHTML='<p class="err">'+esc(err.message)+'</p>'; } }
window.markNotifsRead=async()=>{ try{ await api('POST','/api/notifications/read',{}); loadNotifs(); updateBellDot(); }catch(e){ alert(e.message); } };
window.doProfile=async(e)=>{ e.preventDefault(); const f=e.target;
  const body={name:f.name.value,phone:f.phone.value,theme_preference:f.theme_preference.value,
    language_preference:f.language_preference.value,
    location_enabled:!!f.location_enabled.checked,notifications_enabled:!!f.notifications_enabled.checked};
  try{ const j=await api('PATCH','/api/auth/profile',body); me=j.user; syncPrefsFromUser();
    document.getElementById('profMsg').textContent=' ✓ Settings saved.';
    if(!prefs.location) render(); }
  catch(err){ document.getElementById('profMsg').textContent=' ✗ '+err.message; } };
async function loadMyOrders(){ const box=document.getElementById('myOrders'); if(!box) return;
  try{ const j=await api('GET','/api/account/orders');
    box.innerHTML=j.orders.length?j.orders.map(o=>`<p><b>${esc(o.reference)}</b> — ${esc(o.vendor_name)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — <b>${esc(statusLabel(o))}</b>${o.can_review?' — <a href="#/vendor/'+o.vendor_id+'">Review this delivered order</a> (order number '+o.id+')':''} <span class="muted">${esc(String(o.created_at||'').slice(0,10))}</span><br><span class="muted">${o.items.map(i=>esc(i.name)+' x'+i.qty).join(', ')}</span></p>`).join('')
      :'<p class="muted">No orders yet. Orders you place while signed in will appear here.</p>';
  }catch(err){ box.innerHTML='<p class="err">'+esc(err.message)+'</p>'; } }
window.doChangePassword=async(e)=>{ e.preventDefault(); const f=e.target;
  try{ const j=await api('POST','/api/auth/change-password',{current_password:f.old_password.value,new_password:f.new_password.value}); document.getElementById('cpMsg').textContent=' ✓ '+(j.note||j.message||'Password changed.'); f.reset(); }
  catch(err){ document.getElementById('cpMsg').textContent=' ✗ '+err.message; } };

function captureCartForm(){ const prev={}; ['ordName','ordPhone','ordAddress','ordNotes','ordPay'].forEach(id=>{ const el=document.getElementById(id); if(el) prev[id]=el.value; }); window.__cartForm=prev; }
window.cartPageQty=(id,delta)=>{ captureCartForm(); cartAdd(id,delta); renderCartPage(); };
window.cartPageRemove=(id)=>{ captureCartForm(); cartRemove(id); renderCartPage(); };
window.cartPageClear=()=>{ window.__cartForm={}; cartClear(); renderCartPage(); };
async function renderCartPage(my){ my = my ?? ++renderSeq;
  const n=Object.values(cart).reduce((a,b)=>a+b,0);
  if(!n || !cartVendorId){
    paint(my, `<h1>Your cart</h1><div class="panel"><h3>Your cart is empty</h3>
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
  const lines=v.menu.filter(m=>cart[m.id]);
  if(!lines.length){
    paint(my, `<h1>Your cart</h1><div class="panel"><h3>Your cart is empty</h3>
    <p class="muted">The dishes saved in this cart are no longer on the menu.</p>
    <p><a class="btn" href="#/vendor/${v.id}">Back to ${esc(v.name)}</a> <button class="small ghost" type="button" onclick="cartPageClear()">Clear cart</button></p></div>`);
    return;
  }
  const total=cartTotal();
  const fee=v.delivery_enabled ? (Number(v.delivery_fee_pkr)||0) : 0;
  const methods=String(v.payment_methods||'Cash on Delivery').split(',').map(x=>x.trim()).filter(Boolean);
  const prev=window.__cartForm||{};
  let block='';
  if(v.is_sample) block='<p><b>Sample listing</b> — not a real restaurant, so ordering is off.</p>';
  else if(!v.open_now) block=`<p><b>${esc(vendorStatus(v).text)}</b>. You can keep this cart and order when it is open.</p>`;
  else if(!v.delivery_enabled) block='<p><b>No delivery</b> — dine-in / takeaway only. Please call the restaurant to confirm before going.</p>';
  else if(total < (v.min_order_pkr||0)) block=`<p><b>Minimum order PKR ${v.min_order_pkr}</b> — add PKR ${v.min_order_pkr-total} more to order.</p>`;
  const lineHtml=lines.map(m=>`<div class="cart-line"><span><b>${esc(m.name)}</b><br><span class="muted">PKR ${m.price_pkr} each · PKR ${m.price_pkr*cart[m.id]}</span></span><span class="qty"><button class="qty-btn" type="button" aria-label="Remove one ${esc(m.name)}" onclick="cartPageQty(${m.id},-1)">−</button><b>${cart[m.id]}</b><button class="qty-btn" type="button" aria-label="Add one ${esc(m.name)}" onclick="cartPageQty(${m.id},1)">+</button><button class="small ghost" type="button" onclick="cartPageRemove(${m.id})">Remove</button></span></div>`).join('');
  paint(my, `<h1>Your cart</h1>
  <div class="panel"><h3><a href="#/vendor/${v.id}">${esc(v.name)}</a></h3>
  <div class="cart-lines">${lineHtml}</div>
  <p><b>${n} item${n>1?'s':''} · Items PKR ${total}${fee?' + delivery PKR '+fee+' = PKR '+(total+fee):''}</b></p>
  ${block}
  ${block?'':`<h3>Checkout</h3>
  <p class="muted">You'll finish your order with the restaurant on WhatsApp and pay them directly.</p>
  <div style="display:grid;gap:6px;margin-top:8px">
    <input id="ordName" placeholder="Your name" autocomplete="name" value="${esc(prev.ordName||'')}">
    <input id="ordPhone" placeholder="Mobile, e.g. 0300-1234567" autocomplete="tel" value="${esc(prev.ordPhone||'')}">
    <input id="ordAddress" placeholder="Complete delivery address" autocomplete="street-address" value="${esc(prev.ordAddress||'')}">
    <select id="ordPay">${methods.map(m=>`<option${prev.ordPay===m?' selected':''}>${esc(m)}</option>`).join('')}</select>
    <input id="ordNotes" placeholder="Instructions (optional)" value="${esc(prev.ordNotes||'')}">
  </div>
  <div id="ordMsg" aria-live="polite"></div>
  <p><button class="btn" id="ordBtn" type="button" onclick="placeWhatsAppOrder()">Order on WhatsApp</button></p>`}
  <p><a class="small ghost" href="#/vendor/${v.id}">Continue shopping</a>
  <a class="small ghost" href="#/track">Track order</a>
  <button class="small ghost" type="button" onclick="cartPageClear()">Clear cart</button></p></div>`);
}
function renderTrack(){
  app.innerHTML=`<h1>Track your order</h1><div class="panel"><p class="muted">Enter the reference, your mobile number and the tracking code shown when you ordered. Signed-in customers can also see status in Profile → My orders.</p>
  <form onsubmit="doTrack(event)"><label>Order reference (e.g. ZQ-12)</label><input name="reference" required>
  <label>Mobile number used for the order</label><input name="phone" required placeholder="03xxxxxxxxx">
  <label>Tracking code</label><input name="tracking_code" required>
  <button class="btn" style="margin-top:10px">Check status</button><span id="trackMsg" class="muted"></span></form><div id="trackOut"></div></div>`;
  window.doTrack=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const j=await api('POST','/api/order-track',{reference:f.reference.value,customer_phone:f.phone.value,tracking_code:f.tracking_code.value});
      document.getElementById('trackOut').innerHTML='<p><b>'+esc(j.reference)+'</b> — '+esc(j.vendor_name)+' — PKR '+Number(j.grand_total_pkr).toLocaleString()+'</p><p>Status: <b>'+esc(statusLabel(j))+'</b></p><p class="muted">'+j.items.map(i=>esc(i.name)+' x'+i.qty).join(', ')+'</p>';
    }catch(err){ document.getElementById('trackMsg').textContent=' ✗ '+err.message; } };
}
function renderStaff(){
  if(me && me.role==='staff'){ location.hash='#/manager'; return; }
  app.innerHTML=`<h1>Staff sign-in</h1><div class="panel"><p>Your manager sets up your staff account and emails you a setup code. You can manage the menu for your restaurant.</p><p>${me?'You are signed in with a different account.':'Please <a href="#/login">log in</a> with your staff email and password, or activate your setup code on the <a href="#/register">Register page</a>.'}</p><p><a class="btn" href="#/login">Staff log in</a></p></div>`;
}
function renderStatic(title, html){ app.innerHTML=`<h1>${title}</h1><div class="panel">${html}</div>`; }
window.doDeleteAccount=async(e)=>{ e.preventDefault(); const f=e.target; const btn=f.querySelector('button'); if(btn) btn.disabled=true;
  try{ const j=await api('POST','/api/auth/delete-account',{password:f.password.value,confirm:f.confirm.value});
    me=null; csrfToken=null; savedIds=new Set();
    try{ localStorage.removeItem('zaiqa-cart'); localStorage.removeItem('zaiqa-city'); }catch(err){}
    for(const k of Object.keys(cart)) delete cart[k]; cartVendorId=null;
    alert(j.note||'Your account has been deleted. Thank you for using Zaiqa.');
    location.hash='#/'; render();
  }catch(err){ document.getElementById('delMsg').textContent=' ✗ '+err.message; if(btn) btn.disabled=false; } };
// Full legal pages also live as standalone URLs for app stores:
// /privacy.html, /terms.html, /delete-account.html (same date/content).
function renderPrivacy(){ renderStatic('Privacy Policy',`
<p class="muted">Last updated: 2026-12-29 · Full page: <a href="/privacy.html">privacy.html</a></p>
<p>Zaiqa does not sell your personal data and has no advertising or third-party analytics trackers.</p>
<p>Zaiqa is operated by <b>Muhammad Hashir</b>, Pakistan. Privacy/support: <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a> or the <a href="#/contact">Contact form</a> (we aim to reply within 7 days).</p>
<h3>What we collect and why</h3>
<ul>
<li><b>Account:</b> name, email, optional contact number you add in Settings, role, status and your theme/language/location/notifications preferences. Passwords and emailed codes/tokens are stored only as salted hashes, never in plain text.</li>
<li><b>Sessions:</b> hashed session token in an HttpOnly cookie, up to 7 days, revoked on logout, password change/reset, suspension or account deletion.</li>
<li><b>Orders:</b> name, mobile, delivery address, instructions, dishes, totals and payment method are recorded, then sent to the restaurant as a WhatsApp message for confirmation. Zaiqa takes no online payment. Guest orders are not linked to your account; orders placed while signed in are linked so they appear in My orders.</li>
<li><b>Contact / newsletter:</b> name, email, subject and message; newsletter email only if you subscribe.</li>
<li><b>Saved places, reviews, flags, listing reports, notifications:</b> linked to your account where you were signed in; reviews show publicly without your name.</li>
<li><b>Restaurant data:</b> business details, menu, hours, halal status, gallery photos, certificates and subscription payment references/proofs managers submit. Proofs/certificates are private (owner + uploader only).</li>
<li><b>Abuse prevention:</b> a one-way hash of your IP address with action type/time for rate-limiting, pruned after about 24 hours — not your raw IP.</li>
<li><b>On your device:</b> cart, chosen city and theme/language/location/notifications preferences in localStorage; clear browser/app data to remove them. No advertising cookies.</li>
</ul>
<p>Zaiqa does not collect precise device location, contacts, camera or microphone data, and asks for no camera/location/notification permission. A delivery address is only what you type.</p>
<h3>Sharing</h3>
<p>Your order goes to the restaurant you chose (via WhatsApp, whose policy applies to the chat). Vercel hosts the app, Neon/Postgres stores the database and uploads, Brevo sends account emails, and Unsplash serves some generic food photos (loading them sends your IP/browser details to Unsplash). We may disclose data if required by law. We never sell it or share it for advertising.</p>
<h3>Security and retention</h3>
<p>HTTPS in transit, hashed passwords/codes, HttpOnly session cookies with CSRF protection, access-checked private uploads. Account/saved/reviews are kept until you delete your account; codes expire in about 10 minutes, reset links in 30 minutes, sessions in up to 7 days, IP-hash throttle records in about 24 hours. Order records and contact messages are kept up to 12 months, manager payment proofs/certificates up to 2 years after the plan ends (or until the manager deletes their account), audit entries up to 24 months, and backups rotate out within 30 days — full detail on the <a href="/privacy.html">privacy page</a>.</p>
<h3>Delete your account</h3>
<p>Customers, staff and managers: <b>Profile → Delete my account</b> with password + typing DELETE. That deletes your account, saved places, reviews, notifications and uploads, deletes contact/newsletter records for your email, anonymises reports/flags/audit entries and revokes all sessions. A manager's listings are unassigned and taken offline (not deleted, not left public) with staff access removed, and their payments/certificates are deleted. Guest order records are not linked to accounts; signed-in orders are linked for My orders but not auto-deleted, and WhatsApp messages already sent cannot be recalled — contact us with your order reference and phone number to request order-record deletion. See <a href="/delete-account.html">account deletion</a>.</p>
<h3>Your rights</h3>
<p>Ask us to access, correct, export or delete your data, or to stop newsletter emails, by emailing mhkh3200@gmail.com; we may verify it is you first. Zaiqa is not directed at children. Sample listings are examples, not real restaurants, and cannot take orders.</p>`); }
function renderTerms(){ renderStatic('Terms of Use',`
<p class="muted">Last updated: 2026-12-29 · Full page: <a href="/terms.html">terms.html</a></p>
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
function renderContact(){
  app.innerHTML=`<h1>Contact Zaiqa</h1><div class="panel"><p>Support email: <a href="mailto:mhkh3200@gmail.com">mhkh3200@gmail.com</a> — or send the form below and we aim to reply within 7 days.</p><form onsubmit="sendContact(event)">
  <label>Name</label><input name="name" required><label>Email</label><input name="email" type="email" required>
  <label>Subject</label><input name="subject" required><label>Message (10+ characters)</label><textarea name="message" rows="4" required></textarea>
  <button class="btn" style="margin-top:10px">Send message</button><span id="cMsg" class="muted"></span></form></div>`;
}
window.sendContact=async(e)=>{ e.preventDefault(); const f=e.target; const btn=f.querySelector('button'); if(btn) btn.disabled=true;
  try{ const el=n=>f.elements.namedItem(n); const j=await api('POST','/api/contact',{name:el('name').value,email:el('email').value,subject:el('subject').value,message:el('message').value});
    f.reset(); for(const n of ['name','email','subject','message']){ const c=el(n); if(c) c.value=''; }
    document.getElementById('cMsg').textContent=' ✓ '+(j.message||j.note||'Message sent.'); }
  catch(err){ document.getElementById('cMsg').textContent=' ✗ '+err.message; }
  finally{ if(btn) btn.disabled=false; } };
function renderAdminSetup(){
  app.innerHTML=`<h1>Admin setup</h1><div class="panel" style="max-width:520px">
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
      csrfToken=j.csrf_token||csrfToken; msg.textContent=' ✓ '+(j.note||'Admin password set.'); location.hash='#/account'; }
    catch(err){ msg.textContent=' ✗ '+err.message; } };
}
function signedInNotice(){
  if(!me) return '';
  const role={customer:'Customer',manager:'Manager',staff:'Staff',owner:'Admin'}[me.role]||me.role;
  return `<div class="ok signed-in-notice" role="status">You are already signed in as <b>${esc(me.name)}</b> (${esc(role)}${me.email?' · '+esc(me.email):''}). <a href="#/account">Go to your Profile</a> — or log out below to use a different account. <button class="small" type="button" onclick="logout()">Log out</button></div>`;
}
async function renderLogin(){
  const health=await fetch('/api/health').then(r=>r.json()).catch(()=>({}));
  const codeCopy=health.email_configured?'We\'ll email you a login code to finish signing in.':'Sign in with your email and password.';
  app.innerHTML=`<h1>Log in</h1>${signedInNotice()}<div class="panel"><p class="muted">${codeCopy}</p><form onsubmit="doLogin(event)">
  <label>Email</label><input name="identifier" type="email" required placeholder="you@example.com">
  <label>Password</label><input name="password" type="password" required>
  <button class="btn" style="margin-top:10px">Log in</button><span id="lMsg" class="muted"></span></form>
  <div id="otpBox"></div>
  <p class="muted"><a href="#/forgot-password">Forgot your password?</a></p><p class="muted">No account yet? <a href="#/register">Register here</a>.</p></div>`;
}
window.doLogin=async(e)=>{ e.preventDefault(); const f=e.target;
  document.getElementById('otpBox').innerHTML=''; // never leave a stale code box from an earlier attempt
  document.getElementById('lMsg').textContent='';
  window.__loginCreds={email:f.identifier.value,password:f.password.value};
  try{ const j=await api('POST','/api/auth/login',window.__loginCreds);
    if(j.needs_login_code){
      const note = j.dev_code ? 'Your code: <b>'+esc(j.dev_code)+'</b>'
        : 'A login code was emailed to your email — check your inbox (and spam).';
      document.getElementById('otpBox').innerHTML=`<div class="ok">${note}</div>
      <form onsubmit="doLoginVerify(event,decodeURIComponent('${encodeURIComponent(j.email||window.__loginCreds.email)}'))"><label>Login code (6 digits)</label><input name="code" required><button class="btn" style="margin-top:10px">Verify &amp; log in</button></form>
      <p class="muted"><a href="#" onclick="doLoginResend();return false">Code did not arrive? Send a new one</a></p>`;
      return;
    }
    csrfToken=j.csrf_token||csrfToken; document.getElementById('lMsg').textContent=' ✓ Logged in as '+j.user.role; location.hash='#/account'; // one simple Login for all — Profile shows your own dashboard
  }catch(err){ document.getElementById('lMsg').textContent=' ✗ '+err.message;
    const email=window.__loginCreds?window.__loginCreds.email:'';
    if(/setup code/i.test(err.message)){
      document.getElementById('otpBox').innerHTML=`<div class="panel"><h3>Activate your account</h3>
      <p class="muted">Your account was invited by Zaiqa or your manager. Set your password with the setup code on the <a href="#/register">Register page setup form</a>.</p>
      <p><a href="#" onclick="doResendCode('${esc(email)}');return false">Setup code expired or missing? Send a new setup code</a></p></div>`;
    } else if(/not verified/i.test(err.message)){
      document.getElementById('otpBox').innerHTML=`<div class="panel"><h3>Verify your email</h3>
      <p class="muted">Enter the 6-digit code we emailed you. No code, or it expired? Request a new one.</p>
      <form onsubmit="doLoginVerifyEmail(event)"><label>Email</label><input name="identifier" required value="${esc(email)}">
      <label>6-digit code</label><input name="code" required>
      <button class="btn" style="margin-top:10px">Verify &amp; log in</button><span id="lvMsg" class="muted"></span></form>
      <p class="muted"><a href="#" onclick="doResendCode('${esc(email)}');return false">Send a new verification code</a></p></div>`;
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
window.doLoginVerifyEmail=async(e)=>{ e.preventDefault(); const f=e.target;
  try{ const j=await api('POST','/api/auth/verify',{email:f.identifier.value,code:f.code.value});
    csrfToken=j.csrf_token||csrfToken; document.getElementById('lvMsg').textContent=' ✓ Verified — you are signed in.';
    location.hash='#/account'; render();
  }catch(err){ document.getElementById('lvMsg').textContent=' ✗ '+err.message; } };
window.doLoginResend=async()=>{
  try{ const j=await api('POST','/api/auth/login',window.__loginCreds||{});
    const note = j.dev_code ? 'Your code: <b>'+esc(j.dev_code)+'</b>' : 'A new login code was emailed to you.';
    const box=document.getElementById('otpBox');
    if(box){ const okEl=box.querySelector('.ok'); if(okEl) okEl.innerHTML=note; }
    alert(note.replace(/<[^>]+>/g,''));
  }catch(err){ alert(err.message); }
};
window.doLoginVerify=async(e,email)=>{ e.preventDefault();
  try{ const j=await api('POST','/api/auth/login-verify',{email,code:e.target.code.value}); csrfToken=j.csrf_token||csrfToken;
    location.hash='#/account';
  }catch(err){ alert(err.message); } };
async function renderForgot(){ const health=await fetch('/api/health').then(r=>r.json()).catch(()=>({})); const paused=!health.email_configured;
  app.innerHTML=`<h1>Forgot password</h1><div class="panel"><form onsubmit="doForgot(event)">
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
  app.innerHTML=`<h1>Reset password</h1><div class="panel"><form onsubmit="doReset(event)">
  <label>Email</label><input name="email" type="email" required value="${esc(q.get('email')||'')}">
  ${q.get('token')?`<input name="token" type="hidden" value="${esc(q.get('token'))}">`:'<label>Reset code (from the email link)</label><input name="token" required>'}
  <label>New password (8+ characters)</label><input name="new_password" type="password" required minlength="8">
  <button class="btn" style="margin-top:10px">Set new password</button><span id="rpMsg" class="muted"></span></form>
  <p class="muted">Link expired? <a href="#/forgot-password">Request a new one</a>.</p></div>`;
}
window.doReset=async(e)=>{ e.preventDefault(); const f=e.target,btn=f.querySelector('button'); btn.disabled=true;
  try{ const j=await api('POST','/api/auth/reset-password',{email:f.email.value,token:f.token.value,new_password:f.new_password.value});
    document.getElementById('rpMsg').innerHTML=' ✓ '+esc(j.note||'Password reset.')+' <a href="#/login">Log in</a>'; f.reset();
  }catch(err){ document.getElementById('rpMsg').textContent=' ✗ '+err.message; }
  finally{ btn.disabled=false; } };
async function renderRegister(){ const health=await fetch('/api/health').then(r=>r.json()).catch(()=>({})); const paused=!health.email_configured;
  app.innerHTML=`<h1>Register</h1>${signedInNotice()}
  <div class="panel"><h3>Who are you?</h3>
  <p><button class="btn" type="button" id="regChoiceCustomer" onclick="regChoice('customer')">Order food</button>
  <button class="btn" type="button" id="regChoiceManager" style="background:var(--card);color:var(--green-dark);border:2px solid var(--green)" onclick="regChoice('manager')">I own a restaurant</button></p>
  <p class="muted" id="regChoiceHelp">Customer account — order food, save places, track orders.</p>
  <p class="muted">Restaurant owner? First see <a href="#/offers">Plans &amp; pricing</a> (live prices, no account needed).</p>
  <form onsubmit="doRegister(event)"><input type="hidden" name="role" id="regRole" value="customer">
  ${paused?'<p class="err">New registration is paused right now. Existing accounts can still log in.</p>':'<p class="muted">We\'ll email you a verification code — same easy steps for customers and restaurant owners.</p>'}
  <label>Name</label><input name="name" required autocomplete="name">
  <label>Email</label><input name="email" type="email" required placeholder="you@example.com" autocomplete="email">
  <label>Password (8+ characters)</label><input name="password" type="password" required autocomplete="new-password" minlength="8">
  <button class="btn" style="margin-top:10px" id="regSubmit">Register — Order food</button><span id="rcMsg" class="muted"></span></form><div id="rcCode"></div></div>
  <p class="muted">Already registered but not verified yet? <a href="#" onclick="document.getElementById('verifyPanel').hidden=false;document.getElementById('verifyPanel').scrollIntoView({behavior:'smooth',block:'center'});return false">Verify your account / resend code</a></p>
  <div class="panel" id="verifyPanel" hidden><h3>Verify your account</h3><p class="muted">Enter the 6-digit code we sent to your email.</p><form onsubmit="doVerify(event)">
  <label>Email used at registration</label><input name="identifier" required>
  <label>6-digit code</label><input name="code" required>
  <button class="btn" style="margin-top:10px">Verify</button><span id="vMsg" class="muted"></span></form>
  <p class="muted">Didn't get the code? <a href="#" onclick="doRequestCode();return false">Send a new one</a></p></div>
  <div class="panel"><h3>Staff — invited by your manager?</h3><p class="muted">Staff do not register here. Your manager/admin invites you and emails a setup code — activate it here, then log in normally. Your Staff dashboard will be inside your Profile.</p>
  <form onsubmit="doManagerSetup(event)">
  <label>Email</label><input name="email" type="email" required>
  <label>Setup code (6 digits, from the email)</label><input name="code" required>
  <label>Your new password (8+ characters)</label><input name="password" type="password" required>
  <button class="btn" style="margin-top:10px">Activate staff account</button><span id="msMsg" class="muted"></span></form>
  <p class="muted">Setup code expired or never arrived? <a href="#" onclick="doResendSetupCode(this);return false">Send a new setup code</a></p></div>
  <p class="muted">Already have an account? <a href="#/login">Login</a> — one Login for customer, restaurant owner, staff and admin. Your Profile shows only your own dashboard.</p>`;
}
window.regChoice=(role)=>{
  document.getElementById('regRole').value=role;
  document.getElementById('regSubmit').textContent=role==='manager'?'Register — I own a restaurant':'Register — Order food';
  document.getElementById('regChoiceHelp').textContent=role==='manager'
    ?'Restaurant owner account — after the emailed code, your Profile shows: 1 Add restaurant · 2 Choose plan · 3 Pay admin · 4 Admin approval → public. (۱ ریسٹورنٹ شامل کریں · ۲ پلان · ۳ ادائیگی · ۴ منظوری)'
    :'Customer account — order food, save places, track orders.';
  const c=document.getElementById('regChoiceCustomer'),m=document.getElementById('regChoiceManager');
  if(c&&m){ const on='background:var(--green);color:#fff;border:2px solid var(--green)',off='background:var(--card);color:var(--green-dark);border:2px solid var(--green)';
    c.style.cssText=role==='customer'?on:off; m.style.cssText=role==='manager'?on:off; }
};
window.doRegister=async(e)=>{ e.preventDefault(); const f=e.target; const role=f.role.value==='manager'?'manager':'customer';
  const body={name:f.name.value,password:f.password.value,email:f.email.value};
  try{ const j=await api('POST',role==='manager'?'/api/auth/register-manager':'/api/auth/register-customer',body);
    const note = j.dev_code
      ? 'Account created. Your code: <b>'+esc(j.dev_code)+'</b> — enter it in the verify form below.'
      : 'Account created. We emailed your verification code — enter it in the verify form below.';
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
window.doManagerSetup=async(e)=>{ e.preventDefault(); const f=e.target;
  try{ const j=await api('POST','/api/auth/manager-setup',{email:f.email.value,code:f.code.value,password:f.password.value});
    document.getElementById('msMsg').innerHTML=' ✓ '+esc(j.message||j.note||'Password set.')+' <a href="#/login">Login</a>'; f.reset();
  }
  catch(err){ document.getElementById('msMsg').textContent=' ✗ '+err.message; } };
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
window.doVerify=async(e)=>{ e.preventDefault(); const f=e.target;
  try{ const j=await api('POST','/api/auth/verify',{email:f.identifier.value,code:f.code.value}); csrfToken=j.csrf_token||csrfToken; document.getElementById('vMsg').textContent=' ✓ Verified — you are signed in.'; location.hash='#/account'; render(); }
  catch(err){ document.getElementById('vMsg').textContent=' ✗ '+err.message; } };
// ---- Dashboards v2 (2026-11-20): glass sidebar shell ---------------------
// Every account dashboard (admin / manager / staff) now opens as a sidebar
// of feature buttons; tapping one shows only that section, arranged
// systematically inside. Same API calls, same rules, same actions as the
// old FoodScope v1 panels — only the layout changed. Sections switch with
// a fade/slide animation and no refetch; data actions still re-render.
let dashAdmin = 'overview', dashMgr = 'overview';
let adminData = null, adminMy = 0, mgrData = null, mgrMy = 0, mgrPlans = null;

function dashShell(title, sub, items, active, goFn, content){
  return `<div class="dash-wrap"><div class="dash-head"><h1>${esc(title)}</h1><p class="muted">${esc(sub)}</p></div>
  <div class="dash"><aside class="dash-side" role="tablist" aria-label="Dashboard sections">${items.map(it=>`<button type="button" role="tab" aria-selected="${it[0]===active}" ${it[0]===active?'aria-current="page"':''} class="${it[0]===active?'active':''}" onclick="${goFn}('${it[0]}')"><span class="dot"></span><span class="dash-tab-label">${esc(it[1])}</span>${it[2]?` <span class="side-count">${it[2]}</span>`:''}</button>`).join('')}</aside>
  <div class="dash-main">${content}</div></div></div>`;
}
window.dashGo = (k)=>{ dashAdmin = k; if(adminData) paintAdmin(); };
window.dashMgrGo = (k)=>{ dashMgr = k; if(mgrData) paintManager(); };

async function renderManager(my){ my = my ?? ++renderSeq; mgrMy = my;
  if(!me){ app.innerHTML='<h1>Login</h1><div class="panel"><p>Log in with your email and password. Your Profile will show your restaurant dashboard and next steps.</p><p>New restaurant owner? <a href="#/register">Register — “I own a restaurant”</a>.</p><p><a class="btn" href="#/login">Login</a> <a class="btn" href="#/register" style="background:#fff;color:var(--green-dark);border:2px solid var(--green)">Register</a></p></div>'; return; }
  if(me.role==='staff'){
    const j0=await api('GET','/api/manager/vendors').catch(e=>({error:e.message}));
    if(j0.error){ paint(my, `<div class="err">${esc(j0.error)}</div>`); return; }
    const chosenS=Number(sessionStorage.getItem('zaiqa-mgr-vendor')||0); const sv=normalizeVendor((j0.vendors||[]).find(v=>Number(v.id)===chosenS)||(j0.vendors||[])[0]);
    if(!sv){ paint(my, '<p>No vendor assigned to your staff account yet. Ask your manager.</p>'); return; }
    const ordJ=await api('GET','/api/manager/order-intents').catch(()=>({order_intents:[]}));
    const myOrders=(ordJ.order_intents||[]).filter(o=>Number(o.vendor_id)===Number(sv.id));
    const nextOf={sent_to_whatsapp:'confirmed',confirmed:'preparing',preparing:'on_the_way',on_the_way:'delivered'};
    const ordersHtml=`<div class="panel"><h3>Orders — ${esc(sv.name)}</h3><p class="muted">Update each order as it moves. The customer sees the new status in My orders / Track order.</p>${myOrders.length?myOrders.map(o=>`<p><b>ZQ-${o.id}</b> ${esc(o.customer_name)} ${esc(o.customer_phone)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — <b>${esc(statusLabel(o))}</b> ${nextOf[o.status]?`<button class="small" onclick="orderNext(${o.id},'${nextOf[o.status]}')">Mark ${nextOf[o.status].replace(/_/g,' ')}</button>`:''} ${['sent_to_whatsapp','confirmed'].includes(o.status)?`<button class="small ghost" onclick="orderNext(${o.id},'cancelled')">Cancel</button>`:''}<br><span class="muted">${esc(o.delivery_address)}</span></p>`).join(''):'<p class="muted">No orders yet. New WhatsApp orders will appear here.</p>'}</div>`;
    const menuHtml = `<div class="panel"><h3>Menu availability — ${esc(sv.name)}</h3><p class="muted">Staff can change dish availability and order status for the assigned restaurant only.</p>${sv.menu.map(m=>`<div class="menu-item"><span>${esc(m.name)} — PKR ${m.price_pkr}</span><span>${m.available?'Available':'Unavailable'} <button class="small" aria-pressed="${m.available}" onclick="staffToggle(${m.id},${m.available?0:1})">${m.available?'Make unavailable':'Make available'}</button></span></div>`).join('')}</div>`;
    paint(my, dashShell('Staff', sv.name, [['orders','Orders',myOrders.length],['menu','Menu availability',sv.menu.length]], dashMgr==='menu'?'menu':'orders', 'dashStaffGo', dashMgr==='menu'?menuHtml:ordersHtml));
    window.dashStaffGo = (k)=>{ dashMgr=k; renderManager(); };
    window.staffToggle=async(id,avail)=>{ await api('PATCH','/api/manager/vendors/'+sv.id+'/menu',{menu_item_id:id,available:!!avail}); renderManager(); };
    window.orderNext=async(id,st)=>{ try{ await api('PATCH','/api/manager/order-intents/'+id,{status:st}); renderManager(); }catch(e){ alert(e.message); } };
    return;
  }
  if(me.role!=='manager'){ paint(my, '<p>This panel is for managers. Admins use <a href="#/admin">Admin</a>.</p>'); return; }
  const jv=await api('GET','/api/manager/vendors');
  const chosen=Number(sessionStorage.getItem('zaiqa-mgr-vendor')||0); const mv=normalizeVendor((jv.vendors||[]).find(v=>Number(v.id)===chosen)||(jv.vendors||[])[0]); if(mv) mv._all=(jv.vendors||[]).map(x=>({id:x.id,name:x.name}));
  const j={vendor:mv};
  if(mv){
    const ordJ=await api('GET','/api/manager/order-intents').catch(()=>({order_intents:[]}));
    mv.orders=(ordJ.order_intents||[]).filter(x=>Number(x.vendor_id)===Number(mv.id));
    const [payJ,certJ]=await Promise.all([
      api('GET','/api/manager/payments').catch(()=>({payments:[]})),
      api('GET','/api/manager/certificates').catch(()=>({certificates:[]}))]);
    mv.payments=(payJ.payments||[]).filter(x=>Number(x.vendor_id)===Number(mv.id));
    mv.certificates=certJ.certificates||[];
    // Vercel API has no manager-side list for update requests / listing
    // reports yet; shown empty rather than faked.
    const [urJ,rpJ]=await Promise.all([api('GET','/api/manager/update-requests').catch(()=>({update_requests:[]})),api('GET','/api/manager/reports').catch(()=>({reports:[]}))]); mv.update_requests=(urJ.update_requests||[]).filter(x=>Number(x.vendor_id)===Number(mv.id)); mv.reports=(rpJ.reports||[]).filter(x=>Number(x.vendor_id)===Number(mv.id)); mv.gallery=mv.gallery_all||mv.gallery; mv.certificates=mv.certificates.filter(x=>Number(x.vendor_id)===Number(mv.id));
    const staffJ=await api('GET','/api/manager/staff?vendor_id='+mv.id).catch(()=>({staff:[]})); mv.staff=staffJ.staff||[];
  }
  if(!j.vendor){
    paint(my, `<h1>Restaurant dashboard</h1><p class="muted">No vendor assigned to your account yet. You can submit your own below, or ask the Zaiqa team to assign an existing listing to your email.</p><div class="panel"><h3>Submit your restaurant</h3><form onsubmit="submitVendor(event)">
    <label>Business name</label><input name="name" required>
    <div class="row"><div><label>Category</label><select name="category"><option>Desi</option><option>BBQ</option><option>Karahi</option><option>Fast Food</option><option>Sweets</option><option>Chinese</option><option>Bakery</option><option>Beverages</option></select></div>
    <div><label>City</label><input name="city" required></div></div>
    <label>Area</label><input name="area"><label>Address</label><input name="address">
    <label>Description</label><textarea name="description" rows="3"></textarea>
    <label>Delivery phone</label><input name="delivery_phone"><label>Google Maps URL</label><input name="google_maps_url">
    <label>Primary image URL</label><input name="primary_image_url">
    <div class="row"><div><label><input type="checkbox" name="delivery_enabled" style="width:auto"> Delivery enabled</label></div>
    <div><label>Delivery fee (PKR)</label><input name="delivery_fee_pkr" type="number" value="0"></div>
    <div><label>Min order (PKR)</label><input name="min_order_pkr" type="number" value="0"></div></div>
    <button class="btn" style="margin-top:10px">Submit for review</button><span id="svMsg" class="muted"></span></form></div>`);
    window.submitVendor=async(e)=>{ e.preventDefault(); const f=e.target;
      const body={name:f.name.value,category:f.category.value,city:f.city.value,area:f.area.value,address:f.address.value,description:f.description.value,delivery_phone:f.delivery_phone.value,google_maps_url:f.google_maps_url.value,primary_image_url:f.primary_image_url.value,delivery_enabled:f.delivery_enabled.checked,delivery_fee_pkr:+f.delivery_fee_pkr.value,min_order_pkr:+f.min_order_pkr.value};
      try{ await api('POST','/api/manager/vendors',body); renderManager(); }catch(err){ document.getElementById('svMsg').textContent=' ✗ '+err.message; } };
    return;
  }
  mgrPlans=await fetchPlans();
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
  overview:`${v._all&&v._all.length>1?`<p><label>Restaurant</label><select onchange="sessionStorage.setItem('zaiqa-mgr-vendor',this.value);renderManager()">${v._all.map(x=>`<option value="${x.id}"${Number(x.id)===Number(v.id)?' selected':''}>${esc(x.name)}</option>`).join('')}</select></p>`:''}${v.status==='approved'&&!v.is_public&&!v.is_sample?'<div class="err">Your listing is approved but NOT public yet — it needs an active plan. Pay for a plan below and wait for Zaiqa approval.</div>':''}<p><span class="badge plan">${esc(v.status)}</span> <span class="badge">${esc(v.subscription_plan||'No plan yet')}</span> ${v.subscription_started_at?`<span class="badge">Plan from ${esc(v.subscription_started_at.slice(0,10))}</span>`:''} ${v.subscription_expires_at?`<span class="badge">Subscription until ${esc(v.subscription_expires_at.slice(0,10))}</span>`:''} ${v.subscription_pending_days?`<span class="badge">Plan paid: ${v.subscription_pending_days} day(s) banked — clock starts on Zaiqa approval</span>`:''}</p>
  <div class="cards"><div class="card"><div class="num">${v.menu.length}</div><div class="lbl">Menu items</div></div><div class="card"><div class="num">${v.reviews.length}</div><div class="lbl">Reviews</div></div><div class="card"><div class="num">${v.payments.filter(p=>p.status==='approved').reduce((a,p)=>a+p.amount_pkr,0).toLocaleString()}</div><div class="lbl">PKR approved payments</div></div><div class="card"><div class="num">${pendingPay}</div><div class="lbl">Payments pending</div></div></div>
  <div class="panel"><h3>Your listing at a glance</h3><p><b>${esc(v.name)}</b> · ${esc(v.category)} · ${esc(v.city)} · ${esc(v.area||'')}</p><p class="muted">${esc(v.description||'')}</p><p>${statusLine(v)} · Delivery ${v.delivery_enabled?'enabled':'off'} · ${esc(v.payment_methods||'Cash on Delivery')}</p><p><a class="btn" href="#/vendor/${v.id}">View public page</a> <a class="btn" href="#/offers" style="background:#fff;color:var(--green-dark);border:2px solid var(--green)">See plans</a></p></div>
  ${pendingPay||pendingReq?`<div class="panel"><h3>Needs your attention</h3>${pendingPay?`<p>${pendingPay} payment(s) waiting for Zaiqa approval.</p>`:''}${pendingReq?`<p>${pendingReq} update request(s) waiting for Zaiqa approval.</p>`:''}</div>`:''}`,
  details:`<div class="panel"><h3>Edit details</h3><p class="muted">Description, area, address, city, category, open/closed and delivery settings change here instantly. Name, maps link, delivery phone, images need a Zaiqa-approved update request (see Update requests).</p>
  <form onsubmit="editDetails(event,${v.id})">
    <div class="row"><div><label>Category</label><select name="category">${catOpts}</select></div>
    <div><label>City</label><input name="city" value="${esc(v.city)}" required></div></div>
    <label>Area</label><input name="area" value="${esc(v.area||'')}">
    <label>Address</label><input name="address" value="${esc(v.address||'')}">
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
  <h4>Menu</h4>${v.menu.map(m=>`<div class="menu-item"><span>${esc(m.name)} — PKR ${m.price_pkr}</span><span>${m.available?'Available':'Unavailable'} <button class="small" aria-pressed="${m.available}" onclick="mgrToggle(${m.id},${m.available?0:1})">${m.available?'Make unavailable':'Make available'}</button> <button class="small danger" onclick="mgrDelete(${m.id})">Delete</button></span></div>`).join('')}</div>`,
  payments:`<div class="panel"><h3>Subscription payment</h3><form onsubmit="payPlan(event,${v.id})">
    <div class="row"><div><label>Plan</label><select name="plan" ${hasPlans?'':'disabled'}>${hasPlans?Object.keys(plansJ.plans).map(n=>`<option>${esc(n)}</option>`).join(''):'<option>No plans published</option>'}</select></div>
    <div><label>Method</label><select name="method" ${plansJ&&plansJ.methods&&plansJ.methods.length?'':'disabled'}>${(plansJ&&plansJ.methods||[]).map(m=>`<option>${esc(m)}</option>`).join('')||'<option>No methods published</option>'}</select></div>
    <div><label>Reference / transaction ID</label><input name="reference_text" required></div></div>
    <label>Note for Zaiqa (optional — e.g. sent from my JazzCash)</label><input name="note">
    <label>Payment proof file (PNG/JPEG/PDF, under 5 MB, optional)</label><input name="proof_file" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf">
    <p class="muted">${esc(planLine)}. We check every proof before approving it.</p>
    <button class="btn" ${hasPlans&&plansJ.methods&&plansJ.methods.length?'':'disabled'}>Submit payment</button><span id="payMsg" class="muted"></span></form>
    <h4>Payments</h4>${v.payments.map(p=>`<p>${esc(p.plan)}${p.plan_days?' ('+p.plan_days+' days)':''} — PKR ${p.amount_pkr} — ${esc(p.method)} — ref ${esc(p.reference_text||'')} — <b>${esc(p.status)}</b>${p.admin_note?' — '+esc(p.admin_note):''}</p>`).join('')||'<p class="muted">No payments yet. Choose a plan above, pay Zaiqa by JazzCash/Easypaisa/bank, then submit the reference — your plan starts after we verify it.</p>'}</div>`,
  requests:`<div class="panel"><h3>Sensitive-field update request</h3><p class="muted">Name, Google Maps URL, delivery phone, image URLs can only change after Zaiqa approval.</p>
  <form onsubmit="updateReq(event,${v.id})"><label>New business name (optional)</label><input name="name"><label>New delivery / WhatsApp phone (optional)</label><input name="delivery_phone" placeholder="03xxxxxxxxx"><label>New Google Maps URL (optional)</label><input name="google_maps_url"><label>Main photo URL (optional)</label><input name="primary_image_url" placeholder="https://…"><label>Banner photo URL (optional)</label><input name="banner_url" placeholder="https://…"><button class="btn" style="margin-top:10px">Request update</button><span id="urMsg" class="muted"></span></form>
  <h4>Update requests</h4>${v.update_requests.length?v.update_requests.map(r=>`<p>#${r.id} — ${esc(r.status)} — ${esc(r.fields_json)}${r.admin_note?' — '+esc(r.admin_note):''}</p>`).join(''):'<p class="muted">No update requests yet.</p>'}</div>`,
  certificates:`<div class="panel"><h3>Certificates</h3><form onsubmit="addCert(event,${v.id})"><label>Certificate type</label><input name="cert_type" required placeholder="e.g. Food Licence"><label>Certificate file (PNG/JPEG/PDF, under 5 MB, optional)</label><input name="cert_file" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf"><button class="btn" style="margin-top:10px">Submit certificate</button><span id="certMsg" class="muted"></span></form>
  <p class="muted">Certificate files stay private (you + Zaiqa admin). An approved certificate shows as a badge on your public page — the file itself is never public.</p>
  ${v.certificates.map(c=>`<p>${esc(c.cert_type)} — <b>${esc(c.status)}</b>${c.admin_note?' — '+esc(c.admin_note):''}${c.file_url?` <a href="${esc(c.file_url)}" target="_blank" rel="noopener">View file</a>`:''}</p>`).join('')||'<p class="muted">No certificates yet.</p>'}</div>`,
  gallery:`<div class="panel"><h3>Gallery photo (needs Zaiqa approval before it shows publicly)</h3><form onsubmit="addGallery(event)">
  <label>Upload a photo (PNG/JPEG/WebP, under 5 MB)</label><input name="photo_file" type="file" accept=".png,.jpg,.jpeg,.webp">
  <label>…or paste an image URL</label><input name="url" placeholder="https://…"><label>Caption</label><input name="caption"><button class="btn" style="margin-top:10px">Submit gallery photo</button><span id="galMsg" class="muted"></span></form>
  <h4>Gallery</h4><div class="gallery-row">${v.gallery.map(g=>`<figure class="gallery-fig">${imgTag(g.url,'',g.caption||'Gallery photo')}<figcaption>${esc(g.caption||'')} ${esc(g.status||'')}</figcaption></figure>`).join('')||'<p class="muted">No gallery photos yet.</p>'}</div></div>`,
  reviews:`<div class="panel"><h3>Reviews for ${esc(v.name)}</h3>${v.reviews.length?v.reviews.map(r=>`<p><b>${esc(r.customer_name||'Customer')}</b> — ★ ${esc(r.overall)}/5 — ${esc(r.comment||'')} <span class="muted">${esc(String(r.created_at||'').slice(0,10))}</span></p>`).join(''):'<p class="muted">No reviews yet.</p>'}</div>`,
  reports:`<div class="panel"><h3>Reports about your listing</h3>${v.reports.length?v.reports.map(r=>`<p>#${r.id} — ${esc(r.type)} — ${esc(r.status)} — ${esc(r.message)}</p>`).join(''):'<p class="muted">No reports about your listing.</p>'}</div>`,
  orders:`<div class="panel"><h3>Orders</h3><p class="muted">Move each order forward as you confirm, prepare and deliver it. Customers see the status in My orders / Track order, and can review only after delivery.</p>${(v.orders||[]).length?v.orders.map(o=>{const nx={sent_to_whatsapp:'confirmed',confirmed:'preparing',preparing:'on_the_way',on_the_way:'delivered'}[o.status];return `<p><b>ZQ-${o.id}</b> ${esc(o.customer_name)} ${esc(o.customer_phone)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — ${esc(o.payment_method)} — <b>${esc(statusLabel(o))}</b> ${nx?`<button class="small" onclick="mgrOrderNext(${o.id},'${nx}')">Mark ${nx.replace(/_/g,' ')}</button>`:''} ${['sent_to_whatsapp','confirmed'].includes(o.status)?`<button class="small ghost" onclick="mgrOrderNext(${o.id},'cancelled')">Cancel</button>`:''}<br><span class="muted">${esc(o.delivery_address)}</span></p>`;}).join(''):'<p class="muted">No orders yet. When a customer orders on WhatsApp, the order appears here for status updates.</p>'}</div>`,
  staff:`<div class="panel"><h3>Your staff</h3>
  ${(v.staff||[]).length?v.staff.map(u=>`<p><b>${esc(u.name)}</b> (${esc(u.email)}) — ${u.setup_pending?'setup code pending — not activated yet':u.status==='suspended'?'suspended':'active'} <button class="small danger" type="button" onclick="revokeStaff(${u.id},'${esc(u.name).replace(/'/g,'')}')">Revoke access</button></p>`).join(''):'<p class="muted">No staff yet. Add a staff member below — they only see orders and dish availability for this restaurant.</p>'}
  <p class="muted">Revoking removes their access to this restaurant at once and signs them out. If they have no other restaurant, their account is suspended.</p></div>
  <div class="panel"><h3>Add staff (orders + dish availability only, for this vendor)</h3><form onsubmit="addStaff(event)"><label>Staff name</label><input name="name" required><label>Staff email</label><input name="email" type="email" required><p class="muted">A setup code is emailed to the staff member; they set their own password from the Register page. Code expired? They can request a new setup code there.</p><button class="btn" style="margin-top:10px">Add staff</button><span id="staffMsg" class="muted"></span></form>
  <p class="muted">Staff can update order status and dish availability for your restaurant only — no prices, payments or settings.</p></div>`,
  };
  const items=[['overview','Overview'],['orders','Orders',(v.orders||[]).filter(o=>!['delivered','cancelled'].includes(o.status)).length||null],['menu','Menu',v.menu.length],['gallery','Gallery'],['details','My details'],['hours','Opening hours'],['payments','Payments',pendingPay||null],['requests','Update requests',pendingReq||null],['certificates','Certificates'],['reviews','Reviews',v.reviews.length||null],['reports','Reports'],['staff','Staff']];
  paint(my, dashShell('Restaurant dashboard', v.name, items, dashMgr in secs ? dashMgr : 'overview', 'dashMgrGo', secs[dashMgr in secs ? dashMgr : 'overview']));
  animateCounters();
  window.mgrOrderNext=async(id,st)=>{ try{ await api('PATCH','/api/manager/order-intents/'+id,{status:st}); renderManager(); }catch(e){ alert(e.message); } };
  window.editDetails=async(e,id)=>{ e.preventDefault(); const f=e.target;
    try{ await api('PATCH','/api/manager/vendors/'+id,{category:f.category.value,city:f.city.value,area:f.area.value,address:f.address.value,description:f.description.value,open:f.open.checked,delivery_enabled:f.delivery_enabled.checked,delivery_fee_pkr:+f.delivery_fee_pkr.value,min_order_pkr:+f.min_order_pkr.value,delivery_time:f.delivery_time.value,halal_declared:f.halal_declared.checked,payment_methods:['Cash on Delivery','JazzCash','Easypaisa','Bank Transfer'].filter(m=>f['pay_'+m].checked).join(', ')||'Cash on Delivery'});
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
  window.addMenu=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const body={name:f.name.value,price_pkr:+f.price_pkr.value,category:f.category.value,description:f.description.value,available:f.available.checked};
      const file=f.photo_file.files[0];
      if(file){ const up=await uploadFile('menu',file); body.image_url=up.url; }
      await api('POST','/api/manager/vendors/'+v.id+'/menu',body); renderManager(); }
    catch(err){ const m=document.getElementById('menuMsg'); if(m) m.textContent=' ✗ '+err.message; else alert(err.message); } };
  window.mgrToggle=async(id,avail)=>{ await api('PATCH','/api/manager/vendors/'+v.id+'/menu',{menu_item_id:id,available:!!avail}); renderManager(); };
  window.mgrDelete=async(id)=>{ const vals=await openFormModal('Delete this dish from the menu?', [], 'Delete'); if(!vals) return; await api('DELETE','/api/manager/vendors/'+v.id+'/menu',{menu_item_id:id}); renderManager(); };
  window.addCert=async(e,id)=>{ e.preventDefault(); const f=e.target;
    try{ const body={cert_type:f.cert_type.value,vendor_id:id};
      const file=f.cert_file.files[0];
      if(file){ const up=await api('POST','/api/uploads',{kind:'certificate',content_base64:await fileToBase64(file)}); body.file_key=up.key; }
      await api('POST','/api/manager/certificates',body); renderManager(); }catch(err){ document.getElementById('certMsg').textContent=' ✗ '+err.message; } };
  window.saveHours=async(e,id)=>{ e.preventDefault(); const f=e.target;
    const hours=[];
    for(let d=0; d<7; d++){ hours.push({day_of_week:d, closed:f['closed_'+d].checked, open_time:f['open_'+d].value, close_time:f['close_'+d].value}); }
    try{ await api('PUT','/api/manager/vendors/'+id+'/hours',{hours}); document.getElementById('hoursMsg').textContent=' ✓ Hours saved.'; renderManager(); }
    catch(err){ document.getElementById('hoursMsg').textContent=' ✗ '+err.message; } };
}
async function renderAdmin(my){ my = my ?? ++renderSeq; adminMy = my;
  if(!me){ app.innerHTML='<h1>Admin sign-in</h1><div class="panel"><p>This area is for the Zaiqa team only. Managers and staff sign in from their own pages.</p><p><a class="btn" href="#/login">Admin log in</a> <a class="btn ghost" href="#/admin-setup">First-time admin setup</a></p></div>'; return; }
  if(me.role!=='owner'){ app.innerHTML='<div class="err">This area is for the Zaiqa team only.</div>'; return; }
  const [lreports, vendors, pays, reqs0, reviews, certs, gallery, users, contacts, plans, auditJ, ordersJ] = await Promise.all([
    api('GET','/api/admin/reports'), api('GET','/api/admin/vendors'), api('GET','/api/admin/payments'),
    api('GET','/api/admin/update-requests'), api('GET','/api/admin/reviews'),
    api('GET','/api/admin/certificates'), api('GET','/api/admin/gallery'), api('GET','/api/admin/users'), api('GET','/api/admin/contacts'),
    api('GET','/api/admin/plans'), api('GET','/api/admin/audit-log').catch(()=>({log:[]})), api('GET','/api/admin/order-intents').catch(()=>({order_intents:[]})),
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
  const activity={activity:Object.entries(byDay).sort().slice(-14).map(([d,n])=>({d,n}))};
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
  adminData={rep, vendors, pays, reqs, reviews, auditLog, certs, gallery, users, contacts, activity, lreports, plans, ordersJ};
  paintAdmin();
}
function paintAdmin(){
  const my=adminMy, d=adminData; if(!d) return;
  const {rep, vendors, pays, reqs, reviews, auditLog, certs, gallery, users, contacts, activity, lreports, plans, ordersJ}=d;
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
  <div class="panel"><h3>Recent activity — reviews per day (last 14 days)</h3><p>${activity.activity.map(a=>`${esc(a.d)}: ${a.n}`).join(' · ')||'No reviews yet.'}</p></div>
  <div class="panel"><h3>Top 5 by rating</h3><div class="table-wrap"><table><tr><th>Vendor</th><th>City</th><th>Avg</th><th>Reviews</th></tr>${rep.top_by_rating.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.city)}</td><td>${x.avg_overall}</td><td>${x.n}</td></tr>`).join('')||'<tr><td colspan="4">No rated vendors yet</td></tr>'}</table></div>
  <h3>Top 5 by review count</h3><div class="table-wrap"><table><tr><th>Vendor</th><th>City</th><th>Reviews</th><th>Avg</th></tr>${rep.top_by_review_count.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.city)}</td><td>${x.n}</td><td>${x.avg_overall}</td></tr>`).join('')||'<tr><td colspan="4">None yet</td></tr>'}</table></div>
  <h3>Category totals</h3><p>${rep.category_totals.map(c=>`${esc(c.category)}: ${c.n}`).join(' · ')}</p>
  <p>Listing reports pending: <b>${t.listing_reports_pending||0}</b></p></div>`,
  vendors:`<div class="panel"><h3>Restaurants</h3><p class="muted">A real restaurant is public only when it is <b>approved</b> AND has an <b>active plan</b>. Normal flow: manager chooses and pays for a plan, you verify it in <b>Payments</b>. Approved with no active plan = <b>Not public</b>. Only after payment is verified outside Payments (or for a complimentary plan), click <b>Assign plan</b> here — a reason is required and audited. <b>SAMPLE exception:</b> sample listings are shown publicly for demonstration with ordering off and need no plan. Managers only see their own restaurant.</p><div class="table-wrap"><table><tr><th>Name</th><th>City</th><th>Status</th><th>Plan</th><th>Manager</th><th>Actions</th></tr>${vendors.vendors.map(v=>`<tr><td>${esc(v.name)}</td><td>${esc(v.city)}</td><td>${esc(v.status)}</td><td>${(v.is_sample||v.is_demo)?'<b>SAMPLE — no plan needed</b><br><span class=muted>Public exception · ordering off</span>':esc(v.subscription_plan||'No plan')+(v.subscription_expires_at?'<br><span class=muted>until '+esc(v.subscription_expires_at.slice(0,10))+'</span>':'')+(v.subscription_pending_days?'<br><span class=muted>'+v.subscription_pending_days+' paid day(s) banked — clock starts on approval</span>':'')+(v.status==='approved'&&!v.is_public?'<br><b>Not public — needs active plan</b>':v.is_public?'<br><span class=muted>Public — active plan</span>':'<br><span class=muted>Not public</span>')}</td><td>${v.manager_id?('Manager #'+v.manager_id):'Unassigned'}</td><td>
    ${v.status==='pending'||v.status==='pending_update'?`<button class="small" onclick="adminVendor(${v.id},'approve')">Approve</button> <button class="small ghost" onclick="adminVendorReason(${v.id},'reject')">Reject</button>`:''}
    ${v.status==='approved'?`<span class="badge">Approved</span> <button class="small danger" onclick="adminVendorReason(${v.id},'suspend')">Suspend</button>`:''}
    ${v.status==='suspended'?`<span class="badge">Suspended</span> <button class="small" onclick="adminVendor(${v.id},'approve')">Unsuspend (approve)</button>`:''}
    ${v.status==='rejected'?`<span class="badge">Rejected</span> <button class="small" onclick="adminVendor(${v.id},'approve')">Approve instead</button>`:''}
    <button class="small" onclick="adminAssign(${v.id})">Assign manager</button>
    <button class="small" onclick="adminAssignStaff(${v.id})">Assign staff</button>
    ${(v.is_sample||v.is_demo)?'<span class="badge">SAMPLE public exception</span>':plans.plans.some(p=>Number(p.published))?`<button class="small" onclick="adminAssignPlan(${v.id})">Assign plan</button>`:'<button class="small" disabled aria-disabled="true" title="Publish a plan in the Plans tab first">Assign plan (publish a plan first)</button>'}
    <button class="small" ${v.halal_verified?'disabled aria-disabled="true"':''} onclick="adminVerifyHalal(${v.id})">${v.halal_verified?'Halal verified':'Verify halal'}</button>${(v.is_sample||v.is_demo)?` <button class="small" onclick="adminMarkReal(${v.id})">Mark as real (verified)</button> <span class="badge">Sample</span>`:''}
    <button class="small ghost" onclick="adminEmergencyEdit(${v.id})">Emergency rename</button></td></tr>`).join('')}</table></div>
  <p class="muted">Emergency rename needs a safety reason (5+ characters).</p></div>`,
  managers:`<div class="panel"><h3>Create an account</h3><p class="muted">Create manager, staff or customer accounts directly with a password — no email code needed. Staff can be assigned to a vendor ID; a manager assigned to a vendor ID becomes its manager.</p>
  <form onsubmit="adminCreateAccount(event)"><div class="row"><div><label>Role</label><select name="role"><option value="manager">Manager</option><option value="staff">Staff</option><option value="customer">Customer</option></select></div>
  <div><label>Name</label><input name="name" required></div><div><label>Email</label><input name="email" type="email" required></div>
  <div><label>Password (8+ characters)</label><input name="password" type="password" autocomplete="new-password" minlength="8" required></div>
  <div><label>Vendor ID (optional)</label><input name="vendor_id" type="number" min="1"></div></div>
  <button class="btn" style="margin-top:10px">Create account</button><span id="cmMsg" class="muted"></span></form></div>
  <div class="panel"><h3>Users</h3><p class="muted">Suspend = deactivate (sign-in blocked, sessions revoked). Delete removes the account; a manager's listings stay, unassigned and offline. Password reset is by the user via Forgot password.</p><label>Search accounts</label><input id="acctSearch" placeholder="name, email or role" oninput="document.querySelectorAll('[data-acct]').forEach(el=>el.style.display=el.dataset.acct.toLowerCase().includes(this.value.toLowerCase())?'':'none')">${users.users.map(u=>`<p data-acct="${esc(u.name+' '+u.email+' '+u.role)}">#${u.id} ${esc(u.name)} (${esc(u.email||u.phone||'')}) — ${esc(u.role)} — ${esc(u.status)} ${u.role!=='owner'?`<button class="small ghost" ${u.status==='suspended'?'disabled aria-disabled="true"':''} onclick="adminUser(${u.id},'suspend')">${u.status==='suspended'?'Suspended':'Suspend'}</button> <button class="small" ${u.status==='active'?'disabled aria-disabled="true"':''} onclick="adminUser(${u.id},'activate')">${u.status==='active'?'Active':'Activate'}</button> <button class="small danger" onclick="adminDeleteUser(${u.id})">Delete</button>`:''}</p>`).join('')}</div>
  <div class="panel"><h3>Clean old test accounts</h3><p class="muted">Deletes only manager/staff/customer accounts that look like test/demo/sample accounts. Listings are kept and unassigned; your admin account is never touched.</p><p class="muted"><b>Test-residue cleanup order:</b> 1) Vendors: suspend TEST listings (test-named ones are already hidden publicly). 2) Plans: unpublish any TEST plan. 3) Orders/Reviews: check TEST orders/reviews and soft-delete test reviews. 4) Here: delete old test accounts. 5) Audit log: confirm the cleanup entries. SAMPLE listings stay labelled with ordering off unless you convert one with Mark as real.</p>
  <button class="btn danger" onclick="adminDeleteTestAccounts()">Delete old test accounts</button><span id="dtMsg" class="muted"></span></div>`,
  plans:`<div class="panel"><h3>Subscription plans — published by you</h3><p class="muted">Only published plans appear on the public Plans &amp; pricing page and can be bought by restaurant managers. Unpublishing a plan stops new sales; payments already submitted for it still work.</p>
  ${plans.plans.map(p=>`<p>#${p.id} <b>${esc(p.name)}</b> — ${p.days} days — PKR ${p.price_pkr} — ${p.published?'Published (managers can buy)':'Draft / unpublished (hidden, cannot be bought)'}${p.description?' — '+esc(p.description):''} <button class="small" onclick="adminPlanEdit(${p.id},${p.days},${p.price_pkr})">Edit</button> <button class="small" onclick="adminPlanToggle(${p.id},${p.published?0:1})">${p.published?'Unpublish':'Publish'}</button></p>`).join('')||'<p class="muted">No plans yet.</p>'}
  <form onsubmit="adminCreatePlan(event)"><div class="row"><div><label>New plan name</label><input name="name" required placeholder="e.g. Starter"></div><div><label>Days</label><input name="days" type="number" min="1" max="365" required value="30"></div><div><label>Price (PKR)</label><input name="price_pkr" type="number" min="0" required value="500"></div>
  <div><label>Description (optional)</label><input name="description" placeholder="e.g. For new restaurants"></div>
  <div><label><input type="checkbox" name="published" style="width:auto" checked> Publish now (untick = draft)</label></div></div>
  <button class="btn" style="margin-top:10px">Add plan</button><span id="planMsg" class="muted"></span></form></div>`,
  payments:`<div class="panel"><h3>Payments — verify before a plan starts</h3><p class="muted">Manual payments only (no card gateway): check the reference/proof against your JazzCash/Easypaisa/bank, then Approve — the plan starts that day if the restaurant is approved; before approval the days are banked and the clock starts on approval. Reject needs a reason the manager can see.</p>${pays.payments.map(p=>`<p>#${p.id} Manager #${p.manager_id} · Vendor #${p.vendor_id||'—'} — ${esc(p.plan)}${p.plan_days?' ('+p.plan_days+' days)':''} PKR ${Number(p.amount_pkr).toLocaleString()} — ${esc(p.method)} — ref <b>${esc(p.reference_text||'')}</b>${p.note?' — '+esc(p.note):''} — <b>${esc(p.status)}</b> ${p.proof_path?`<a href="/api/uploads?key=${encodeURIComponent(p.proof_path)}" target="_blank" rel="noopener">View proof</a>`:''} ${p.status==='pending'?`<button class="small" onclick="adminPay(${p.id},'approve')">${(()=>{const vv=vendors.vendors.find(x=>Number(x.id)===Number(p.vendor_id));return vv&&vv.status==='approved'?'Verify &amp; start plan':'Verify payment (days banked until approval)';})()}</button> <button class="small ghost" onclick="adminPay(${p.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">No payments yet. When a manager pays for a plan and submits the reference/proof, it will appear here for your verification — nothing goes public on payment alone.</p>'}</div>`,
  approvals:`<div class="panel"><h3>Certificates</h3><p class="muted">Files are private (admin + uploading manager). Approving shows a certificate badge on the public page; the file stays private.</p>${certs.certificates.map(c=>`<p>#${c.id} <b>${esc(c.vendor_name||('Vendor #'+c.vendor_id))}</b> — ${esc(c.manager_name||('Manager #'+c.manager_id))}${c.manager_email?' ('+esc(c.manager_email)+')':''} — ${esc(c.cert_type)} — <b>${esc(c.status)}</b>${c.admin_note?' — '+esc(c.admin_note):''} ${c.file_url?`<a href="${esc(c.file_url)}" target="_blank" rel="noopener">View certificate file</a>`:'<span class="muted">no file</span>'} ${c.status==='pending'?`<button class="small" onclick="adminCert(${c.id},'approve')">Approve</button> <button class="small ghost" onclick="adminCert(${c.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">No certificates yet. Manager-submitted certificates will appear here to approve or reject.</p>'}</div>
  <div class="panel"><h3>Gallery images (pending approval)</h3>${gallery.gallery.filter(g=>g.status==='pending').map(g=>`<div class="gallery-fig">${imgTag(g.url,'','Pending gallery photo for vendor '+g.vendor_id)}<p>#${g.id} Vendor #${g.vendor_id} ${esc(g.caption||'')} <button class="small" onclick="adminGallery(${g.id},'approve')">Approve</button> <button class="small ghost" onclick="adminGallery(${g.id},'reject')">Reject</button></p></div>`).join('')||'<p class="muted">No pending gallery images. Manager gallery photos wait here before showing publicly.</p>'}</div>
  <div class="panel"><h3>Update requests</h3>${reqs.requests.map(r=>`<p>#${r.id} Vendor #${r.vendor_id} — ${esc(r.status)} — ${esc(r.fields_json)} ${r.status==='pending'?`<button class="small" onclick="adminUpd(${r.id},'approve')">Approve</button> <button class="small ghost" onclick="adminUpd(${r.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">No update requests. Name/phone/link changes by managers wait here for approval.</p>'}</div>`,
  reports:`<div class="panel"><h3>Listing reports — wrong info / wrong prices</h3>${lreports.reports.map(r=>`<p>#${r.id} Vendor #${r.vendor_id} — ${esc(r.type)} — ${esc(r.status)} — ${esc(r.message)} ${r.status==='pending'?`<button class="small" onclick="adminReport(${r.id},'resolve')">Resolve</button> <button class="small ghost" onclick="adminReport(${r.id},'dismiss')">Dismiss</button>`:''}</p>`).join('')||'<p class="muted">No reports.</p>'}</div>`,
  orders:`<div class="panel"><h3>Order intents (${(ordersJ.order_intents||[]).length})</h3>${(ordersJ.order_intents||[]).map(o=>`<p><b>ZQ-${o.id}</b> Vendor #${o.vendor_id} — ${esc(o.customer_name)} ${esc(o.customer_phone)} — PKR ${Number(o.grand_total_pkr).toLocaleString()} — ${esc(o.payment_method)} — ${esc(statusLabel(o))}<br><span class="muted">${esc(o.delivery_address)}</span></p>`).join('')||'<p class="muted">No orders yet. Customer WhatsApp orders are recorded here; the restaurant updates status (confirmed → preparing → on the way → delivered) from its dashboard.</p>'}</div>`,
  reviews:`<div class="panel"><h3>Reviews — moderation (${reviews.reviews.length})</h3><p class="muted">Reviews come only from delivered orders. Food photos stay hidden until you approve them here.</p>${reviews.reviews.map(r=>`<p>#${r.id} ${esc(r.vendor_name||('Vendor #'+r.vendor_id))} — ${esc(r.customer_name||('Customer #'+r.customer_id))}${Number(r.verified_order)?' · Verified order':''} — ★ ${r.overall==null?'no rating':esc(r.overall)+'/5'} — ${esc(r.status)}${Number(r.flag_count||r.flag_score||0)?' · '+Number(r.flag_count||r.flag_score)+' report(s)':''} — ${esc(String(r.comment||'').slice(0,160))} ${r.photo_url&&r.photo_status==='pending'?`<br>${imgTag(r.photo_url,'review-photo','Customer food photo awaiting approval')} <button class="small" onclick="adminReviewPhoto(${r.id},'photo-approve')">Approve photo</button> <button class="small ghost" onclick="adminReviewPhoto(${r.id},'photo-reject')">Reject photo</button>`:r.photo_status==='approved'?'· Photo approved':r.photo_status==='rejected'?'· Photo rejected':''} ${r.status!=='active'?`<button class="small" onclick="adminReview(${r.id},'restore')">Restore (clears reports)</button>`:''} ${r.status!=='deleted'?`<button class="small ghost" onclick="adminReview(${r.id},'delete')">Soft-delete</button>`:''}</p>`).join('')||'<p class="muted">No reviews yet. After a customer order is marked delivered, their review (and any food photo for your approval) will appear here.</p>'}</div>`,
  messages:`<div class="panel"><h3>Contact messages</h3>${contacts.contacts.map(c=>`<p><b>${esc(c.name)}</b> (${esc(c.email)}) — ${esc(c.subject)}<br>${esc(c.message)}</p>`).join('')||'<p class="muted">No contact messages.</p>'}</div>`,
  audit:`<div class="panel"><h3>Audit log (${auditLog.log.length})</h3>${auditLog.log.length?auditLog.log.map(a=>`<p>#${a.id} <b>${esc(a.action)}</b> — ${esc(a.actor_role||'system')}${a.actor_id?' #'+a.actor_id:''} — ${esc(a.target_type||'')}${a.target_id?' #'+a.target_id:''} ${a.details?'— '+esc(a.details):''} <span class="muted">${esc(String(a.created_at||'').replace('T',' ').slice(0,19))}</span></p>`).join(''):'<p class="muted">No audit entries yet. Admin actions will appear here.</p>'}</div><div class="panel"><h3>Backup export</h3><p class="muted">Download a JSON backup (no passwords/codes/sessions).</p><p><button class="btn" onclick="adminExport()">Download export</button></p></div>`,
  };
  const items=[['overview','Overview'],['vendors','Vendors',pendingVendors||null],['approvals','Approvals',pendingApprovals||null],['plans','Plans'],['payments','Payments',pendingPays||null],['orders','Orders'],['reports','Reports',pendingReports||null],['reviews','Reviews'],['messages','Messages'],['managers','Accounts'],['audit','Audit log']];
  paint(my, dashShell('Admin Dashboard', 'Zaiqa team overview.', items, dashAdmin in secs ? dashAdmin : 'overview', 'dashGo', secs[dashAdmin in secs ? dashAdmin : 'overview']));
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
        password:f.password.value,vendor_id:f.vendor_id.value?Number(f.vendor_id.value):null});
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
}
window.addEventListener('hashchange', render);
{ const ct=document.getElementById('deliverCityText'); if(ct&&state.city) ct.textContent=state.city; }
render();
