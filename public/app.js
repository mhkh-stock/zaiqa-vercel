
const $=id=>document.getElementById(id); let csrf=null,me=null,cart={},cartVendor=null;
const ORDERING=true;
function toast(m){const t=$('toast');t.textContent=m;t.style.display='block';setTimeout(()=>t.style.display='none',4200);}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,opts={}){const r=await fetch(path,{headers:{'Content-Type':'application/json',...(csrf?{'x-csrf-token':csrf}:{})},...opts});
 const d=await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||('Error '+r.status)); return d;}
const post=(p,b)=>api(p,{method:'POST',body:JSON.stringify(b||{})});
async function loadMe(){const d=await api('/api/auth/me');me=d.user;csrf=d.csrf_token;
 $('who').textContent=me?me.name+' ('+me.role+')':'';
 $('authBtn').textContent=me?'Sign out':'Sign in';$('notifBtn').hidden=!me; renderPanel();}
async function loadCats(){const d=await api('/api/categories');
 $('cat').innerHTML='<option value="">All categories</option>'+d.categories.map(c=>`<option>${esc(c)}</option>`).join('');}
async function loadVendors(){const p=new URLSearchParams();
 if($('q').value)p.set('q',$('q').value); if($('city').value)p.set('city',$('city').value);
 if($('cat').value)p.set('category',$('cat').value); if($('openNow').checked)p.set('open_now','1');
 const d=await api('/api/vendors?'+p); $('listNote').textContent=d.note;
 $('vendors').innerHTML=d.vendors.length?d.vendors.map(v=>`<article class="card">
  ${v.is_sample?'<span class="badge sample">SAMPLE — not a real restaurant</span>':''}
  <h3>${esc(v.name)}</h3><p class="muted">${esc(v.category)} · ${esc(v.city)}${v.area?' · '+esc(v.area):''}</p>
  <span class="badge ${v.open_now?'open':'closed'}">${v.open_now?'Open now':'Closed'}</span>
  ${v.halal_verified?'<span class="badge open">Halal verified</span>':v.halal_declared?'<span class="badge">Halal declared by vendor</span>':''}
  ${v.rating?`<span class="badge">★ ${v.rating} (${v.review_count})</span>`:''}
  <p>${esc(v.description)}</p>
  ${v.price_from_pkr?`<p class="price">PKR ${v.price_from_pkr}–${v.price_to_pkr}</p>`:''}
  ${v.matched_dishes?'<p class="muted">Dishes: '+v.matched_dishes.map(m=>esc(m.name)+' PKR '+m.price_pkr).join(', ')+'</p>':''}
  ${v.delivery_phone?`<p>Delivery: <a href="tel:${esc(v.delivery_phone)}">${esc(v.delivery_phone)}</a></p>`:''}
  <div class="rowflex"><button onclick="showVendor('${esc(v.slug)}')">View menu</button>
  ${v.whatsapp_url?`<a class="btn" href="${esc(v.whatsapp_url)}" target="_blank" rel="noopener">WhatsApp</a>`:''}
  ${me?`<button class="secondary" onclick="saveVendor(${v.id})">Save</button>`:''}</div></article>`).join('')
  :'<div class="card">No vendors match. Real listings appear after admin approval + subscription.</div>';}
