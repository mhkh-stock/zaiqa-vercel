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
let cartVendorId = null;
// Cart persists in localStorage so an app update restart (and any
// reload) keeps the user's cart exactly as it was.
function saveCart(){ try{ localStorage.setItem('zaiqa-cart',JSON.stringify({vendorId:cartVendorId,items:cart})); }catch(e){} }
try{ const savedCart=JSON.parse(localStorage.getItem('zaiqa-cart')||'null');
  if(savedCart&&savedCart.items){ cartVendorId=savedCart.vendorId||null;
    for(const [k,v] of Object.entries(savedCart.items)){ const q=Math.min(20,Math.max(0,Number(v)||0)); if(q) cart[k]=q; } } }catch(e){}
const DAY_NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const FALLBACK_IMG = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800';
const CAT_PHOTOS = {
  'All': 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=200',
  'Desi': 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=200',
  'BBQ': 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=200',
  'Karahi': 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=200',
  'Fast Food': 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=200',
  'Sweets': 'https://images.unsplash.com/photo-1551024506-0bccd828d307?w=200',
  'Chinese': 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?w=200',
  'Bakery': 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=200',
  'Beverages': 'https://images.unsplash.com/photo-1544145945-f90425340c7e?w=200',
};
const DEAL_PHOTOS = {
  'Basic': 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800',
  'Premium': 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=800',
  'Featured': 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=800',
};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function safeUrl(u){ try{ const x=new URL(String(u||'')); return (x.protocol==='https:'||x.protocol==='http:')?x.href:''; }catch(e){ return ''; } }
function imgTag(src, cls, alt){
  return `<img src="${esc(src||FALLBACK_IMG)}" class="${cls||''}" alt="${esc(alt||'Food photo')}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">`;
}
function halalBadge(v){
  if(v.halal_verified) return '<span class="badge halal">✓ Halal verified by Zaiqa</span>';
  if(v.halal_declared) return '<span class="badge">Halal — as listed by restaurant (not independently verified)</span>';
  return '<span class="badge warn">Halal status not verified</span>';
}
function vendorVisual(v, cls){
  if(v.primary_image_url) return imgTag(v.primary_image_url, cls||'vimg', v.name);
  const initial=esc((v.category||'Z').trim()[0]||'Z');
  return `<div class="vendor-placeholder ${cls||''}" role="img" aria-label="${esc(v.name)} — no photo provided"><span class="vp-initial">${initial}</span><span class="vp-label">${esc(v.category||'Food')} · ${esc(v.city||'Pakistan')}<br><small>No photo provided${v.is_sample?' · SAMPLE':''}</small></span></div>`;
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
    food: null, hygiene: null, value: null, delivery: null };
  if(Array.isArray(v.payment_methods)) v.payment_methods = v.payment_methods.join(', ');
  if(v.is_demo === undefined) v.is_demo = !!v.is_sample;
  if(v.hours_today){
    if(v.open_now && v.hours_today.close_time) v.closes_at = v.hours_today.close_time;
    if(!v.open_now && v.hours_today.open_time) v.opens_at = v.hours_today.open_time;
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
  for(const pl of j.plans) plans[pl.name] = { days: pl.days, price: pl.price_pkr };
  return { plans, methods: j.methods };
}
async function api(method, path, body){
  const opts = { method, credentials:'include', headers:{'Content-Type':'application/json'} };
  if(['POST','PATCH','PUT','DELETE'].includes(method)){
    const exempt = ['/api/auth/login','/api/auth/register-customer','/api/auth/verify','/api/auth/request-code','/api/auth/login-verify','/api/auth/manager-setup','/api/auth/forgot-password','/api/auth/reset-password'].includes(path);
    if(!exempt){ if(!csrfToken) await getCsrf(); opts.headers['X-CSRF-Token']=csrfToken; }
    if(body!==undefined) opts.body = JSON.stringify(body);
  }
  const r = await fetch(path, opts);
  const j = await r.json().catch(()=>({error:'Bad response'}));
  if(!r.ok) throw new Error(j.error || ('Request failed ('+r.status+')'));
  return j;
}
async function refreshMe(){
  try{ const j = await fetch('/api/auth/me',{credentials:'include'}).then(r=>r.json()); me=j.user; csrfToken=j.csrf_token||csrfToken; }catch(e){ me=null; }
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
    if(me.role === 'owner'){
      const rep = await api('GET','/api/admin/vendors');
      if((rep.vendors||[]).some(v=>v.status==='pending'||v.status==='pending_update')) dot.hidden = false;
    } else if(me.role === 'manager'){
      const j = await api('GET','/api/manager/payments');
      if((j.payments||[]).some(p=>p.status==='pending')) dot.hidden = false;
    }
  }catch(e){ /* bell dot is best-effort only */ }
}
document.getElementById('bellBtn').onclick = ()=>{
  location.hash = me ? '#/account' : '#/login';
};
async function logout(){ try{ await api('POST','/api/auth/logout',{}); }catch(e){} me=null; location.hash='#/'; render(); }
function animateCounters(){
  document.querySelectorAll('[data-count]').forEach(el=>{
    const target=Number(el.dataset.count)||0; let cur=0;
    const step=()=>{ cur+=Math.max(1,Math.round(target/25)); if(cur>=target) el.textContent=target; else { el.textContent=cur; requestAnimationFrame(step); } };
    step();
  });
}
function drawChart(canvas, labels, values){
  if(!canvas) return; const ctx=canvas.getContext('2d');
  const W=canvas.width=canvas.offsetWidth*2, H=canvas.height=440;
  ctx.clearRect(0,0,W,H); ctx.fillStyle='#e6f4e3'; ctx.fillRect(0,0,W,H);
  const max=Math.max(1,...values); const bw=W/(values.length*1.6);
  values.forEach((v,i)=>{ const h=(v/max)*(H-90); const x=20+i*(bw*1.6)+10;
    ctx.fillStyle='#43a047'; ctx.fillRect(x,H-50-h,bw,h);
    ctx.fillStyle='#1d241a'; ctx.font='22px sans-serif'; ctx.fillText(String(v),x,H-60-h);
    ctx.fillStyle='#6b7280'; ctx.font='20px sans-serif'; ctx.fillText(String(labels[i]),x,H-18);
  });
}
function stars(n){ if(n==null) return '<span class="muted">No ratings yet</span>'; return '<span class="stars">★ '+n+'/5</span>'; }
const app=document.getElementById('app');
// Render generation: a slow page must never paint over a newer one.
// render() bumps renderSeq on every navigation; each async page checks
// its token right before writing #app and bails if a newer render began.
let renderSeq = 0;
function paint(my, html){ if (my === renderSeq) app.innerHTML = html; }

function setActiveNav(){
  const hash=(location.hash.replace(/^#\//,'')||'').split('/')[0];
  const map={'':'home','vendor':'home','offers':'offers','manager':'manager','account':'profile','login':'profile','register':'profile','saved':'saved'};
  const active=map[hash]||'home';
  document.querySelectorAll('[data-bnav]').forEach(a=>{ a.classList.toggle('active', a.dataset.bnav===active); });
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
terms:'Terms of Use — Zaiqa',saved:'Saved places — Zaiqa',offers:'Plans — Zaiqa',
login:'Log in — Zaiqa',register:'Register — Zaiqa','forgot-password':'Forgot password — Zaiqa','reset-password':'Reset password — Zaiqa',account:'My account — Zaiqa',
manager:'Manager — Zaiqa',staff:'Staff — Zaiqa',admin:'Admin — Zaiqa',vendor:'Restaurant — Zaiqa'};
async function render(){
  const my = ++renderSeq;
  // Clear the old page at once: without this, the previous page stays
  // visible while refreshMe() + the new page's fetches are still running
  // (seen as a stale-render flash when tapping Home from another page).
  // A short loading line keeps the area from collapsing empty meanwhile.
  app.innerHTML='<p class="muted" style="padding:16px">Loading…</p>';
  // Hide the home hero at once too — it lives outside #app, so clearing
  // #app alone left the old hero visible on the new route (vendor direction).
  const hero0=document.getElementById('homeHero');
  const hash0=location.hash.replace(/^#\//,'')||'';
  if(hero0) hero0.hidden = !(hash0==='' );
  const float0=document.getElementById('floatOrder');
  if(float0 && hash0!=='') float0.hidden = true;
  setActiveNav(); await refreshMe();
  if (my !== renderSeq) return;
  // Plans are manager-only: hide the Plans tab for everyone else.
  const offersNav=document.querySelector('[data-bnav="offers"]');
  if(offersNav) offersNav.style.display=(me && me.role==='manager')?'':'none';
  const managerNav=document.querySelector('[data-bnav="manager"]');
  if(managerNav) managerNav.style.display=(me && ['manager','staff','owner'].includes(me.role))?'':'none';
  const hash=location.hash.replace(/^#\//,'')||'';
  const [route, param] = hash.split('/');
  setSeo(SEO_TITLES[route]||'Zaiqa — Taste Pakistan');
  // A search belongs to the home page: entering a vendor page drops it,
  // so a stale query can never override the vendor route.
  if(route==='vendor'){ state.q=''; const s=document.getElementById('topSearch'); if(s) s.value=''; }
  try{
    if(route==='' ) return renderHome(my);
    if(route==='vendor') return renderVendor(param, my);
    if(route==='offers') return renderOffers(my);
    if(route==='saved') return renderSaved(my);
    if(route==='about') return renderStatic('About Zaiqa','<p>Zaiqa is a public directory of Pakistani food businesses — from Peshawari chapli kabab houses to Burns Road nihari, Lahore karahi and sweet shops. Approved vendors with a current subscription appear in the public directory, plus clearly labelled SAMPLE listings that only demonstrate how Zaiqa looks (not real restaurants, ordering disabled).</p><p>Managers submit one vendor listing, pay for a subscription plan, and upload legal certificates. The Portal Admin reviews every payment, certificate, vendor and sensitive update before it goes live.</p>');
    if(route==='contact') return renderContact();
    if(route==='privacy') return renderStatic('Privacy Policy','<p>Zaiqa stores only what the directory needs: account names, one contact channel per customer, vendor business details, reviews and messages. Passwords are stored as salted PBKDF2 hashes; session tokens are hashed. We do not sell personal data.</p>');
    if(route==='terms') return renderStatic('Terms of Use','<p>Listings must be real food businesses. Reviews must be honest and must not contain abuse, threats, spam or private contact details — flagged reviews are moderated. Vendors are responsible for their menu prices and delivery promises.</p>');
    if(route==='login') return renderLogin();
    if(route==='register') return renderRegister();
    if(route==='forgot-password') return renderForgot();
    if(route==='reset-password') return renderReset();
    if(route==='manager') return renderManager(my);
    if(route==='staff') return renderStaff();
    if(route==='admin') return renderAdmin(my);
    if(route==='account') return renderAccount();
    app.innerHTML='<p>Page not found. <a href="#/">Back to directory</a></p>';
  }catch(e){ paint(my, `<div class="err">${esc(e.message)}</div>`); }
}
async function loadVendors(){
  const params=new URLSearchParams();
  if(state.cat) params.set('category',state.cat);
  if(state.city) params.set('city',state.city);
  const j=await fetch('/api/vendors?'+params.toString()).then(r=>r.json());
  vendorsCache=(j.vendors||[]).map(normalizeVendor); return vendorsCache;
}
window.scrollToVendors=()=>{ const el=document.getElementById('vendorsGrid'); if(el) el.scrollIntoView({behavior:'smooth'}); };
window.focusSearch=()=>{ const el=document.getElementById('topSearch'); if(el){ el.focus(); el.scrollIntoView({behavior:'smooth',block:'center'}); } return false; };
window.clearFilters=()=>{ state.q=''; state.cat=''; state.city=''; state.openOnly=false; state.sort='';
  try{ localStorage.removeItem('zaiqa-city'); }catch(e){}
  const s=document.getElementById('topSearch'); if(s) s.value='';
  const ct=document.getElementById('deliverCityText'); if(ct) ct.textContent='All Pakistan';
  renderHome(); };
window.applyFilters=()=>{ const s=document.getElementById('topSearch'); state.q=s?s.value.trim():''; scrollToResults=true;
  // Search results live on the home page: from any other page, go home
  // through the route instead of painting home content under a vendor URL
  // (which also left the page stuck when the URL never changed).
  if((location.hash.replace(/^#\//,'')||'')===''){ renderHome(); } else { location.hash='#/'; } };
document.getElementById('topSearch').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); applyFilters(); } });
async function buildCityMenu(){
  const menu=document.getElementById('cityMenu'); if(!menu) return;
  menu.innerHTML='<button type="button" onclick="setCity(\'\')">All Pakistan</button>';
  try{
    if(!allVendorsCache){ const j=await fetch('/api/vendors').then(r=>r.json()); allVendorsCache=(j.vendors||[]).map(normalizeVendor); }
    const cities=[...new Set(allVendorsCache.map(v=>v.city).filter(Boolean))].sort();
    menu.innerHTML='<button type="button" onclick="setCity(\'\')">All Pakistan</button>'
      +cities.map(c=>`<button type="button" onclick="setCity('${esc(c)}')">${esc(c)}</button>`).join('')
      +(cities.length?'<div class="city-note">More cities appear here as real vendors join.</div>':'<button type="button" disabled>No city listings yet</button>');
  }catch(e){ /* All Pakistan stays available */ }
}
document.getElementById('deliverCityBtn').onclick=(e)=>{
  e.stopPropagation();
  buildCityMenu();
  const menu=document.getElementById('cityMenu');
  menu.hidden=!menu.hidden;
};
document.addEventListener('click',e=>{
  const menu=document.getElementById('cityMenu');
  if(menu && !menu.hidden && !e.target.closest('#cityMenu') && !e.target.closest('#deliverCityBtn')) menu.hidden=true;
});
window.setCity=(city)=>{
  state.city=city||'';
  try{ if(state.city) localStorage.setItem('zaiqa-city',state.city); else localStorage.removeItem('zaiqa-city'); }catch(e){}
  document.getElementById('deliverCityText').textContent = state.city||'All Pakistan';
  const menu=document.getElementById('cityMenu'); if(menu) menu.hidden=true;
  renderHome();
};
window.setCategory=(cat)=>{ state.cat=cat||''; renderHome(); };
function priceRangeText(menu){
  const prices=(menu||[]).map(m=>Number(m.price_pkr)).filter(n=>Number.isFinite(n));
  if(!prices.length) return 'Prices on menu page';
  const lo=Math.min(...prices), hi=Math.max(...prices);
  return lo===hi ? ('PKR '+lo) : ('PKR '+lo+' – '+hi);
}
const detailsCache = new Map();
async function getVendorDetails(v){
  if(detailsCache.has(v.id)) return detailsCache.get(v.id);
  let d = { priceText: 'Prices on menu page', dishes: [], menuLastUpdated: null };
  try{ const j=await fetch('/api/vendors/'+v.id).then(r=>r.json()); if(j.vendor && j.vendor.menu){ d.priceText = priceRangeText(j.vendor.menu); d.dishes = j.vendor.menu.filter(m=>m.available).map(m=>({id:m.id,name:m.name,price:m.price_pkr})); d.menuLastUpdated = j.vendor.menu_last_updated; } }catch(e){}
  detailsCache.set(v.id, d); return d;
}
async function priceRangeFor(v){
  try{ const j=await fetch('/api/vendors/'+v.id).then(r=>r.json()); if(j.vendor && j.vendor.menu) return priceRangeText(j.vendor.menu); }catch(e){}
  return 'Prices on menu page';
}
function vendorCard(v, priceText, dishLine){
  const del = v.delivery_enabled ? (v.delivery_time ? esc(v.delivery_time) : 'Delivery available') : 'Dine-in / takeaway';
  const planBadge = v.is_sample ? '<span class="off-badge">SAMPLE listing</span>' : '';
  const saved = savedIds.has(v.id);
  const openLine = v.open_now ? `<span style="color:var(--green-dark);font-weight:700">● Open now${v.closes_at?(' · closes '+esc(v.closes_at)):''}</span>` : `<span class="muted">Closed${v.opens_at?(' · opens '+esc(v.opens_at)):''}</span>`;
  return `<div class="vendor">${planBadge}<a href="#/vendor/${v.id}">${vendorVisual(v,'vimg')}</a><div class="vbody">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><h3 style="margin:0"><a href="#/vendor/${v.id}">${esc(v.name)}</a></h3>
    <button class="heart-btn${saved?' saved':''}" type="button" onclick="toggleSave(${v.id}, event)" title="${saved?'Saved — tap to remove':'Save this place'}" aria-label="Save">${saved?'♥':'♡'}</button></div>
    <div><span class="badge">${esc(v.category)}</span><span class="badge">${esc(v.city)}</span>${v.delivery_enabled?'<span class="badge">Delivery</span>':''}${v.is_sample?'<span class="badge">Sample — not a real restaurant</span>':''}${halalBadge(v)}</div>
    <p class="vmeta">${stars(v.ratings.overall)} · ${v.ratings.count} reviews</p>
    <p class="vmeta">${openLine}</p>
    ${dishLine||''}
    <p class="vdesc">${esc((v.description||'').slice(0,110))}</p>
    <p><span class="price">${esc(priceText||'Prices on menu page')}</span> <span class="muted">· ${del}</span></p></div></div>`;
}

function dealCard(plan, price, days, tagline){
  return `<div class="deal-card"><img src="${esc(DEAL_PHOTOS[plan]||FALLBACK_IMG)}" alt="${esc(plan)} plan food photo" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">
    <div class="deal-body"><h3>${esc(tagline)}</h3><p>${esc(plan)} plan · ${days} days · PKR ${Number(price).toLocaleString()}</p>
    <div class="deal-row"><span style="font-weight:700">${esc(plan)}</span><a class="claim-btn" href="#/manager">Claim</a></div></div></div>`;
}
async function renderHome(my){ my = my ?? ++renderSeq;
  const cats=await fetch('/api/categories').then(r=>r.json()).catch(()=>({categories:[]}));
  const list=await loadVendors();
  if(!allVendorsCache){ try{ const aj=await fetch('/api/vendors').then(r=>r.json()); allVendorsCache=(aj.vendors||[]).map(normalizeVendor); }catch(e){ allVendorsCache=list; } }
  const realAll=allVendorsCache.filter(v=>!v.is_sample), sampleAll=allVendorsCache.filter(v=>v.is_sample);
  detailsCache.clear();
  const details = await Promise.all(list.map(v=>getVendorDetails(v)));
  const q = state.q.toLowerCase();
  let shown = list.map((v,i)=>({v, d:details[i]}));
  if(q){
    shown = shown.filter(({v,d})=>{
      const hay = [v.name, v.description, v.city, v.area, v.category].join(' ').toLowerCase();
      return hay.includes(q) || d.dishes.some(di=>di.name.toLowerCase().includes(q));
    });
  }
  if(state.openOnly) shown = shown.filter(({v})=>v.open_now);
  const sort=state.sort;
  if(sort==='rating') shown.sort((a,b)=>(b.v.ratings.overall??-1)-(a.v.ratings.overall??-1));
  else if(sort==='reviews') shown.sort((a,b)=>b.v.ratings.count-a.v.ratings.count);
  else if(sort==='name') shown.sort((a,b)=>a.v.name.localeCompare(b.v.name));
  const total=realAll.length;
  const hasFilters=!!(state.q||state.cat||state.city||state.openOnly);
  const cards = shown.map(({v,d})=>{
    let dishLine='';
    if(q){ const hit=d.dishes.find(di=>di.name.toLowerCase().includes(q)); if(hit) dishLine=`<p class="dish-match">Serves: ${esc(hit.name)} — PKR ${hit.price}</p>`; }
    return vendorCard(v, d.priceText, dishLine);
  });
  const fast = shown.filter(({v})=>v.delivery_enabled);
  const fastCards = fast.slice(0,8).map(({v,d})=>vendorCard(v, d.priceText, ''));
  const catList=['', ...(cats.categories||[])];
  const catRow = catList.map(c=>{
    const photo=CAT_PHOTOS[c]||CAT_PHOTOS['All'];
    return `<button type="button" class="cat-item${state.cat===c?' active':''}" onclick="setCategory('${esc(c)}')"><img class="cat-img" src="${esc(photo)}" alt="${esc(c||'All food categories')}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'"><span>${c===''?'All':esc(c)}</span></button>`;
  }).join('');
  // Plans live only on the dedicated Plans page (#/offers) — they are for
  // restaurants, not for customers browsing food on the home page.
  paint(my, `
  <div class="stat-chips">
    <span class="stat-chip"><b data-count="${total}">0</b> approved vendors</span>
    <span class="stat-chip"><b data-count="${sampleAll.length}">0</b> SAMPLE listings (demo)</span>
    <span class="stat-chip"><b data-count="${realAll.reduce((a,v)=>a+v.ratings.count,0)}">0</b> customer reviews</span>
    <span class="stat-chip"><b data-count="${new Set(realAll.map(v=>v.city)).size}">0</b> cities with approved vendors</span>
  </div>
  <div class="section-head"><h2>Categories</h2><button class="see-all" type="button" onclick="setCategory('')">See All</button></div>
  <div class="cat-row">${catRow}</div>
  ${fast.length?`<div class="section-head"><h2>Delivery available</h2></div><div class="hscroll">${fastCards.join('')}</div>`:''}
  <div class="section-head" id="vendorsGrid"><h2>Restaurants</h2><span class="muted" id="resultCount">${shown.length} result${shown.length===1?'':'s'}${hasFilters?' for current filters':''}</span>${hasFilters?'<button class="small ghost" type="button" onclick="clearFilters()">Clear filters</button>':''}
    <span style="display:flex;gap:8px;align-items:center"><button class="small${state.openOnly?'':' ghost'}" type="button" onclick="toggleOpenOnly()">${state.openOnly?'● Open now only':'Open now only'}</button>
    <select id="sortSel" style="width:auto" onchange="setSort(this.value)">
      <option value="">Sort: Featured</option>
      <option value="rating"${sort==='rating'?' selected':''}>Top rated</option>
      <option value="reviews"${sort==='reviews'?' selected':''}>Most reviewed</option>
      <option value="name"${sort==='name'?' selected':''}>Name A–Z</option>
    </select></span></div>
  <div class="grid">${cards.length?cards.join(''):'<div class="panel"><p class="muted">No vendors match those filters yet.</p><button class="small ghost" type="button" onclick="clearFilters()">Clear filters</button></div>'}</div>
  ${realAll.some(v=>v.ratings.count>0)?'<div class="panel"><h3 style="margin-top:0">Activity: reviews per approved vendor</h3><canvas id="chart"></canvas><p class="muted">Live counts from the public directory (SAMPLE listings excluded).</p></div>':'<div class="panel"><h3 style="margin-top:0">Activity: reviews per approved vendor</h3><p class="muted">No customer reviews yet — activity will appear here once approved vendors receive reviews.</p></div>'}
  <div class="panel"><h3>📬 Zaiqa newsletter</h3><form onsubmit="subscribe(event)"><label>Email</label><input name="email" type="email" required placeholder="you@example.com"><button class="btn" style="margin-top:10px">Subscribe</button><span id="nlMsg" class="muted"></span></form>
  <p class="muted" style="font-size:13px">Occasional emails, sent only when the admin sends one. No spam.</p></div>`);
  animateCounters();
  if(document.getElementById('chart')) drawChart(document.getElementById('chart'), realAll.map(v=>v.name), realAll.map(v=>v.ratings.count));
  showTopRated(list);
  if(scrollToResults){ scrollToResults=false; const el=document.getElementById('vendorsGrid'); if(el) el.scrollIntoView({behavior:'smooth',block:'start'}); }
}

window.setSort=(val)=>{ state.sort=val||''; renderHome(); };
window.toggleOpenOnly=()=>{ state.openOnly=!state.openOnly; renderHome(); };
window.toggleSave=async(id, ev)=>{
  if(ev) ev.preventDefault();
  if(!me){ location.hash='#/login'; return; }
  if(me.role!=='customer'){ alert('Saving places is for customer accounts. Log in as a customer to save.'); return; }
  try{
    if(savedIds.has(id)){ await api('DELETE','/api/saved',{vendor_id:id}); savedIds.delete(id); }
    else { await api('POST','/api/saved',{vendor_id:id}); savedIds.add(id); }
    render();
  }catch(e){ alert(e.message); }
};
window.cartAdd=(id, delta)=>{
  const item=(window.__menu||[]).find(m=>m.id===id); if(!item) return;
  if(delta>0 && !item.available){ alert('This dish is currently unavailable.'); return; }
  cart[id]=Math.min(20,Math.max(0,(cart[id]||0)+delta));
  if(cart[id]===0) delete cart[id];
  const el=document.getElementById('qty-'+id); if(el) el.textContent=cart[id]||0;
  saveCart(); renderCartBar();
};
window.cartRemove=(id)=>{ delete cart[id]; saveCart(); const el=document.getElementById('qty-'+id); if(el) el.textContent='0'; renderCartBar(); };
window.cartClear=()=>{ for(const k of Object.keys(cart)) delete cart[k]; saveCart(); document.querySelectorAll('[id^="qty-"]').forEach(el=>el.textContent='0'); renderCartBar(); };
function cartTotal(){ return (window.__menu||[]).reduce((a,m)=>a+(cart[m.id]||0)*m.price_pkr,0); }
function renderCartBar(){
  const bar=document.getElementById('cartBar'); if(!bar) return;
  const n=Object.values(cart).reduce((a,b)=>a+b,0);
  const v=window.__vendor;
  if(!n || !v){ bar.hidden=true; return; }
  const total=cartTotal();
  const fee = v.delivery_enabled ? (Number(v.delivery_fee_pkr)||0) : 0;
  const methods=String(v.payment_methods||'Cash on Delivery').split(',').map(x=>x.trim()).filter(Boolean);
  const prev={}; ['ordName','ordPhone','ordAddress','ordNotes','ordPay'].forEach(id=>{ const el=document.getElementById(id); if(el) prev[id]=el.value; });
  let block='';
  if(v.is_sample) block='<p><b>SAMPLE listing</b> — this is demonstration data, not a real restaurant. Ordering is disabled.</p>';
  else if(!v.open_now) block=`<p><b>Closed right now</b>${v.opens_at?' — opens '+esc(v.opens_at):''}. You can browse the menu and order when it reopens.</p>`;
  else if(!v.delivery_enabled) block='<p><b>No delivery</b> — dine-in / takeaway only. Please call the restaurant to confirm before going.</p>';
  else if(total < (v.min_order_pkr||0)) block=`<p><b>Minimum order PKR ${v.min_order_pkr}</b> — add PKR ${v.min_order_pkr-total} more to order.</p>`;
  const cartItems=(window.__menu||[]).filter(m=>cart[m.id]).map(m=>`<div class="cart-line"><span><b>${esc(m.name)}</b><br><span class="muted">PKR ${m.price_pkr} each · PKR ${m.price_pkr*cart[m.id]}</span></span><span class="qty"><button class="qty-btn" type="button" aria-label="Remove one ${esc(m.name)}" onclick="cartAdd(${m.id},-1)">−</button><b>${cart[m.id]}</b><button class="qty-btn" type="button" aria-label="Add one ${esc(m.name)}" onclick="cartAdd(${m.id},1)">+</button><button class="small ghost" type="button" onclick="cartRemove(${m.id})">Remove</button></span></div>`).join('');
  bar.innerHTML=`<div style="flex:1;min-width:260px"><b>${n} item${n>1?'s':''} · Items PKR ${total}${fee?' + delivery PKR '+fee+' = <b>PKR '+(total+fee)+'</b>':''}</b>
  <div class="cart-lines">${cartItems}</div>
  ${block?'':`<br><span class="muted">Order goes to the restaurant on WhatsApp. Zaiqa records the order and totals; payment is direct to the restaurant — Cash on Delivery, or manual JazzCash/Easypaisa/Bank only after they share account details and verify your payment.</span>`}
  ${block}
  ${block?'':`<div style="display:grid;gap:6px;margin-top:8px">
    <input id="ordName" placeholder="Your name" autocomplete="name" value="${esc(prev.ordName||'')}">
    <input id="ordPhone" placeholder="Mobile, e.g. 0300-1234567" autocomplete="tel" value="${esc(prev.ordPhone||'')}">
    <input id="ordAddress" placeholder="Complete delivery address" autocomplete="street-address" value="${esc(prev.ordAddress||'')}">
    <input id="ordNotes" placeholder="Instructions (optional)" value="${esc(prev.ordNotes||'')}">
    <select id="ordPay">${methods.map(m=>`<option${prev.ordPay===m?' selected':''}>${esc(m)}</option>`).join('')}</select>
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
    const r=await fetch('/api/order-intents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      vendor_id:v.id, items,
      customer_name:document.getElementById('ordName').value,
      customer_phone:document.getElementById('ordPhone').value,
      delivery_address:document.getElementById('ordAddress').value,
      instructions:document.getElementById('ordNotes').value,
      payment_method:document.getElementById('ordPay').value })});
    const j=await r.json();
    if(!r.ok){ if(msg) msg.innerHTML='<p>'+esc(j.error||'Order could not be placed.')+'</p>'; return; }
    if(msg) msg.innerHTML='<p>✅ Order recorded (ref ZQ-'+j.id+'). '+esc(j.note||'The vendor confirms on WhatsApp.')+'</p>';
    window.open(j.whatsapp_url,'_blank','noopener');
  }catch(e){ if(msg) msg.innerHTML='<p>Network error — order was not recorded. Please try again or call the restaurant.</p>'; }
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
    card.style.cssText='background:#fff;border-radius:16px;max-width:480px;width:100%;padding:20px;box-shadow:0 12px 40px rgba(0,0,0,.3)';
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
      input.name=f.key; input.style.cssText='width:100%;box-sizing:border-box;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font:inherit';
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
  try{ await api('POST','/api/reports',{vendor_id:vendorId, menu_item_id:menuItemId||undefined, type:vals.type, message:vals.message}); alert('Thanks — your report is with the Portal Admin.'); }
  catch(e){ alert(e.message); }
};
window.shareVendor=async(id)=>{ const url=location.origin+'/#/vendor/'+id; try{ await navigator.clipboard.writeText(url); alert('Link copied: '+url); }catch(e){ await openFormModal('Copy this link', [{key:'url', label:'Link', type:'text', value:url}], 'Done'); } };
async function renderSaved(my){ my = my ?? ++renderSeq;
  if(!me){ app.innerHTML='<p>Please <a href="#/login">log in</a> as a customer to save places.</p>'; return; }
  if(me.role!=='customer'){ app.innerHTML='<p>Saved places are for customer accounts. Your role: '+esc(me.role)+'</p>'; return; }
  const j=await api('GET','/api/saved');
  const list=(j.vendors||[]).map(normalizeVendor);
  const details=await Promise.all(list.map(v=>getVendorDetails(v)));
  paint(my, `<h1>Saved places</h1><p class="muted">Your favourite restaurants — tap the heart again on any card to remove it.</p>
  <div class="grid">${list.length?list.map((v,i)=>vendorCard(v, details[i].priceText, '')).join(''):'<p class="muted">Nothing saved yet. Tap ♡ on any restaurant to save it here.</p>'}</div>`);
}
function showTopRated(list){
  const el=document.getElementById('floatOrder'); if(!el) return;
  const rated=list.filter(v=>v.ratings.overall!=null).sort((a,b)=>(b.ratings.overall-a.ratings.overall)||(b.ratings.count-a.ratings.count));
  if(!rated.length){ el.hidden=true; return; }
  const v=rated[0];
  el.innerHTML=`<a href="#/vendor/${v.id}">${imgTag(v.primary_image_url||FALLBACK_IMG,'',v.name)}</a>
    <div class="fo-body"><div class="fo-title"><span class="live-dot"></span>Top rated</div>
    <div class="fo-sub">${esc(v.name)} · ★ ${v.ratings.overall} · ${esc(v.delivery_time||v.city)}</div></div>
    <button class="fo-close" type="button" onclick="document.getElementById('floatOrder').hidden=true" aria-label="Dismiss">✕</button>`;
  el.hidden=false;
}
window.subscribe=async(e)=>{ e.preventDefault(); const email=e.target.email.value;
  try{ const j=await api('POST','/api/newsletter',{email}); document.getElementById('nlMsg').textContent=' ✓ '+(j.message||j.note||'Subscribed.'); }
  catch(err){ document.getElementById('nlMsg').textContent=' ✗ '+err.message; } };