window.saveVendor=async id=>{try{await post('/api/saved',{vendor_id:id});toast('Saved');}catch(e){toast(e.message);}};
window.showVendor=async slug=>{try{const d=await api('/api/vendors/'+slug);const v=d.vendor;
 cart={};cartVendor=v;
 $('detail').innerHTML=`<section class="card"><h2>${esc(v.name)} ${v.is_sample?'<span class="badge sample">SAMPLE</span>':''}</h2>
 <p class="muted">${esc(v.address)} ${esc(v.city)} · ${v.open_now?'Open now':'Closed'} ·
 Delivery ${v.delivery_enabled?('PKR '+v.delivery_fee_pkr+', min PKR '+v.min_order_pkr):'disabled'} ·
 Payment: ${esc(v.payment_methods.join(', '))}</p>
 ${v.delivery_phone?`<p>Phone: <a href="tel:${esc(v.delivery_phone)}">${esc(v.delivery_phone)}</a></p>`:''}
 <h3>Menu</h3>${v.menu.map(m=>`<div class="rowflex"><span style="flex:1"><b>${esc(m.name)}</b>
 <span class="muted">${esc(m.description)}</span></span><span class="price">PKR ${m.price_pkr}</span>
 ${ORDERING&&v.ordering_enabled&&m.available?`<button class="secondary" onclick="addCart(${m.id})">Add</button>`:
   m.available?'':'<span class="badge closed">Unavailable</span>'}</div>`).join('')||'<p>No menu yet.</p>'}
 ${ORDERING?(v.is_sample?'<p><b>SAMPLE listing — ordering is disabled.</b></p>':`
 <h3>Order via WhatsApp</h3><div id="cartBox" class="muted">Cart is empty.</div>
 <label>Your name<input id="oName"></label><label>Phone (03xxxxxxxxx)<input id="oPhone"></label>
 <label>Delivery address<textarea id="oAddr" rows="2"></textarea></label>
 <label>Instructions<input id="oInst"></label>
 <label>Payment<select id="oPay">${v.payment_methods.map(m=>`<option>${esc(m)}</option>`).join('')}</select></label>
 <p class="muted">Cash on Delivery, or manual payment confirmed by the vendor on WhatsApp. No online payment is taken.</p>
 <button onclick="placeOrder()">Record order & open WhatsApp</button>`):
 '<p><b>Directory only</b> — call or WhatsApp the vendor to order.</p>'}
 <h3>Reviews</h3>${v.reviews.map(r=>`<p>★ ${r.overall} — ${esc(r.comment)}
 <button class="secondary" onclick="flagReview(${r.id})">Flag</button></p>`).join('')||'<p class="muted">No reviews yet.</p>'}
 ${me&&!v.is_sample?`<label>Your review<textarea id="revText" rows="2"></textarea></label>
 <label>Overall (1-5)<input id="revScore" type="number" min="1" max="5" value="5"></label>
 <button class="secondary" onclick="sendReview(${v.id})">Post review</button>`:''}
 <h3>Report wrong info</h3><label>What is wrong?<select id="repType">
 <option value="wrong_phone">Wrong phone</option><option value="closed">Closed</option>
 <option value="wrong_price">Wrong price</option><option value="wrong_info">Wrong info</option>
 <option value="other">Other</option></select></label>
 <label>Details<input id="repMsg"></label>
 <button class="secondary" onclick="sendReport(${v.id})">Report</button></section>`;
 $('detail').scrollIntoView({behavior:'smooth'});}catch(e){toast(e.message);}};
window.addCart=id=>{cart[id]=(cart[id]||0)+1;renderCart();};
function renderCart(){const items=Object.entries(cart);
 $('cartBox').innerHTML=items.length?items.map(([id,q])=>{const m=cartVendor.menu.find(x=>x.id==id);
  return `${esc(m.name)} x${q} = PKR ${m.price_pkr*q}`;}).join('<br>'):'Cart is empty.';}
window.placeOrder=async()=>{try{const d=await post('/api/order-intents',{vendor_id:cartVendor.id,
 customer_name:$('oName').value,customer_phone:$('oPhone').value,delivery_address:$('oAddr').value,
 instructions:$('oInst').value,payment_method:$('oPay').value,
 items:Object.entries(cart).map(([id,qty])=>({menu_item_id:Number(id),qty}))});
 toast('Recorded. Grand total PKR '+d.grand_total_pkr+'. '+d.note);
 if(d.whatsapp_url)window.open(d.whatsapp_url,'_blank');}catch(e){toast(e.message);}};
window.flagReview=async id=>{try{await post('/api/reviews/'+id+'/flag',{reason:'reported'});toast('Flagged for admin');}catch(e){toast(e.message);}};
window.sendReview=async vid=>{try{const s=Number($('revScore').value);
 await post('/api/reviews',{vendor_id:vid,food:s,hygiene:s,value_rating:s,overall:s,comment:$('revText').value});
 toast('Review posted');}catch(e){toast(e.message);}};
window.sendReport=async vid=>{try{await post('/api/reports',{vendor_id:vid,type:$('repType').value,message:$('repMsg').value});
 toast('Report sent to admin');}catch(e){toast(e.message);}};
function authForm(mode){$('authTitle').textContent=mode;
 $('authBody').innerHTML=`
 ${mode!=='Sign in'?'<label>Name<input id="aName"></label>':''}
 <label>Email<input id="aEmail" type="email"></label>
 <label>Password<input id="aPw" type="password"></label>
 <div id="codeBox"></div>
 <div class="rowflex"><button onclick="doAuth('${mode}')">${mode}</button>
 ${mode==='Sign in'?`<button class="secondary" onclick="authForm('Register')">Register</button>
 <button class="secondary" onclick="authForm('Manager setup')">Manager setup</button>`
 :`<button class="secondary" onclick="authForm('Sign in')">Sign in</button>`}</div>
 <p class="muted">Login/verification codes go to your email (Brevo). Phone codes are not sent.</p>`;
 $('authDlg').showModal();}