async function renderVendor(id, my){ my = my ?? ++renderSeq;
  const j=await fetch('/api/vendors/'+id).then(r=>r.json());
  if(j.error){ paint(my, `<div class="err">${esc(j.error)}</div>`); return; }
  const v=normalizeVendor(j.vendor);
  setSeo(`${v.name} — ${v.category||'Food'} in ${v.city||'Pakistan'} | Zaiqa`, (v.description||'').slice(0,160)||undefined);
  window.__menu=v.menu; window.__vendor=v;
  if(cartVendorId!==v.id){ for(const k of Object.keys(cart)) delete cart[k]; cartVendorId=v.id; saveCart(); }
  const img=v.primary_image_url||FALLBACK_IMG;
  const addrParts=[v.address,v.area,v.city,'Pakistan'].filter(Boolean);
  const mapParts=addrParts.filter((part,i)=>!addrParts.some((other,j)=>j!==i && other.toLowerCase().includes(part.toLowerCase()) && other.length>part.length));
  const mapQ=encodeURIComponent(mapParts.join(', '));
  const mapSrc='https://maps.google.com/maps?q='+mapQ+'&output=embed';
  const steps=[
    {label:v.is_sample?'Sample listing':'Listed', done:true},
    {label:'Delivery', done:!!v.delivery_enabled},
    {label:'Open now', done:!!v.open_now},
  ];
  const fmt=d=>d?String(d).slice(0,10):'—';
  const pktDay=new Date(Date.now()+5*3600*1000).getUTCDay();
  const hasRealAddress=!v.is_sample && !!(v.address&&v.address.trim());
  paint(my, `
  ${hasRealAddress?`<div class="map-wrap">
    <iframe src="${mapSrc}" title="Map — ${esc(v.name)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`:`<div class="map-wrap vendor-hero-fallback">${vendorVisual(v,'detail-hero')}<div class="hero-fallback-info"><b>${esc(v.name)}</b><span>${esc([v.address,v.area,v.city,'Pakistan'].filter(Boolean).join(', '))}</span><span class="muted">${v.is_sample?'SAMPLE listing — no real address or map.':'Exact address not listed yet — contact the restaurant before going.'}</span></div>`}
    <div class="map-overlay">
      <button class="map-back" type="button" onclick="location.hash='#/'" aria-label="Back">←</button>
      <span class="map-pill">${esc(v.name)}</span>
      <span class="map-live"><span class="live-dot"></span>${v.open_now?('Open now'+(v.closes_at?(' · closes '+esc(v.closes_at)):'')):'Closed'+(v.opens_at?(' · opens '+esc(v.opens_at)):'' )}</span>
    </div>
  </div>
  <div class="sheet-card">
    <div class="sheet-head">
      ${vendorVisual(v,'sheet-thumb')}
      <div><h1>${esc(v.name)}</h1>
      <p class="muted" style="margin:4px 0 0">${stars(v.ratings.overall)} · ${v.ratings.count} reviews · ${esc(v.category)} · ${esc(v.city)}</p></div>
      <button class="heart-btn${savedIds.has(v.id)?' saved':''}" type="button" onclick="toggleSave(${v.id}, event)" title="Save this place" aria-label="Save" style="margin-left:auto">${savedIds.has(v.id)?'♥':'♡'}</button>
    </div>
    <p style="margin:14px 0 4px">${esc(v.description||'')}</p>
    <p class="muted">${esc(v.address||'')} ${v.area?('· '+esc(v.area)):''}</p>
    <p>${v.is_sample?'<span class="badge">SAMPLE listing — demonstration data, not a real restaurant</span>':''}${halalBadge(v)} ${v.certificates&&v.certificates.length?v.certificates.map(c=>`<span class="badge halal">✓ ${esc(c.cert_type)} verified</span>`).join(' '):''}</p>
    <p class="muted">${v.is_sample?'Payment: not applicable — SAMPLE listing, ordering disabled.':v.delivery_enabled?('Accepts: '+esc(v.payment_methods||'Cash on Delivery')):'Payment: pay at the restaurant (dine-in / takeaway).'}</p>
    <div class="rider-actions">
      <a class="msg" href="#/contact">✉ Contact Zaiqa</a>
      ${v.delivery_phone?`<a class="call" href="tel:${esc(v.delivery_phone.replace(/[\s-]/g,''))}">☎ ${esc(v.delivery_phone)}</a>`:`<a class="msg" href="#/contact">No phone listed</a>`}
    </div>
    <div class="progress">${steps.map(s=>`<div class="step${s.done?' done':''}">${esc(s.label)}</div>`).join('')}</div>
    <ul class="timeline">
      <li><b>${v.is_sample?'Sample listing':'Listed on Zaiqa'}</b><span>${v.is_sample?'Demonstration data — not a real restaurant, ordering disabled':'Details as listed by the restaurant; report anything wrong below'}</span></li>
      <li><b>Delivery</b><span>${v.delivery_enabled?('PKR '+v.delivery_fee_pkr+' fee · min order PKR '+v.min_order_pkr+(v.delivery_time?(' · '+esc(v.delivery_time)):'')):'No delivery — dine-in / takeaway only.'}</span></li>
    </ul>
    <p>${v.google_maps_url?`<a class="btn" href="${esc(safeUrl(v.google_maps_url))}" target="_blank" rel="noopener">📍 Open in Google Maps</a>`:''}
    <button class="small ghost" onclick="reportListing(${v.id},'wrong_info',null)">Report wrong info</button>
    <button class="small ghost" onclick="reportListing(${v.id},'closed',null)">Report closed</button>
    <button class="small ghost" onclick="shareVendor(${v.id})">Share</button></p>
  </div>
  <div class="panel"><h3>Opening hours</h3>
  ${v.hours && v.hours.length?`<table class="hours-table">${v.hours.map(h=>`<tr${h.day===pktDay?' class="today"':''}><td>${DAY_NAMES[h.day]}</td><td>${h.closed?'Closed':esc(h.open)+' – '+esc(h.close)}</td></tr>`).join('')}</table>`:'<p class="muted">Opening hours not set yet.</p>'}
  <p>${v.open_now?`<span style="color:var(--green-dark);font-weight:800">● Open now${v.closes_at?(' · closes '+esc(v.closes_at)):''}</span>`:`<span class="muted">Currently closed${v.opens_at?(' · opens '+esc(v.opens_at)):''}</span>`}</p></div>
  <div class="cards">
    <div class="card"><div class="num">${v.ratings.overall??'—'}</div><div class="lbl">Overall (${v.ratings.count} reviews)</div></div>
    <div class="card"><div class="num">${v.ratings.food??'—'}</div><div class="lbl">Food</div></div>
    <div class="card"><div class="num">${v.ratings.hygiene??'—'}</div><div class="lbl">Hygiene</div></div>
    <div class="card"><div class="num">${v.ratings.value??'—'}</div><div class="lbl">Value</div></div>
    ${v.delivery_enabled?`<div class="card"><div class="num">${v.ratings.delivery??'—'}</div><div class="lbl">Delivery</div></div>`:''}
  </div>
  <div class="panel"><h3>Your order — Menu (PKR)</h3>
  <p class="muted">${v.menu_last_updated?('Menu last updated '+esc(String(v.menu_last_updated).slice(0,10))):'Menu prices as listed by the restaurant.'} ${v.is_sample?'· SAMPLE menu for demonstration only — ordering is disabled.':v.delivery_enabled?('· Pay '+esc(v.payment_methods||'Cash on Delivery')+' · Pick dishes, add your name/address, then order on WhatsApp — the restaurant confirms in chat and you pay them directly (no commission).'):'· Dine-in / takeaway only — browse the menu here and pay at the restaurant; no delivery order is taken on Zaiqa.'}</p>
  ${v.menu.length?v.menu.map(m=>`<div class="menu-item"><span><b>${esc(m.name)}</b><br><span class="muted">${esc(m.description||'')}</span></span><span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="price">PKR ${m.price_pkr}</span> ${m.available?`<span class="qty"><button class="qty-btn" type="button" onclick="cartAdd(${m.id},-1)">−</button><b id="qty-${m.id}">${cart[m.id]||0}</b><button class="qty-btn" type="button" onclick="cartAdd(${m.id},1)">+</button></span>`:'<span class="muted">unavailable</span>'} <button class="small ghost" onclick="reportListing(${v.id},'wrong_price',${m.id})">Price wrong?</button></span></div>`).join(''):'<p class="muted">Menu coming soon.</p>'}</div>
  <div class="cart-bar" id="cartBar" hidden></div>
  <div class="panel"><h3>Gallery</h3>${v.gallery.length?`<div class="gallery-row">${v.gallery.map((g,i)=>`<img src="${esc(g.url)}" alt="${esc(v.name)} gallery photo ${i+1}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'">`).join('')}</div>`:'<p class="muted">No gallery photos yet.</p>'}</div>
  <div class="panel"><h3>Reviews</h3>${v.reviews.length?v.reviews.map(r=>`<div style="border-bottom:1px solid var(--line);padding:10px 0"><b>${esc(r.customer_name)}</b> · ${stars(r.overall)} <span class="muted">${r.status==='flagged'?'(flagged for moderation)':''}</span><p>${esc(r.comment)}</p>${r.photo_url?`<p><img src="${esc(r.photo_url)}" alt="Customer review photo" loading="lazy" decoding="async" style="max-width:220px;border-radius:12px" onerror="this.style.display='none'"></p>`:''}${r.admin_reply?`<p class="muted">↩ Admin reply: ${esc(r.admin_reply)}</p>`:''}<button class="small ghost" onclick="flagReview(${r.id})">🚩 Flag this review</button></div>`).join(''):'<p class="muted">No reviews yet — be the first.</p>'}
  <h4>Write a review (customers only, one per vendor)</h4>
  ${(!me||me.role!=='customer')?`<p class="muted">Reviews are for signed-in customers only. <a href="#/login">Log in</a> or <a href="#/register">register</a> to write one.</p>`:`<form onsubmit="postReview(event,${v.id},${v.delivery_enabled?1:0})">
    <div class="row"><div><label>Food (1-5)</label><input name="food" type="number" min="1" max="5" required></div>
    <div><label>Hygiene (1-5)</label><input name="hygiene" type="number" min="1" max="5" required></div>
    <div><label>Value (1-5)</label><input name="value" type="number" min="1" max="5" required></div>
    <div><label>Overall (1-5)</label><input name="overall" type="number" min="1" max="5" required></div>
    ${v.delivery_enabled?'<div><label>Delivery (1-5)</label><input name="delivery" type="number" min="1" max="5"></div>':''}</div>
    <label>Comment (10+ characters)</label><textarea name="comment" rows="3" required></textarea>
    <label>Photo (optional — image URL of the dish or place)</label><input name="photo_url" placeholder="https://…">
    <button class="btn" style="margin-top:10px">Submit review</button><span id="revMsg" class="muted"></span></form>`}</div>`);
  renderCartBar();
}

window.flagReview=async(id)=>{ try{ await api('POST','/api/reviews/'+id+'/flag',{reason:'Flagged by visitor'}); alert('Review flagged for moderation.'); render(); }catch(e){ alert(e.message); } };
window.postReview=async(e,id,delEnabled)=>{ e.preventDefault(); const f=e.target;
  const body={vendor_id:id, food:+f.food.value, hygiene:+f.hygiene.value, value_rating:+f.value.value, overall:+f.overall.value, comment:f.comment.value};
  // Review photos are not supported by the Vercel API yet; the URL field is not sent.
  if(delEnabled && f.delivery.value) body.delivery=+f.delivery.value;
  try{ const j=await api('POST','/api/reviews',body); document.getElementById('revMsg').textContent=' ✓ Review saved.'; renderVendor(id); }
  catch(err){ document.getElementById('revMsg').textContent=' ✗ '+err.message; } };
async function fileToBase64(file){
  if(!file) return null;
  const buf = await file.arrayBuffer();
  let bin=''; const bytes=new Uint8Array(buf);
  for(let i=0;i<bytes.length;i++) bin+=String.fromCharCode(bytes[i]);
  return btoa(bin);
}
async function renderOffers(my){ my = my ?? ++renderSeq;
  // Plans are for restaurant managers only — customers and visitors
  // never see prices here.
  if(!me || me.role!=='manager'){ paint(my, `<h1>Plans for restaurants</h1><p>Plans are only for restaurant managers. Please <a href="#/login">log in</a> as a manager to see them.</p><p><a class="btn" href="#/manager">Go to Manager Panel</a></p>`); return; }
  const plansJ=await fetchPlans();
  const plans = plansJ&&plansJ.plans && Object.keys(plansJ.plans).length ? plansJ.plans : {Basic:{days:30,price:1500},Premium:{days:90,price:4500},Featured:{days:90,price:9000}};
  const methods = plansJ&&plansJ.methods ? plansJ.methods : ['Bank Transfer','Easypaisa','JazzCash','Sadapay','Nayapay','Manual Reference'];
  const dealTaglines={Basic:'LIST YOUR PLACE, START SMALL',Premium:'STAND OUT FOR 90 DAYS',Featured:'TOP SPOT IN THE DIRECTORY'};
  paint(my, `<h1>Plans for restaurants</h1>
  <p class="muted">A vendor stays public only while its subscription is current. Pay from the manager panel — the Portal Admin approves the payment, then the subscription extends.</p>
  <div class="deals-row">${Object.entries(plans).map(([n,p])=>dealCard(n,p.price,p.days,dealTaglines[n]||n)).join('')}</div>
  <div class="panel"><h3>How it works</h3>
  <ul class="timeline">
    <li><b>1 · Ask the Portal Admin to create your manager account</b><span>You get a setup code by email — activate it on the Register page, then submit your one vendor listing.</span></li>
    <li><b>2 · Pay for a plan</b><span>${esc(methods.join(' · '))} — attach the payment proof (PNG/JPEG/PDF, under 5 MB).</span></li>
    <li><b>3 · Admin approves</b><span>Your subscription extends by the plan days and your listing goes public.</span></li>
  </ul><p><a class="btn" href="#/manager">Go to Manager Panel</a></p></div>`);
}
function renderAccount(){
  if(!me){ app.innerHTML='<h1>Profile</h1><div class="panel"><p>You are not signed in yet. Log in to see your account, saved places and password settings — or register as a customer in one minute.</p><p><a class="btn" href="#/login">Log in</a> <a class="btn" href="#/register" style="background:#fff;color:var(--green-dark);border:2px solid var(--green)">Register</a></p></div>'; return; }
  app.innerHTML=`<h1>Account — Change password</h1><div class="panel"><p class="muted">Logged in as ${esc(me.name)} (${esc(me.role)}). Changing your password keeps this session and signs out your other sessions.</p>
  <form onsubmit="doChangePassword(event)"><label>Old password</label><input name="old_password" type="password" required>
  <label>New password (8+ characters)</label><input name="new_password" type="password" required>
  <button class="btn" style="margin-top:10px">Change password</button><span id="cpMsg" class="muted"></span></form>
  <p style="margin-top:16px"><button class="small ghost" onclick="logout()">Log out</button></p></div>`;
}
window.doChangePassword=async(e)=>{ e.preventDefault(); const f=e.target;
  try{ const j=await api('POST','/api/auth/change-password',{current_password:f.old_password.value,new_password:f.new_password.value}); document.getElementById('cpMsg').textContent=' ✓ '+j.message; f.reset(); }
  catch(err){ document.getElementById('cpMsg').textContent=' ✗ '+err.message; } };
function renderStaff(){
  if(me && me.role==='staff'){ location.hash='#/manager'; return; }
  app.innerHTML=`<h1>Staff sign-in</h1><div class="panel"><p>Staff accounts are created by the restaurant manager with an access/setup code sent to the staff member's email. Staff can only manage menu and availability for their assigned vendor.</p><p>${me?'You are signed in as '+esc(me.role)+', not staff.':'Please <a href="#/login">log in</a> with your staff email and password, or activate your setup code on the <a href="#/register">Register page</a>.'}</p><p><a class="btn" href="#/login">Staff log in</a></p></div>`;
}
function renderStatic(title, html){ app.innerHTML=`<h1>${title}</h1><div class="panel">${html}</div>`; }
function renderContact(){
  app.innerHTML=`<h1>Contact Zaiqa</h1><div class="panel"><form onsubmit="sendContact(event)">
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
function renderLogin(){
  app.innerHTML=`<h1>Log in</h1><div class="panel"><form onsubmit="doLogin(event)">
  <label>Email</label><input name="identifier" type="email" required placeholder="you@example.com">
  <label>Password</label><input name="password" type="password" required>
  <button class="btn" style="margin-top:10px">Log in</button><span id="lMsg" class="muted"></span></form>
  <div id="otpBox"></div><p class="muted">After your password, we email a login code to your email — enter it to reach your dashboard. (The code is only shown on screen when the app runs on a PC with no email connected.)</p>
  <p class="muted"><a href="#/forgot-password">Forgot your password?</a></p><p class="muted">No account yet? <a href="#/register">Register here</a>.</p></div>`;
}
window.doLogin=async(e)=>{ e.preventDefault(); const f=e.target;
  document.getElementById('otpBox').innerHTML=''; // never leave a stale code box from an earlier attempt
  document.getElementById('lMsg').textContent='';
  window.__loginCreds={email:f.identifier.value,password:f.password.value};
  try{ const j=await api('POST','/api/auth/login',window.__loginCreds);
    if(j.needs_login_code){
      const note = j.dev_code ? 'Local development code: <b>'+esc(j.dev_code)+'</b>'
        : 'A login code was emailed to your email — check your inbox (and spam).';
      document.getElementById('otpBox').innerHTML=`<div class="ok">${note}</div>
      <form onsubmit="doLoginVerify(event,'${esc(j.email||window.__loginCreds.email)}')"><label>Login code (6 digits)</label><input name="code" required><button class="btn" style="margin-top:10px">Verify &amp; log in</button></form>
      <p class="muted"><a href="#" onclick="doLoginResend();return false">Code did not arrive? Send a new one</a></p>`;
      return;
    }
    csrfToken=j.csrf_token||csrfToken; document.getElementById('lMsg').textContent=' ✓ Logged in as '+j.user.role; location.hash = j.user.role==='owner' ? '#/admin' : j.user.role==='manager' ? '#/manager' : '#/';
  }catch(err){ document.getElementById('lMsg').textContent=' ✗ '+err.message; } };
window.doLoginResend=async()=>{
  try{ const j=await api('POST','/api/auth/login',window.__loginCreds||{});
    const note = j.dev_code ? 'Local development code: <b>'+esc(j.dev_code)+'</b>' : 'A new login code was emailed to you.';
    const box=document.getElementById('otpBox');
    if(box){ const okEl=box.querySelector('.ok'); if(okEl) okEl.innerHTML=note; }
    alert(note.replace(/<[^>]+>/g,''));
  }catch(err){ alert(err.message); }
};
window.doLoginVerify=async(e,email)=>{ e.preventDefault();
  try{ const j=await api('POST','/api/auth/login-verify',{email,code:e.target.code.value}); csrfToken=j.csrf_token||csrfToken;
    location.hash = j.user.role==='owner' ? '#/admin' : j.user.role==='manager' ? '#/manager' : j.user.role==='staff' ? '#/manager' : '#/';
  }catch(err){ alert(err.message); } };
function renderForgot(){
  app.innerHTML=`<h1>Forgot password</h1><div class="panel"><form onsubmit="doForgot(event)">
  <label>Email</label><input name="email" type="email" required placeholder="you@example.com">
  <button class="btn" style="margin-top:10px">Email me a reset link</button><span id="fpMsg" class="muted"></span></form>
  <p class="muted">The reset link expires in 30 minutes. If email is not configured yet, we will say so honestly instead of pretending a link was sent.</p>
  <p class="muted">Remembered it? <a href="#/login">Log in</a>.</p></div>`;
}
window.doForgot=async(e)=>{ e.preventDefault(); const f=e.target,btn=f.querySelector('button'); btn.disabled=true;
  try{ const j=await api('POST','/api/auth/forgot-password',{email:f.email.value});
    document.getElementById('fpMsg').textContent=' ✓ '+(j.note||'Check your email.');
    if(j.dev_link) document.getElementById('fpMsg').innerHTML=' ✓ Local development reset link: <a href="'+esc(j.dev_link)+'">open reset page</a>';
  }catch(err){ document.getElementById('fpMsg').textContent=' ✗ '+err.message; }
  finally{ btn.disabled=false; } };
function renderReset(){
  const q=new URLSearchParams((location.hash.split('?')[1]||''));
  app.innerHTML=`<h1>Reset password</h1><div class="panel"><form onsubmit="doReset(event)">
  <label>Email</label><input name="email" type="email" required value="${esc(q.get('email')||'')}">
  <label>Reset token (from the email link)</label><input name="token" required value="${esc(q.get('token')||'')}">
  <label>New password (8+ characters)</label><input name="new_password" type="password" required minlength="8">
  <button class="btn" style="margin-top:10px">Set new password</button><span id="rpMsg" class="muted"></span></form>
  <p class="muted">Link expired? <a href="#/forgot-password">Request a new one</a>.</p></div>`;
}
window.doReset=async(e)=>{ e.preventDefault(); const f=e.target,btn=f.querySelector('button'); btn.disabled=true;
  try{ const j=await api('POST','/api/auth/reset-password',{email:f.email.value,token:f.token.value,new_password:f.new_password.value});
    document.getElementById('rpMsg').innerHTML=' ✓ '+esc(j.note||'Password reset.')+' <a href="#/login">Log in</a>'; f.reset();
  }catch(err){ document.getElementById('rpMsg').textContent=' ✗ '+err.message; }
  finally{ btn.disabled=false; } };
function renderRegister(){
  app.innerHTML=`<h1>Register</h1>
  <div class="panel"><h3>Customer — exactly one contact channel</h3><form onsubmit="doRegCustomer(event)">
  <label>Name</label><input name="name" required>
  <p class="muted">Choose how we send your verification code:</p>
  <label><input type="radio" name="ctype" value="email" checked style="width:auto"> Email — code sent to your email</label>
  <label class="muted"><input type="radio" name="ctype" value="phone" disabled style="width:auto"> Phone — not available yet (coming soon)</label>
  <label>Email</label><input name="email" type="email" required placeholder="you@example.com">
  <label>Password (8+ characters)</label><input name="password" type="password" required>
  <button class="btn" style="margin-top:10px">Register as customer</button><span id="rcMsg" class="muted"></span></form><div id="rcCode"></div></div>
  <div class="panel"><h3>Manager — your account is created by the Portal Admin</h3><p class="muted">Managers cannot register themselves. Ask the Portal Admin to create your manager account — a setup code will be emailed to your email. Then activate it here.</p>
  <form onsubmit="doManagerSetup(event)">
  <label>Email (the one the admin used)</label><input name="email" type="email" required>
  <label>Setup code (6 digits, from the email)</label><input name="code" required>
  <label>Your new password (8+ characters)</label><input name="password" type="password" required>
  <button class="btn" style="margin-top:10px">Activate manager account</button><span id="msMsg" class="muted"></span></form></div>
  <div class="panel" id="verifyPanel" hidden><h3>Verify your account</h3><p class="muted">Enter the 6-digit code we sent to your email.</p><form onsubmit="doVerify(event)">
  <label>Email used at registration</label><input name="identifier" required>
  <label>6-digit code</label><input name="code" required>
  <button class="btn" style="margin-top:10px">Verify</button><span id="vMsg" class="muted"></span></form>
  <p class="muted">Didn't get the code? <a href="#" onclick="doRequestCode();return false">Send a new one</a></p></div>`;
}
window.doRegCustomer=async(e)=>{ e.preventDefault(); const f=e.target; const ct=f.ctype.value;
  const body={name:f.name.value,password:f.password.value,email:f.email.value};
  try{ const j=await api('POST','/api/auth/register-customer',body);
    const note = j.dev_code
      ? 'Account created. Local development code: <b>'+esc(j.dev_code)+'</b> — enter it in the verify form below.'
      : 'Account created. We emailed your verification code — enter it in the verify form below.';
    document.getElementById('rcCode').innerHTML=`<div class="ok">${note}</div>`;
    const vp=document.getElementById('verifyPanel'); if(vp){ vp.hidden=false; const idf=vp.querySelector('input[name="identifier"]'); if(idf&&body.email) idf.value=body.email; vp.scrollIntoView({behavior:'smooth',block:'center'}); }
  }
  catch(err){ document.getElementById('rcMsg').textContent=' ✗ '+err.message; } };
window.doManagerSetup=async(e)=>{ e.preventDefault(); const f=e.target;
  try{ const j=await api('POST','/api/auth/manager-setup',{email:f.email.value,code:f.code.value,password:f.password.value});
    document.getElementById('msMsg').textContent=' ✓ '+(j.message||j.note||'Password set. Sign in now.'); f.reset();
  }
  catch(err){ document.getElementById('msMsg').textContent=' ✗ '+err.message; } };
window.doRequestCode=async()=>{
  const vals=await openFormModal('Send a new verification code', [
    {key:'identifier', label:'Email used at registration', type:'text', required:true, placeholder:'you@example.com'},
  ], 'Send new code');
  if(!vals) return;
  try{ const j=await api('POST','/api/auth/request-code',{email:vals.identifier});
    alert(j.dev_code ? 'Local development code: '+j.dev_code : 'If an unverified account exists for that email, a new code was sent.');
  }catch(err){ alert(err.message); }
};
window.doVerify=async(e)=>{ e.preventDefault(); const f=e.target;
  try{ const j=await api('POST','/api/auth/verify',{email:f.identifier.value,code:f.code.value}); csrfToken=j.csrf_token||csrfToken; document.getElementById('vMsg').textContent=' ✓ Verified — you are signed in.'; }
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
  <div class="dash"><aside class="dash-side">${items.map(it=>`<button type="button" class="${it[0]===active?'active':''}" onclick="${goFn}('${it[0]}')"><span class="dot"></span>${esc(it[1])}${it[2]?` <span class="side-count">${it[2]}</span>`:''}</button>`).join('')}</aside>
  <div class="dash-main">${content}</div></div></div>`;
}
window.dashGo = (k)=>{ dashAdmin = k; if(adminData) paintAdmin(); };
window.dashMgrGo = (k)=>{ dashMgr = k; if(mgrData) paintManager(); };

async function renderManager(my){ my = my ?? ++renderSeq; mgrMy = my;
  if(!me){ app.innerHTML='<h1>Manager sign-in</h1><div class="panel"><p>Manager accounts are created by the Portal Admin — managers cannot register themselves. Your setup/access code is emailed to you; activate it on the <a href="#/register">Register page</a>, then log in here. Staff use the code their manager sent them (see <a href="#/staff">Staff sign-in</a>).</p><p><a class="btn" href="#/login">Manager log in</a> <a class="btn" href="#/register" style="background:#fff;color:var(--green-dark);border:2px solid var(--green)">Activate setup code</a></p></div>'; return; }
  if(me.role==='staff'){
    const j0=await api('GET','/api/manager/vendors').catch(e=>({error:e.message}));
    if(j0.error){ paint(my, `<div class="err">${esc(j0.error)}</div>`); return; }
    const sv=normalizeVendor((j0.vendors||[])[0]);
    if(!sv){ paint(my, '<p>No vendor assigned to your staff account yet. Ask your manager.</p>'); return; }
    const j={vendor:sv, menu:sv.menu};
    const menuHtml = `<div class="panel"><h3>Menu — ${esc(j.vendor.name)}</h3><p class="muted">You can manage menu and availability for your assigned vendor only.</p>${j.menu.map(m=>`<div class="menu-item"><span>${esc(m.name)} — PKR ${m.price_pkr}</span><span>${m.available?'Available':'Unavailable'} <button class="small" onclick="staffToggle(${m.id},${m.available?0:1})">Toggle availability</button> <button class="small danger" onclick="staffDelete(${m.id})">Delete</button></span></div>`).join('')}</div>`;
    paint(my, dashShell('Staff Panel', j.vendor.name, [['menu','Menu', j.menu.length]], 'menu', 'dashStaffGo', menuHtml));
    window.dashStaffGo = ()=>{};
    window.staffToggle=async(id,avail)=>{ await api('PATCH','/api/manager/vendors/'+j.vendor.id+'/menu',{menu_item_id:id,available:!!avail}); renderManager(); };
    window.staffDelete=async(id)=>{ const vals=await openFormModal('Delete this dish from the menu?', [], 'Delete'); if(!vals) return; await api('DELETE','/api/manager/vendors/'+j.vendor.id+'/menu',{menu_item_id:id}); renderManager(); };
    return;
  }
  if(me.role!=='manager'){ paint(my, '<p>This panel is for managers. Admins use <a href="#/admin">Admin Panel</a>.</p>'); return; }
  const jv=await api('GET','/api/manager/vendors');
  const mv=normalizeVendor((jv.vendors||[])[0]);
  const j={vendor:mv};
  if(mv){
    const [payJ,certJ]=await Promise.all([
      api('GET','/api/manager/payments').catch(()=>({payments:[]})),
      api('GET','/api/manager/certificates').catch(()=>({certificates:[]}))]);
    mv.payments=(payJ.payments||[]).filter(x=>Number(x.vendor_id)===Number(mv.id));
    mv.certificates=certJ.certificates||[];
    // Vercel API has no manager-side list for update requests / listing
    // reports yet; shown empty rather than faked.
    mv.update_requests=[]; mv.reports=[];
  }
  if(!j.vendor){
    paint(my, `<h1>Manager Panel</h1><p class="muted">No vendor assigned to your account yet. You can submit your own below, or ask the Portal Admin to assign an existing listing to your email.</p><div class="panel"><h3>Submit your vendor (one only)</h3><form onsubmit="submitVendor(event)">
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
  const planLine=plansJ&&plansJ.plans
    ? Object.entries(plansJ.plans).map(([n,p])=>`${n} ${p.days} days PKR ${p.price.toLocaleString()}`).join(' · ')
    : 'Basic 30 days PKR 1,500 · Premium 90 days PKR 4,500 · Featured 90 days PKR 9,000';
  const catOpts=['Desi','BBQ','Karahi','Fast Food','Sweets','Chinese','Bakery','Beverages']
    .map(c=>`<option${c===v.category?' selected':''}>${c}</option>`).join('');
  const pendingPay=(v.payments||[]).filter(p=>p.status==='pending').length;
  const pendingReq=(v.update_requests||[]).filter(r=>r.status==='pending').length;
  const secs={
  overview:`<p><span class="badge plan">${esc(v.status)}</span> <span class="badge">${esc(v.subscription_plan||'No plan yet')}</span> ${v.subscription_expires_at?`<span class="badge">Subscription until ${esc(v.subscription_expires_at.slice(0,10))}</span>`:''}</p>
  <div class="cards"><div class="card"><div class="num">${v.menu.length}</div><div class="lbl">Menu items</div></div><div class="card"><div class="num">${v.reviews.length}</div><div class="lbl">Reviews</div></div><div class="card"><div class="num">${v.payments.filter(p=>p.status==='approved').reduce((a,p)=>a+p.amount_pkr,0).toLocaleString()}</div><div class="lbl">PKR approved payments</div></div><div class="card"><div class="num">${pendingPay}</div><div class="lbl">Payments pending</div></div></div>
  <div class="panel"><h3>Your listing at a glance</h3><p><b>${esc(v.name)}</b> · ${esc(v.category)} · ${esc(v.city)} · ${esc(v.area||'')}</p><p class="muted">${esc(v.description||'')}</p><p>${v.open_now?'<span style="color:var(--green-dark);font-weight:800">● Open now</span>':'<span class="muted">Currently closed</span>'} · Delivery ${v.delivery_enabled?'enabled':'off'} · ${esc(v.payment_methods||'Cash on Delivery')}</p><p><a class="btn" href="#/vendor/${v.id}">View public page</a> <a class="btn" href="#/offers" style="background:#fff;color:var(--green-dark);border:2px solid var(--green)">See plans</a></p></div>
  ${pendingPay||pendingReq?`<div class="panel"><h3>Needs your attention</h3>${pendingPay?`<p>${pendingPay} payment(s) waiting for admin approval.</p>`:''}${pendingReq?`<p>${pendingReq} update request(s) waiting for admin approval.</p>`:''}</div>`:''}`,
  details:`<div class="panel"><h3>Edit details</h3><p class="muted">Description, area, address, city, category, open/closed and delivery settings change here instantly. Name, maps link, delivery phone, images and slug need an admin-approved update request (see Update requests).</p>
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
    <label><input type="checkbox" name="halal_declared" style="width:auto"${v.halal_declared?' checked':''}> Our food is Halal (shown as restaurant-declared; Zaiqa marks it verified only after admin verification)</label>
    <label>Payment methods you accept</label>
    <div>${['Cash on Delivery','JazzCash','Easypaisa','Bank Transfer'].map(m=>`<label style="display:inline-block;margin-right:14px"><input type="checkbox" name="pay_${m}" style="width:auto"${(v.payment_methods||'').includes(m)?' checked':''}> ${m}</label>`).join('')}</div>
    <button class="btn" style="margin-top:10px">Save details</button><span id="edMsg" class="muted"></span></form>
    ${v.status==='approved'?'<p class="muted">Note: name, phone and link changes need admin approval (Update requests); other details save instantly.</p>':''}</div>`,
  hours:`<div class="panel"><h3>Opening hours</h3><p class="muted">The page shows a live "Open now" badge from these hours (Pakistan time). Tick a day as closed when the kitchen is shut.</p>
  <form onsubmit="saveHours(event,${v.id})">
  ${[0,1,2,3,4,5,6].map(d=>{ const h=(v.hours||[]).find(x=>x.day===d); return `<div class="hours-row"><b style="width:90px">${DAY_NAMES[d]}</b>
  <label style="display:inline"><input type="checkbox" name="closed_${d}" style="width:auto"${h&&h.closed?' checked':''}> Closed</label>
  <input name="open_${d}" type="time" value="${h&&h.open?esc(h.open):'11:00'}" style="width:120px">
  <input name="close_${d}" type="time" value="${h&&h.close?esc(h.close):'23:00'}" style="width:120px"></div>`; }).join('')}
  <button class="btn" style="margin-top:10px">Save hours</button><span id="hoursMsg" class="muted"></span></form></div>`,
  menu:`<div class="panel"><h3>Add menu item</h3><form onsubmit="addMenu(event)"><div class="row"><div><label>Name</label><input name="name" required></div><div><label>Price (PKR)</label><input name="price_pkr" type="number" required></div></div><button class="btn" style="margin-top:10px">Add item</button></form>
  <h4>Menu</h4>${v.menu.map(m=>`<div class="menu-item"><span>${esc(m.name)} — PKR ${m.price_pkr}</span><span>${m.available?'Available':'Unavailable'} <button class="small" onclick="mgrToggle(${m.id},${m.available?0:1})">Toggle</button> <button class="small danger" onclick="mgrDelete(${m.id})">Delete</button></span></div>`).join('')}</div>`,
  payments:`<div class="panel"><h3>Subscription payment</h3><form onsubmit="payPlan(event,${v.id})">
    <div class="row"><div><label>Plan</label><select name="plan">${plansJ&&plansJ.plans?Object.keys(plansJ.plans).map(n=>`<option>${esc(n)}</option>`).join(''):'<option>Basic</option><option>Premium</option><option>Featured</option>'}</select></div>
    <div><label>Method</label><select name="method"><option>Bank Transfer</option><option>Easypaisa</option><option>JazzCash</option><option>Sadapay</option><option>Nayapay</option><option>Manual Reference</option></select></div>
    <div><label>Reference / transaction ID</label><input name="reference_text" required></div></div>
    <label>Payment proof file (PNG/JPEG/PDF, under 5 MB, optional)</label><input name="proof_file" type="file" accept=".png,.jpg,.jpeg,.pdf">
    <p class="muted">${esc(planLine)}. Proof is checked by MIME type and file signature on the server.</p>
    <button class="btn">Submit payment</button><span id="payMsg" class="muted"></span></form>
    <h4>Payments</h4>${v.payments.map(p=>`<p>${esc(p.plan)} — PKR ${p.amount_pkr} — ${esc(p.method)} — ${esc(p.status)}</p>`).join('')||'<p class="muted">No payments yet.</p>'}</div>`,
  requests:`<div class="panel"><h3>Sensitive-field update request</h3><p class="muted">Name, Google Maps URL, delivery phone, image URLs and slug can only change after admin approval.</p>
  <form onsubmit="updateReq(event,${v.id})"><label>New business name (optional)</label><input name="name"><label>New Google Maps URL (optional)</label><input name="google_maps_url"><button class="btn" style="margin-top:10px">Request update</button><span id="urMsg" class="muted"></span></form>
  <h4>Update requests</h4><p class="muted">Submitted requests are decided by the Portal Admin; this panel cannot list them yet on the Vercel API.</p></div>`,
  certificates:`<div class="panel"><h3>Certificates</h3><form onsubmit="addCert(event,${v.id})"><label>Certificate type</label><input name="cert_type" required placeholder="e.g. Food Licence"><label>Certificate file (PNG/JPEG/PDF, under 5 MB, optional)</label><input name="cert_file" type="file" accept=".png,.jpg,.jpeg,.pdf"><button class="btn" style="margin-top:10px">Submit certificate</button><span id="certMsg" class="muted"></span></form>
  ${v.certificates.map(c=>`<p>${esc(c.cert_type)} — ${esc(c.status)}</p>`).join('')||'<p class="muted">No certificates yet.</p>'}</div>`,
  gallery:`<div class="panel"><h3>Gallery photo (needs admin approval before it shows publicly)</h3><form onsubmit="addGallery(event)"><label>Image URL</label><input name="url" required placeholder="https://…"><label>Caption</label><input name="caption"><button class="btn" style="margin-top:10px">Submit gallery photo</button><span id="galMsg" class="muted"></span></form>
  <h4>Gallery</h4>${v.gallery.map(g=>`<p>${esc(g.url.slice(0,60))} — ${esc(g.status)}</p>`).join('')||'<p class="muted">No gallery photos yet.</p>'}</div>`,
  reports:`<div class="panel"><h3>Reports about your listing</h3><p class="muted">Visitors can report a wrong phone, a closed shop, a moved location or a wrong price — those go to the Portal Admin. Listing them here is not supported by the Vercel API yet.</p></div>`,
  staff:`<div class="panel"><h3>Add staff (menu/availability only, for this vendor)</h3><form onsubmit="addStaff(event)"><label>Staff name</label><input name="name" required><label>Staff email</label><input name="email" type="email" required><p class="muted">A setup code is emailed to the staff member; they set their own password from the Register page.</p><button class="btn" style="margin-top:10px">Add staff</button><span id="staffMsg" class="muted"></span></form>
  <p class="muted">Staff can only manage menu and availability for this vendor — never vendor details, payments or admin routes.</p></div>`,
  };
  const items=[['overview','Overview'],['details','My details'],['hours','Opening hours'],['menu','Menu',v.menu.length],['payments','Payments',pendingPay||null],['requests','Update requests',pendingReq||null],['certificates','Certificates'],['gallery','Gallery'],['reports','Reports'],['staff','Staff']];
  paint(my, dashShell('Manager Panel', v.name, items, dashMgr in secs ? dashMgr : 'overview', 'dashMgrGo', secs[dashMgr in secs ? dashMgr : 'overview']));
  animateCounters();
  window.editDetails=async(e,id)=>{ e.preventDefault(); const f=e.target;
    try{ await api('PATCH','/api/manager/vendors/'+id,{category:f.category.value,city:f.city.value,area:f.area.value,address:f.address.value,description:f.description.value,open:f.open.checked,delivery_enabled:f.delivery_enabled.checked,delivery_fee_pkr:+f.delivery_fee_pkr.value,min_order_pkr:+f.min_order_pkr.value,delivery_time:f.delivery_time.value,halal_declared:f.halal_declared.checked,payment_methods:['Cash on Delivery','JazzCash','Easypaisa','Bank Transfer'].filter(m=>f['pay_'+m].checked).join(', ')||'Cash on Delivery'});
      document.getElementById('edMsg').textContent=' ✓ Details saved.'; renderManager(); }
    catch(err){ document.getElementById('edMsg').textContent=' ✗ '+err.message; } };
  window.payPlan=async(e,id)=>{ e.preventDefault(); const f=e.target;
    try{ const body={plan:f.plan.value,method:f.method.value,reference_text:f.reference_text.value,vendor_id:id};
      const file=f.proof_file.files[0];
      if(file){ const up=await api('POST','/api/uploads',{kind:'proof',content_base64:await fileToBase64(file)}); body.proof_key=up.key; }
      const j=await api('POST','/api/manager/payments',body); document.getElementById('payMsg').textContent=' ✓ Payment submitted (PKR '+j.amount_pkr+', pending admin approval).'; renderManager(); }
    catch(err){ document.getElementById('payMsg').textContent=' ✗ '+err.message; } };
  window.addGallery=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ await api('POST','/api/manager/vendors/'+v.id+'/gallery',{url:f.url.value,caption:f.caption.value}); renderManager(); }catch(err){ document.getElementById('galMsg').textContent=' ✗ '+err.message; } };
  window.addStaff=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const j=await api('POST','/api/manager/staff',{vendor_id:v.id,name:f.name.value,email:f.email.value}); document.getElementById('staffMsg').textContent=' ✓ Staff added (id '+j.id+'). '+(j.note||''); f.reset(); }
    catch(err){ document.getElementById('staffMsg').textContent=' ✗ '+err.message; } };
  window.updateReq=async(e,id)=>{ e.preventDefault(); const f=e.target; const body={}; if(f.name.value) body.name=f.name.value; if(f.google_maps_url.value) body.google_maps_url=f.google_maps_url.value;
    try{ const r=await api('PATCH','/api/manager/vendors/'+id,body); document.getElementById('urMsg').textContent=' ✓ '+(r.note||'Update requested.'); renderManager(); }catch(err){ document.getElementById('urMsg').textContent=' ✗ '+err.message; } };
  window.addMenu=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ await api('POST','/api/manager/vendors/'+v.id+'/menu',{name:f.name.value,price_pkr:+f.price_pkr.value}); renderManager(); }catch(err){ alert(err.message); } };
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
  if(!me){ app.innerHTML='<h1>Admin sign-in</h1><div class="panel"><p>The admin panel is for the Portal Admin (owner) only — there is no admin self-registration or access code. Log in with the owner account; managers and staff use their own setup/access codes from the <a href="#/manager">Manager</a> / <a href="#/staff">Staff</a> pages.</p><p><a class="btn" href="#/login">Admin log in</a></p></div>'; return; }
  if(me.role!=='owner'){ app.innerHTML='<div class="err">Admin panel is for the Portal Admin (owner) only. Your role: '+esc(me.role)+'</div>'; return; }
  const [lreports, vendors, pays, reqs0, reviews, certs, gallery, users, contacts, plans] = await Promise.all([
    api('GET','/api/admin/reports'), api('GET','/api/admin/vendors'), api('GET','/api/admin/payments'),
    api('GET','/api/admin/update-requests'), api('GET','/api/admin/reviews'),
    api('GET','/api/admin/certificates'), api('GET','/api/admin/gallery'), api('GET','/api/admin/users'), api('GET','/api/admin/contacts'),
    api('GET','/api/admin/plans'),
  ]).catch(e=>{ paint(my, `<div class="err">${esc(e.message)}</div>`); return []; });
  if(!vendors) return;
  // Vercel API has no admin totals/activity/audit-log endpoints yet:
  // totals + activity are computed here from the real lists above;
  // the audit section says so instead of faking entries.
  vendors.vendors=(vendors.vendors||[]).map(normalizeVendor);
  const reqs={requests:reqs0.update_requests||reqs0.requests||[]};
  const auditLog={log:[], unavailable:true};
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
  adminData={rep, vendors, pays, reqs, reviews, auditLog, certs, gallery, users, contacts, activity, lreports, plans};
  paintAdmin();
}
function paintAdmin(){
  const my=adminMy, d=adminData; if(!d) return;
  const {rep, vendors, pays, reqs, reviews, auditLog, certs, gallery, users, contacts, activity, lreports, plans}=d;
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
  <h3>Menus not updated for 60+ days</h3><p class="muted">Menu update timestamps are not exposed by the Vercel API yet.</p>
  <p>Listing reports pending: <b>${t.listing_reports_pending||0}</b></p></div>`,
  vendors:`<div class="panel"><h3>Vendors — approve / reject / suspend / assign</h3><p class="muted">Unclaimed listings show "Unassigned" — assign each one to a registered manager by their user ID (see Managers section). A manager only ever sees their own vendor(s).</p><div class="table-wrap"><table><tr><th>Name</th><th>City</th><th>Status</th><th>Plan</th><th>Manager</th><th>Actions</th></tr>${vendors.vendors.map(v=>`<tr><td>${esc(v.name)}</td><td>${esc(v.city)}</td><td>${esc(v.status)}</td><td>${esc(v.subscription_plan||'—')}</td><td>${v.manager_id?('Manager #'+v.manager_id):'Unassigned'}</td><td>
    <button class="small" onclick="adminAssign(${v.id})">Assign</button>
    <button class="small" onclick="adminVendor(${v.id},'approve')">Approve</button>
    <button class="small ghost" onclick="adminVendorReason(${v.id},'reject')">Reject</button>
    <button class="small danger" onclick="adminVendorReason(${v.id},'suspend')">Suspend</button>
    <button class="small ghost" onclick="adminVendor(${v.id},'approve')">Unsuspend</button>
    <button class="small" onclick="adminVerifyHalal(${v.id})">Verify halal</button>${v.is_demo?` <button class="small" onclick="adminMarkReal(${v.id})">Mark listing REAL (verified)</button> <span class="badge">SAMPLE</span>`:''}
    <button class="small ghost" onclick="adminEmergencyEdit(${v.id})">Emergency rename</button></td></tr>`).join('')}</table></div>
  <p class="muted">Emergency rename requires a safety reason (5+ characters). Vendor deletion and unassign are not supported by the Vercel API yet.</p></div>`,
  managers:`<div class="panel"><h3>Create a manager account</h3><p class="muted">Managers cannot register themselves. Create the account here — a setup code is emailed to their email, and they activate it from the Register page with their own password. Then assign their vendor from the Vendors section.</p>
  <form onsubmit="adminCreateManager(event)"><div class="row"><div><label>Manager name</label><input name="name" required></div><div><label>Manager email</label><input name="email" type="email" required></div></div>
  <button class="btn" style="margin-top:10px">Create manager</button><span id="cmMsg" class="muted"></span></form></div>
  <div class="panel"><h3>Users — suspend / activate</h3>${users.users.map(u=>`<p>#${u.id} ${esc(u.name)} (${esc(u.email||u.phone||'')}) — ${esc(u.role)} — ${esc(u.status)} ${u.role!=='owner'?`<button class="small ghost" onclick="adminUser(${u.id},'suspend')">Suspend</button> <button class="small" onclick="adminUser(${u.id},'activate')">Activate</button>`:''}</p>`).join('')}</div>`,
  plans:`<div class="panel"><h3>Subscription plans — published by you</h3><p class="muted">Only published plans appear on the manager-only Plans page and can be bought. Unpublishing a plan stops new sales; payments already submitted for it still work.</p>
  ${plans.plans.map(p=>`<p>#${p.id} <b>${esc(p.name)}</b> — ${p.days} days — PKR ${p.price_pkr} — ${p.published?'Published':'Unpublished'} <button class="small" onclick="adminPlanEdit(${p.id},${p.days},${p.price_pkr})">Edit</button> <button class="small" onclick="adminPlanToggle(${p.id},${p.published?0:1})">${p.published?'Unpublish':'Publish'}</button></p>`).join('')||'<p class="muted">No plans yet.</p>'}
  <form onsubmit="adminCreatePlan(event)"><div class="row"><div><label>New plan name</label><input name="name" required placeholder="e.g. Starter"></div><div><label>Days</label><input name="days" type="number" min="1" max="365" required value="30"></div><div><label>Price (PKR)</label><input name="price_pkr" type="number" min="0" required value="500"></div></div>
  <button class="btn" style="margin-top:10px">Add plan (published)</button><span id="planMsg" class="muted"></span></form></div>`,
  payments:`<div class="panel"><h3>Payments</h3>${pays.payments.map(p=>`<p>#${p.id} Manager #${p.manager_id} — ${esc(p.plan)} PKR ${Number(p.amount_pkr).toLocaleString()} — ${esc(p.method)} — ${esc(p.status)} ${p.status==='pending'?`<button class="small" onclick="adminPay(${p.id},'approve')">Approve</button> <button class="small ghost" onclick="adminPay(${p.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">No payments.</p>'}</div>`,
  approvals:`<div class="panel"><h3>Certificates</h3>${certs.certificates.map(c=>`<p>#${c.id} Manager #${c.manager_id} — ${esc(c.cert_type)} — ${esc(c.status)} ${c.status==='pending'?`<button class="small" onclick="adminCert(${c.id},'approve')">Approve</button> <button class="small ghost" onclick="adminCert(${c.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">No certificates.</p>'}</div>
  <div class="panel"><h3>Gallery images (pending approval)</h3>${gallery.gallery.filter(g=>g.status==='pending').map(g=>`<p>#${g.id} Vendor #${g.vendor_id} — ${esc(g.url.slice(0,60))} <button class="small" onclick="adminGallery(${g.id},'approve')">Approve</button> <button class="small ghost" onclick="adminGallery(${g.id},'reject')">Reject</button></p>`).join('')||'<p class="muted">No pending gallery images.</p>'}</div>
  <div class="panel"><h3>Update requests</h3>${reqs.requests.map(r=>`<p>#${r.id} Vendor #${r.vendor_id} — ${esc(r.status)} — ${esc(r.fields_json)} ${r.status==='pending'?`<button class="small" onclick="adminUpd(${r.id},'approve')">Approve</button> <button class="small ghost" onclick="adminUpd(${r.id},'reject')">Reject</button>`:''}</p>`).join('')||'<p class="muted">None.</p>'}</div>`,
  reports:`<div class="panel"><h3>Listing reports — wrong info / wrong prices</h3><p class="muted">Resolve/dismiss actions are not supported by the Vercel API yet; reports are listed for review.</p>${lreports.reports.map(r=>`<p>#${r.id} Vendor #${r.vendor_id} — ${esc(r.type)} — ${esc(r.status)} — ${esc(r.message)}</p>`).join('')||'<p class="muted">No reports.</p>'}</div>`,
  reviews:`<div class="panel"><h3>Reviews — moderation</h3>${reviews.reviews.slice(0,20).map(r=>`<p>#${r.id} Vendor #${r.vendor_id} — Customer #${r.customer_id} — ${esc(r.status)} — ${esc(r.comment.slice(0,80))} <button class="small ghost" onclick="adminReview(${r.id},'delete')">Soft-delete</button> <button class="small" onclick="adminReview(${r.id},'restore')">Restore (admin only)</button></p>`).join('')||'<p class="muted">No reviews.</p>'}</div>`,
  messages:`<div class="panel"><h3>Contact messages</h3>${contacts.contacts.slice(0,20).map(c=>`<p>${esc(c.name)} (${esc(c.email)}) — ${esc(c.subject)}: ${esc(c.message.slice(0,100))}</p>`).join('')||'<p class="muted">No contact messages.</p>'}</div>`,
  audit:`<div class="panel"><h3>Audit log</h3><p class="muted">The audit log is recorded server-side but is not exposed by the Vercel API yet, so it cannot be listed here.</p></div>`,
  };
  const items=[['overview','Overview'],['vendors','Vendors',pendingVendors||null],['managers','Managers'],['plans','Plans'],['payments','Payments',pendingPays||null],['approvals','Approvals',pendingApprovals||null],['reports','Reports',pendingReports||null],['reviews','Reviews'],['messages','Messages'],['audit','Audit log']];
  paint(my, dashShell('Admin Dashboard', 'Portal Admin overview.', items, dashAdmin in secs ? dashAdmin : 'overview', 'dashGo', secs[dashAdmin in secs ? dashAdmin : 'overview']));
  animateCounters();
  window.adminVendor=async(id,act)=>{ await api('POST',`/api/admin/vendors/${id}/${act}`,{}); renderAdmin(); };
  window.adminVendorReason=async(id,act)=>{ const noun=act==='reject'?'rejection':act==='suspend'?'suspension':act; const vals=await openFormModal('Reason for '+noun, [{key:'reason', label:'Reason (required)', type:'textarea', required:true}], 'Send'); if(!vals) return; await api('POST',`/api/admin/vendors/${id}/${act}`,{reason:vals.reason}); renderAdmin(); };
  window.adminPay=async(id,act)=>{ const body={}; if(act==='reject'){ const vals=await openFormModal('Reject payment', [{key:'reason', label:'Rejection reason', type:'textarea', required:true}], 'Reject payment'); if(!vals) return; body.reason=vals.reason; } await api('POST',`/api/admin/payments/${id}/${act}`,body); renderAdmin(); };
  window.adminUpd=async(id,act)=>{ const body={}; if(act==='reject'){ const vals=await openFormModal('Reject update request', [{key:'reason', label:'Rejection reason', type:'textarea', required:true}], 'Reject request'); if(!vals) return; body.reason=vals.reason; } await api('POST',`/api/admin/update-requests/${id}/${act}`,body); renderAdmin(); };
  window.adminReview=async(id,act)=>{ await api('POST',`/api/admin/reviews/${id}/${act}`,{reason:'Moderated from admin panel'}); renderAdmin(); };
  window.adminCert=async(id,act)=>{ const body={}; if(act==='reject'){ const vals=await openFormModal('Reject certificate', [{key:'reason', label:'Rejection reason', type:'textarea', required:true}], 'Reject certificate'); if(!vals) return; body.reason=vals.reason; } await api('POST',`/api/admin/certificates/${id}/${act}`,body); renderAdmin(); };
  window.adminGallery=async(id,act)=>{ await api('POST',`/api/admin/gallery/${id}/${act}`,{}); renderAdmin(); };
  window.adminUser=async(id,act)=>{ await api('POST',`/api/admin/users/${id}/${act}`,{}); renderAdmin(); };
  window.adminVerifyHalal=async(id)=>{ await api('POST',`/api/admin/vendors/${id}/verify-halal`,{}); renderAdmin(); };
  window.adminMarkReal=async(id)=>{ const reason=prompt('How did you verify this restaurant is real? (real phone/prices/hours checked)'); if(!reason) return; try{ await api('POST',`/api/admin/vendors/${id}/mark-real`,{reason}); renderAdmin(); }catch(e){ alert(e.message); } };
  window.adminAssign=async(id)=>{ const vals=await openFormModal('Assign vendor to a manager', [{key:'manager_id', label:'Manager user ID (see Managers section, #id)', type:'text', required:true, placeholder:'e.g. 3'}], 'Assign'); if(!vals) return; try{ await api('POST',`/api/admin/vendors/${id}/assign-manager`,{manager_id:Number(vals.manager_id)}); renderAdmin(); }catch(e){ alert(e.message); } };
    window.adminEmergencyEdit=async(id)=>{ const vals=await openFormModal('Emergency rename', [{key:'reason', label:'Safety reason (5+ characters, required)', type:'textarea', required:true}, {key:'name', label:'New vendor name', type:'text', required:true}], 'Save edit'); if(!vals) return; if(vals.reason.trim().length<5){ alert('Safety reason must be 5+ characters.'); return; } try{ await api('PATCH','/api/manager/vendors/'+id,{name:vals.name}); renderAdmin(); }catch(e){ alert(e.message); } };
  window.adminCreateManager=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ const j=await api('POST','/api/admin/managers',{name:f.name.value,email:f.email.value});
      f.reset(); await renderAdmin();
      const el=document.getElementById('cmMsg'); if(el) el.textContent=' ✓ '+(j.message||j.note||'Manager created.'); }
    catch(err){ const el=document.getElementById('cmMsg'); if(el) el.textContent=' ✗ '+err.message; } };
  window.adminCreatePlan=async(e)=>{ e.preventDefault(); const f=e.target;
    try{ await api('POST','/api/admin/plans',{name:f.name.value,days:+f.days.value,price_pkr:+f.price_pkr.value});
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