window.authForm=authForm;
window.doAuth=async mode=>{try{
 if(mode==='Register'){const d=await post('/api/auth/register-customer',
   {name:$('aName').value,email:$('aEmail').value,password:$('aPw').value});
   codeStep(d,'/api/auth/verify');}
 else if(mode==='Manager setup'){codeStep({},'/api/auth/manager-setup',true);}
 else{const d=await post('/api/auth/login',{email:$('aEmail').value,password:$('aPw').value});
   if(d.needs_login_code)codeStep(d,'/api/auth/login-verify');
   else{$('authDlg').close();await loadMe();toast('Signed in');}}
 }catch(e){toast(e.message);}};
function codeStep(d,path,setup){$('codeBox').innerHTML=`<label>Email code<input id="aCode" inputmode="numeric"></label>
 ${d.dev_code?'<p class="muted">Local dev code: '+esc(d.dev_code)+'</p>':''}
 <button onclick="doCode('${path}',${setup?'true':'false'})">Verify code</button>`;}
window.doCode=async(path,setup)=>{try{const body={email:$('aEmail').value,code:$('aCode').value};
 if(setup)body.password=$('aPw').value;
 const d=await post(path,body);$('authDlg').close();
 if(setup)toast('Password set — sign in now');else{await loadMe();toast('Signed in');}
 }catch(e){toast(e.message);}};
$('authBtn').onclick=async()=>{if(me){await post('/api/auth/logout');me=null;csrf=null;await loadMe();loadVendors();}
 else authForm('Sign in');};
$('notifBtn').onclick=async()=>{try{const d=await api('/api/notifications');
 toast(d.notifications.length?d.notifications.slice(0,5).map(n=>n.title).join(' · '):'No alerts');
 await post('/api/notifications/read');}catch(e){toast(e.message);}};
async function renderPanel(){const p=$('panel');
 if(!me||!['owner','manager','staff'].includes(me.role)){p.hidden=true;return;}
 p.hidden=false;
 try{const d=await api('/api/manager/vendors');
  let adminHtml='';
  if(me.role==='owner'){const [vs,pays,upds,gals,certs,reps,cons]=await Promise.all([
    api('/api/admin/vendors'),api('/api/admin/payments'),api('/api/admin/update-requests'),
    api('/api/admin/gallery'),api('/api/admin/certificates'),api('/api/admin/reports'),api('/api/admin/contacts')]);
   adminHtml=`<h3>Admin — vendors</h3>${vs.vendors.map(v=>`<div class="rowflex"><span style="flex:1">
    <b>${esc(v.name)}</b> ${v.is_sample?'<span class="badge sample">SAMPLE</span>':''}
    <span class="muted">${esc(v.status)} · sub ${esc(v.subscription_plan||'none')} ${esc(v.subscription_expires_at||'')}</span></span>
    <button class="secondary" onclick="adminVendor(${v.id},'approve')">Approve</button>
    <button class="secondary" onclick="adminVendor(${v.id},'suspend')">Suspend</button>
    ${v.is_sample?`<button class="secondary" onclick="adminVendor(${v.id},'mark-real')">Mark real</button>`:''}
    <button class="secondary" onclick="adminVendor(${v.id},'verify-halal')">Verify halal</button></div>`).join('')}
   <h3>Admin — subscription payments (manual)</h3>${pays.payments.map(x=>`<div class="rowflex">
    <span style="flex:1">#${x.id} ${esc(x.plan)} PKR ${x.amount_pkr} · ${esc(x.method)} · ref ${esc(x.reference_text||'')} · <b>${esc(x.status)}</b></span>
    ${x.status==='pending'?`<button onclick="adminPay(${x.id},'approve')">Approve</button>
    <button class="danger" onclick="adminPay(${x.id},'reject')">Reject</button>`:''}</div>`).join('')||'<p class="muted">None.</p>'}
   <h3>Create manager</h3><label>Name<input id="mName"></label><label>Email<input id="mEmail"></label>
   <button onclick="createManager()">Create (setup code by email)</button>
   <h3>Vendor update requests</h3>${upds.update_requests.filter(x=>x.status==='pending').map(x=>`<div class="rowflex">
    <span style="flex:1">#${x.id} vendor ${x.vendor_id}: ${esc(x.fields_json)}</span>
    <button onclick="adminQueue('update-requests',${x.id},'approve')">Approve</button>
    <button class="danger" onclick="adminQueue('update-requests',${x.id},'reject')">Reject</button></div>`).join('')||'<p class="muted">None pending.</p>'}
   <h3>Gallery awaiting approval</h3>${gals.gallery.filter(x=>x.status==='pending').map(x=>`<div class="rowflex">
    <span style="flex:1">#${x.id} vendor ${x.vendor_id} ${esc(x.caption||'')}</span>
    <button onclick="adminQueue('gallery',${x.id},'approve')">Approve</button>
    <button class="danger" onclick="adminQueue('gallery',${x.id},'reject')">Reject</button></div>`).join('')||'<p class="muted">None pending.</p>'}
   <h3>Certificates</h3>${certs.certificates.filter(x=>x.status==='pending').map(x=>`<div class="rowflex">
    <span style="flex:1">#${x.id} ${esc(x.cert_type)} vendor ${x.vendor_id}</span>
    <button onclick="adminQueue('certificates',${x.id},'approve')">Approve</button>
    <button class="danger" onclick="adminQueue('certificates',${x.id},'reject')">Reject</button></div>`).join('')||'<p class="muted">None pending.</p>'}
   <h3>Listing reports</h3>${reps.reports.slice(0,10).map(x=>`<p>#${x.id} vendor ${x.vendor_id} · ${esc(x.type)} · ${esc(x.message)}</p>`).join('')||'<p class="muted">None.</p>'}
   <h3>Contact messages</h3>${cons.contacts.slice(0,10).map(x=>`<p><b>${esc(x.name)}</b> ${esc(x.email)} — ${esc(x.message)}</p>`).join('')||'<p class="muted">None.</p>'}
   <p><a class="btn" href="/api/admin/export">Download data export (JSON)</a></p>`;}
  p.innerHTML=`<h2>${me.role==='owner'?'Admin':'Vendor'} panel</h2>
  <h3>My vendors</h3>${d.vendors.map(v=>`<div class="rowflex"><span style="flex:1"><b>${esc(v.name)}</b>
   <span class="muted">${esc(v.status)}</span></span>
   <button class="secondary" onclick="addDish(${v.id})">Add dish</button>
   <button class="secondary" onclick="paySub(${v.id})">Pay subscription</button></div>`).join('')||'<p class="muted">None yet.</p>'}
  <h3>New vendor listing</h3><label>Name<input id="vName"></label>
  <label>Category<input id="vCat" value="Desi"></label><label>City<input id="vCity"></label>
  <label>Delivery phone<input id="vPhone"></label>
  <button onclick="createVendor()">Submit for approval</button>${adminHtml}`;
 }catch(e){p.innerHTML='<p>'+esc(e.message)+'</p>';}}
window.adminQueue=async(kind,id,a)=>{try{await post(`/api/admin/${kind}/${id}/${a}`);toast('Done');renderPanel();}catch(e){toast(e.message);}};
window.adminVendor=async(id,a)=>{try{await post(`/api/admin/vendors/${id}/${a}`);toast('Done');renderPanel();loadVendors();}catch(e){toast(e.message);}};
window.adminPay=async(id,a)=>{try{await post(`/api/admin/payments/${id}/${a}`);toast('Payment '+a);renderPanel();}catch(e){toast(e.message);}};
window.createManager=async()=>{try{const d=await post('/api/admin/managers',{name:$('mName').value,email:$('mEmail').value});
 toast(d.note+(d.dev_code?' Dev code: '+d.dev_code:''));}catch(e){toast(e.message);}};
window.createVendor=async()=>{try{const d=await post('/api/manager/vendors',{name:$('vName').value,
 category:$('vCat').value,city:$('vCity').value,delivery_phone:$('vPhone').value,delivery_enabled:true});
 toast(d.note);renderPanel();}catch(e){toast(e.message);}};
window.addDish=async vid=>{const name=prompt('Dish name');if(!name)return;
 const price=Number(prompt('Price PKR'));try{await post(`/api/manager/vendors/${vid}/menu`,{name,price_pkr:price});
 toast('Dish added');}catch(e){toast(e.message);}};
window.paySub=async vid=>{try{const plans=await api('/api/plans');
 const plan=prompt('Plan: '+plans.plans.map(p=>p.name+' PKR '+p.price_pkr+'/'+p.days+'d').join(', '),'Basic');
 if(!plan)return;const ref=prompt('Payment reference (JazzCash/Easypaisa/Bank transaction id)');
 if(!ref)return;const d=await post('/api/manager/payments',{vendor_id:vid,plan,method:'Manual Reference',reference_text:ref});
 toast(d.note);}catch(e){toast(e.message);}};
$('searchBtn').onclick=()=>loadVendors().catch(e=>toast(e.message));
$('cSend').onclick=async()=>{try{const d=await post('/api/contact',{name:$('cName').value,email:$('cEmail').value,message:$('cMsg').value});toast(d.note);}catch(e){toast(e.message);}};
$('nSend').onclick=async()=>{try{const d=await post('/api/newsletter',{email:$('nEmail').value});toast(d.note);}catch(e){toast(e.message);}};
(async()=>{try{await loadCats();}catch(e){toast(e.message);}
 try{await loadVendors();}catch(e){$('vendors').innerHTML='<div class="card">'+esc(e.message)+'</div>';}
 try{await loadMe();}catch(e){toast(e.message);}})();
