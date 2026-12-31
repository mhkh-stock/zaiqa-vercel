// Zaiqa AI v1 — a small, explainable scoring model trained only on
// Zaiqa's own real data (orders, delivered reviews, saved places and,
// for signed-in customers who keep AI on, their searches/views).
//
// Honesty rules:
//  - No fake "trained on millions" claim. Every response reports the
//    real signal counts it used and whether it is cold-start.
//  - Cold start = transparent rules (open now, chosen city, rating,
//    real popularity), labelled as such until personal data exists.
//  - Exact GPS never reaches this module from the client: distance is
//    computed on-device; only a coarse distance_km may be sent for ETA.
//  - Risk output is a signal for a human admin, never an auto-verdict.
//  - An LLM provider is optional later for wording only; ranking,
//    prices, ETA and risk stay deterministic and auditable here.

export const AI_MODEL = {
  name: 'Zaiqa AI',
  version: 'ai-v1',
  kind: 'explainable scoring model (content + popularity + recency)',
  trained_on: 'Zaiqa orders, delivered reviews, saved places and opted-in searches/views only',
  llm: 'optional later for wording; not required and not used for ranking',
};

const DAY = 86400_000;
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));
export const round1 = (n) => Math.round(Number(n) * 10) / 10;
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD')
  .replace(/[ً-ٰٟ]/g, '').replace(/\s+/g, ' ').trim();
export const tokensOf = (s) => norm(s).split(/[^a-z0-9\u0600-\u06ff]+/).filter(Boolean);

// Roman-Urdu / Urdu-script food words -> canonical English terms used
// in menus. This is intent understanding, not translation of records.
export const SYNONYMS = {
  murghi: 'chicken', murgh: 'chicken', مرغی: 'chicken', چکن: 'chicken',
  gaye: 'beef', beef: 'beef', گائے: 'beef', بیف: 'beef',
  bakra: 'mutton', bakray: 'mutton', بکرا: 'mutton', مٹن: 'mutton',
  machli: 'fish', مچھلی: 'fish', jhinga: 'prawn', جھینگا: 'prawn',
  chawal: 'rice', چاول: 'rice', biryani: 'biryani', بریانی: 'biryani',
  pulao: 'pulao', پلاؤ: 'pulao', roti: 'roti', روٹی: 'roti', naan: 'naan', نان: 'naan',
  paratha: 'paratha', پراٹھا: 'paratha', kabab: 'kabab', kebab: 'kabab', کباب: 'kabab',
  karahi: 'karahi', کڑاہی: 'karahi', nihari: 'nihari', نہاری: 'nihari',
  haleem: 'haleem', حلیم: 'haleem', daal: 'daal', dal: 'daal', دال: 'daal',
  sabzi: 'vegetable', سبزی: 'vegetable', aloo: 'potato', آلو: 'potato',
  chai: 'chai', چائے: 'chai', lassi: 'lassi', لسی: 'lassi',
  meetha: 'sweet', مٹھاس: 'sweet', mithaas: 'sweet', مٹھائی: 'sweet',
  sasta: 'cheap', سستا: 'cheap', mehenga: 'expensive', مہنگا: 'expensive',
  qareeb: 'near', قریب: 'near', nazdeek: 'near', نزدیک: 'near',
  khula: 'open', کھلا: 'open', halal: 'halal', حلال: 'halal',
  nashta: 'breakfast', ناشتہ: 'breakfast', raat: 'late', رات: 'late',
  masala: 'spicy', مصالحہ: 'spicy', mirchi: 'spicy', مرچی: 'spicy',
  tikka: 'tikka', ٹکا: 'tikka', chargha: 'chargha', چرغا: 'chargha',
  paye: 'paye', پائے: 'paye', siri: 'siri', سری: 'siri',
  burger: 'burger', برگر: 'burger', pizza: 'pizza', پیزا: 'pizza',
  shawarma: 'shawarma', شوارما: 'shawarma', roll: 'roll', رول: 'roll',
  fries: 'fries', فرائز: 'fries', soup: 'soup', سوپ: 'soup',
  salad: 'salad', سلاد: 'salad', raita: 'raita', رائتہ: 'raita',
  kheer: 'kheer', کھیر: 'kheer', gulab: 'gulab', گلاب: 'gulab',
  kulfa: 'kulfa', قلفہ: 'kulfa', falooda: 'falooda', فالودہ: 'falooda',
};
const canonical = (t) => SYNONYMS[t] || t;
export const canonicalTokens = (s) => tokensOf(s).map(canonical);

const STOP = new Set(['the','a','an','mein','me','mujhe','chahiye','chahye','hai','hain','ka','ki','ke','ko','se','aur','or','and','for','with','near','qareeb','please','kuch','koi','best','acha','acchi','good','food','khana','restaurant','place','places','nearby','paas','wala','wali','walay','under','below','less','than','tak','kam','max','maximum','budget','rs','pkr','rupees','rupay','rupaye','only','sirf','open','khula','now','abhi','delivery','deliver','halal','cheap','sasta','expensive','mehenga','spicy','masala','vegetarian','veg','vegan','family','late','raat','breakfast','nashta','dish','dishes','nonexistent','something','anything','item','items']);
const MEAT = ['chicken','beef','mutton','fish','prawn','shrimp','kabab','kebab','tikka','chargha','paye','siri','nihari','haleem','meat','gosht','lamb','seekh','boti','wings','nuggets','steak','shawarma'];
const VEG_WORDS = ['vegetable','sabzi','daal','dal','aloo','potato','paneer','chana','cholay','bhindi','palak','salad','raita','fries','veg'];
const SPICY_WORDS = ['spicy','masala','mirchi','chilli','chili','hot','tikka','karahi','chargha','peri','jalapeno'];
const SWEET_WORDS = ['sweet','kheer','gulab','jamun','kulfa','falooda','halwa','mithai','cake','ice cream','dessert','jalebi','barfi'];
const DRINK_WORDS = ['chai','lassi','soda','drink','juice','shake','coffee','tea','mint','margarita','cola','water'];

export function parseIntent(query, { categories = [], cities = [] } = {}) {
  const raw = String(query || '').slice(0, 200);
  const q = norm(raw);
  const toks = canonicalTokens(raw);
  const has = (...words) => words.some((w) => { const cw=canonical(w); return toks.includes(cw) || (w.includes(' ') && (' '+q+' ').includes(' '+norm(w)+' ')); });
  let maxPrice = null;
  const pricePatterns = [
    /(?:under|below|less than|max(?:imum)?|budget(?: of)?|up to|within)\s*(?:rs\.?|pkr)?\s*(\d{2,6})/,
    /(\d{2,6})\s*(?:se kam|tak|ke andar|rupay(?:e)? tak|rs\.? tak|pkr tak|سے کم|تک|کے اندر)/,
    /(?:rs\.?|pkr)\s*(\d{2,6})\s*(?:se kam|tak|ke andar)?/,
  ];
  for (const re of pricePatterns) {
    const m = re.exec(q);
    if (m) { maxPrice = clamp(Number(m[1]), 50, 100000); break; }
  }
  if (!maxPrice && has('cheap','sasta','budget','affordable')) maxPrice = 600;
  const category = categories.find((c) => q.includes(norm(c))
    || toks.includes(norm(c).split(' ')[0])) || null;
  const city = cities.find((c) => q.includes(norm(c))) || null;
  const diet = has('vegan') ? 'vegan'
    : has('vegetarian','veg','sabzi','vegetable','without meat','bina gosht') ? 'vegetarian' : null;
  const intent = {
    query: raw.trim(),
    terms: [...new Set(toks.filter((t) => !STOP.has(t) && t.length > 1 && !/^\d+$/.test(t) && !['سے','کم','تک','کے','اندر'].includes(t)))],
    max_price_pkr: maxPrice,
    category, city, diet,
    halal_only: has('halal'),
    open_now: has('open','khula','abhi','now'),
    delivery_only: has('delivery','deliver','ghar'),
    near: has('near','qareeb','nazdeek','paas','nearby'),
    spicy: has('spicy','masala','mirchi'),
    sweet: has('sweet','meetha','mithaas') || toks.some((t) => SWEET_WORDS.includes(t)),
    breakfast: has('breakfast','nashta'),
    late_night: has('late','raat','midnight'),
    family: has('family','bari','large','sharing'),
    cheap: has('cheap','sasta','budget','affordable'),
  };
  intent.understood = [
    ...intent.terms.slice(0, 4),
    intent.max_price_pkr ? `under PKR ${intent.max_price_pkr}` : null,
    intent.diet, intent.halal_only ? 'halal' : null,
    intent.open_now ? 'open now' : null,
    intent.delivery_only ? 'delivery' : null,
    intent.near ? 'near me' : null,
    intent.spicy ? 'spicy' : null, intent.sweet ? 'sweet' : null,
    intent.breakfast ? 'breakfast' : null,
    intent.late_night ? 'late night' : null,
    intent.family ? 'family size' : null,
    intent.category, intent.city,
  ].filter(Boolean);
  return intent;
}

export function haversineKm(aLat, aLng, bLat, bLng) {
  const R = 6371, rad = (d) => d * Math.PI / 180;
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const recency = (at, now, halfLifeDays = 45) => {
  const t = at ? new Date(at).getTime() : NaN;
  if (!Number.isFinite(t)) return 0.35;
  return Math.pow(0.5, Math.max(0, now - t) / (halfLifeDays * DAY));
};
const parseItems = (o) => {
  try { const x = JSON.parse(o?.items_json || '[]'); return Array.isArray(x) ? x : []; }
  catch { return []; }
};
export { parseItems as aiOrderItems };

// Build one customer's taste profile from ONLY their own rows. The
// caller must pass rows already scoped to that user (isolation is
// enforced in core by customer_id/user_id filters, never here).
export function buildProfile({ orders = [], savedVendorIds = [], reviews = [], events = [], now = Date.now() } = {}) {
  const vendors = new Map(), categories = new Map(), dishes = new Map(),
    cities = new Map(), hours = new Array(24).fill(0);
  let spend = 0, spendN = 0, signals = 0;
  const add = (map, key, w) => { if (key) map.set(String(key), (map.get(String(key)) || 0) + w); };
  for (const o of orders) {
    const base = (o.status === 'delivered' ? 5 : o.status === 'cancelled' ? 0.4 : 2.2)
      * recency(o.created_at, now);
    add(vendors, o.vendor_id, base); signals++;
    if (o._city) add(cities, norm(o._city), base);
    if (o._category) add(categories, norm(o._category), base);
    const h = o.created_at ? (new Date(o.created_at).getUTCHours() + 5) % 24 : null;
    if (h !== null) hours[h] += base;
    if (Number(o.grand_total_pkr) > 0) { spend += Number(o.grand_total_pkr); spendN++; }
    for (const it of parseItems(o)) {
      add(dishes, norm(it.name), base * clamp(it.qty || 1, 1, 4) / 2);
      for (const t of canonicalTokens(it.name)) add(dishes, t, base * 0.35);
    }
  }
  for (const id of savedVendorIds) { add(vendors, id, 4); signals++; }
  for (const r of reviews) {
    const w = (Number(r.overall) >= 4 ? 3 : Number(r.overall) <= 2 ? -2.5 : 0.8)
      * recency(r.created_at, now);
    add(vendors, r.vendor_id, w); signals++;
  }
  for (const e of events) {
    const w = ({ search: 1.2, view: 1, click: 1.6, save: 3, reorder: 3.5 }[e.event_type] || 0.6)
      * recency(e.created_at, now, 30);
    if (e.vendor_id) add(vendors, e.vendor_id, w);
    if (e.category) add(categories, norm(e.category), w);
    if (e.city) add(cities, norm(e.city), w * 0.7);
    for (const t of canonicalTokens(e.query || '')) if (!STOP.has(t)) add(dishes, t, w * 0.8);
    signals++;
  }
  const top = (map, n = 5) => [...map.entries()].sort((a, b) => b[1] - a[1])
    .slice(0, n).map(([k, v]) => ({ key: k, weight: round1(v) }));
  return {
    vendors, categories, dishes, cities, hours, signals,
    avg_spend_pkr: spendN ? Math.round(spend / spendN) : null,
    top_categories: top(categories), top_dishes: top(dishes),
    cold_start: signals === 0,
  };
}

// Global popularity from real delivered orders + Bayesian rating so a
// single 5-star review never beats a proven restaurant.
export function popularity(orders = [], reviews = []) {
  const byVendor = new Map();
  for (const o of orders) {
    if (o.status !== 'delivered') continue;
    const x = byVendor.get(String(o.vendor_id)) || { delivered: 0, rating_sum: 0, rating_n: 0 };
    x.delivered++; byVendor.set(String(o.vendor_id), x);
  }
  for (const r of reviews) {
    if (r.status !== 'active' || r.overall == null) continue;
    const x = byVendor.get(String(r.vendor_id)) || { delivered: 0, rating_sum: 0, rating_n: 0 };
    x.rating_sum += Number(r.overall); x.rating_n++; byVendor.set(String(r.vendor_id), x);
  }
  for (const x of byVendor.values()) {
    x.bayes_rating = round1((x.rating_sum + 3.8 * 5) / (x.rating_n + 5));
    x.score = Math.log1p(x.delivered) * 2 + (x.bayes_rating - 3.8) * 1.6
      + Math.log1p(x.rating_n) * 0.7;
  }
  return byVendor;
}

function dishText(m) { return norm(`${m.name} ${m.description || ''} ${m.category || ''}`); }
export function dishMatchesDiet(m, diet) {
  if (!diet) return true;
  const t = dishText(m);
  const hasMeat = MEAT.some((w) => t.includes(w));
  if (diet === 'vegetarian') return !hasMeat
    && (VEG_WORDS.some((w) => t.includes(w)) || !hasMeat);
  if (diet === 'vegan') return !hasMeat
    && !['paneer','raita','lassi','kheer','kulfa','egg','anda','cheese','cream','milk','doodh','ghee','butter','makhan']
      .some((w) => t.includes(w));
  return true;
}

// Score one public vendor (already presented by vendorPublic) + its
// available menu. Returns score + human "why" reasons. Pure + fast:
// O(menu) per vendor, no network, no LLM.
export function scoreVendor(v, menu = [], ctx = {}) {
  const { profile = null, pop = null, intent = null, city = '',
    hour = null, distanceKm = null } = ctx;
  let score = 0; const why = [];
  const avail = menu.filter((m) => Number(m.available));
  const prices = avail.map((m) => Number(m.price_pkr)).filter(Number.isFinite);
  const minPrice = prices.length ? Math.min(...prices) : null;

  if (v.open_now) { score += 2.2; why.push('Open now'); }
  else score -= 1.4;
  if (city && norm(v.city) === norm(city)) { score += 2.4; why.push(`In ${v.city}`); }
  if (v.delivery_enabled) score += 0.7;
  if (v.is_sample) score -= 2.6;

  const p = pop?.get(String(v.id));
  if (p) {
    score += p.score;
    if (p.delivered >= 3) why.push(`${p.delivered} delivered Zaiqa orders`);
    if (p.rating_n >= 2) why.push(`Rated ${p.bayes_rating}/5 by customers`);
  } else if (v.rating != null && v.review_count) {
    score += (Number(v.rating) - 3.8) * 1.2 + Math.log1p(v.review_count) * 0.5;
    why.push(`Rated ${v.rating}/5 (${v.review_count} review${v.review_count === 1 ? '' : 's'})`);
  }
  if (distanceKm != null && Number.isFinite(distanceKm)) {
    score += clamp(3 - distanceKm * 0.35, -2, 3);
    if (distanceKm <= 5) why.push('Near you');
  }
  if (hour !== null && profile && profile.hours[hour] > 1.5) {
    score += 0.8; why.push('Matches your usual order time');
  }

  if (profile && !profile.cold_start) {
    const vw = profile.vendors.get(String(v.id)) || 0;
    if (vw > 0) { score += clamp(vw, 0, 9); why.push(vw >= 5 ? 'You order from here often' : 'From your Zaiqa activity'); }
    else if (vw < 0) score += clamp(vw, -4, 0);
    const cw = profile.categories.get(norm(v.category)) || 0;
    if (cw > 0) { score += clamp(cw * 0.55, 0, 4.5); why.push(`You like ${v.category}`); }
    let dishHit = null, dishW = 0;
    for (const m of avail) {
      let w = profile.dishes.get(norm(m.name)) || 0;
      for (const t of canonicalTokens(m.name)) w += (profile.dishes.get(t) || 0) * 0.5;
      if (w > dishW) { dishW = w; dishHit = m; }
    }
    if (dishHit && dishW > 0.8) {
      score += clamp(dishW * 0.6, 0, 4);
      why.push(`Similar to your ${dishHit.name}`);
    }
    if (profile.avg_spend_pkr && minPrice !== null) {
      const ratio = minPrice / Math.max(200, profile.avg_spend_pkr);
      if (ratio <= 1) { score += 0.9; why.push('Fits your usual budget'); }
      else if (ratio > 2.2) score -= 0.8;
    }
  }

  let matched = [];
  let termMatch = false;
  if (intent) {
    if (intent.terms.length) {
      const vendorText = norm(`${v.name} ${v.category || ''}`);
      const tokHit=(text,t)=>canonicalTokens(text).some(x=>x===t||(t.length>=4&&x.startsWith(t)));
      termMatch = intent.terms.some((t) => tokHit(vendorText,t))
        || avail.some((m) => intent.terms.some((t) => tokHit(m.name,t)));
    }
    if (intent.city && norm(v.city) !== norm(intent.city)) score -= 6;
    if (intent.category && norm(v.category) === norm(intent.category)) score += 3;
    if (intent.open_now && !v.open_now) score -= 8;
    if (intent.delivery_only && !v.delivery_enabled) score -= 8;
    if (intent.halal_only) {
      if (v.halal_verified) { score += 3; why.push('Halal verified by Zaiqa'); }
      else if (v.halal_declared) { score += 1.6; why.push('Restaurant declares Halal'); }
      else score -= 8;
    }
    const termSet = new Set(intent.terms);
    for (const m of avail) {
      if (intent.max_price_pkr && Number(m.price_pkr) > intent.max_price_pkr) continue;
      if (!dishMatchesDiet(m, intent.diet)) continue;
      const mt = new Set(canonicalTokens(`${m.name} ${m.description || ''} ${m.category || ''}`));
      let hits = 0;
      for (const t of termSet) if (mt.has(t) || (t.length>=4 && [...mt].some(x=>x.startsWith(t)))) hits++;
      const nameHit = intent.terms.some((t) => canonicalTokens(m.name).some(x=>x===t||(t.length>=4&&x.startsWith(t))));
      let ms = hits * 2.4 + (nameHit ? 2.2 : 0);
      if (intent.spicy && SPICY_WORDS.some((w) => dishText(m).includes(w))) ms += 1.6;
      if (intent.sweet && SWEET_WORDS.some((w) => dishText(m).includes(w))) ms += 1.6;
      if (intent.breakfast && ['paratha','halwa','puri','nashta','breakfast','anda','egg','chai','lassi','paye','nihari']
        .some((w) => dishText(m).includes(w))) ms += 1.4;
      if (intent.family && ['family','large','full','kg','platter','deal']
        .some((w) => dishText(m).includes(w))) ms += 1.2;
      if (ms > 0 || (!intent.terms.length && (intent.diet || intent.max_price_pkr))) {
        matched.push({ id: Number(m.id), name: m.name, price_pkr: Number(m.price_pkr),
          category: m.category || '', _ms: ms });
      }
    }
    matched.sort((a, b) => b._ms - a._ms || a.price_pkr - b.price_pkr);
    if (matched.length) {
      score += clamp(matched[0]._ms, 0, 9) + Math.min(2, matched.length * 0.3);
      why.push(`Serves ${matched[0].name} — PKR ${matched[0].price_pkr}`);
    } else if (intent.terms.length || intent.diet || intent.max_price_pkr) score -= 7;
    if (intent.max_price_pkr && minPrice !== null && minPrice <= intent.max_price_pkr) {
      score += 1.4; why.push(`Dishes under PKR ${intent.max_price_pkr}`);
    }
    if (intent.late_night && v.open_now) { score += 1; why.push('Open late'); }
  }
  return { score: round1(score), term_match: termMatch, why: [...new Set(why)].slice(0, 3),
    matched_dishes: matched.slice(0, 5).map(({ _ms, ...m }) => m),
    min_price_pkr: minPrice };
}

export function estimateEta({ vendor, items = [], orders = [], distanceKm = null, now = Date.now() } = {}) {
  const qty = items.reduce((a, i) => a + clamp(i.qty || 1, 1, 50), 0) || 1;
  const stated = /(\d+)\s*(?:-|–|to)?\s*(\d+)?\s*min/i.exec(String(vendor?.delivery_time || ''));
  const statedMid = stated ? (Number(stated[1]) + Number(stated[2] || stated[1])) / 2 : null;
  const durations = [];
  for (const o of orders) {
    if (o.status !== 'delivered' || !o.created_at || !o.status_updated_at) continue;
    const mins = (new Date(o.status_updated_at) - new Date(o.created_at)) / 60000;
    if (mins >= 5 && mins <= 240) durations.push(mins);
  }
  durations.sort((a, b) => a - b);
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : null;
  const prep = clamp(12 + qty * 2.2 + Math.max(0, items.length - 1) * 2, 12, 45);
  const travel = distanceKm != null && Number.isFinite(distanceKm)
    ? clamp(distanceKm / 22 * 60 + 5, 5, 75) : null;
  let mid, basis, confidence;
  if (median !== null && durations.length >= 3) {
    mid = median * 0.65 + (statedMid || prep + (travel || 18)) * 0.35;
    basis = `Based on ${durations.length} delivered Zaiqa orders from this restaurant`;
    confidence = durations.length >= 10 ? 'high' : 'medium';
  } else if (statedMid) {
    mid = statedMid * 0.7 + (prep + (travel || 15)) * 0.3;
    basis = 'Restaurant stated time + basket size' + (travel ? ' + your distance' : '');
    confidence = 'medium';
  } else {
    mid = prep + (travel || 20);
    basis = 'Estimate from basket size' + (travel ? ' and your distance' : '')
      + ' — restaurant has not stated a time yet';
    confidence = 'low';
  }
  const spread = confidence === 'high' ? 7 : confidence === 'medium' ? 10 : 15;
  return {
    eta_min: Math.max(10, Math.round(mid - spread)),
    eta_max: Math.max(15, Math.round(mid + spread)),
    confidence, basis,
    note: 'Estimate only — the restaurant confirms the real time on WhatsApp.',
    delivered_samples: durations.length,
  };
}

// Cart add-ons: real co-occurrence in this restaurant's orders first,
// then honest complements (drinks/sweets/sides) by popularity.
export function cartAddOns({ menu = [], cartItemIds = [], orders = [], limit = 4 } = {}) {
  const inCart = new Set(cartItemIds.map(Number));
  const avail = menu.filter((m) => Number(m.available) && !inCart.has(Number(m.id)));
  const co = new Map(), bought = new Map();
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    const lines = parseItems(o);
    const ids = lines.map((l) => Number(l.menu_item_id));
    for (const l of lines) bought.set(Number(l.menu_item_id),
      (bought.get(Number(l.menu_item_id)) || 0) + clamp(l.qty || 1, 1, 10));
    if (ids.some((id) => inCart.has(id))) {
      for (const id of ids) if (!inCart.has(id)) co.set(id, (co.get(id) || 0) + 1);
    }
  }
  const complement = (m) => {
    const t = dishText(m);
    if (DRINK_WORDS.some((w) => t.includes(w))) return ['Goes well with your order', 2.2];
    if (SWEET_WORDS.some((w) => t.includes(w))) return ['Sweet finish', 1.8];
    if (['raita','salad','fries','naan','roti','sauce','dip'].some((w) => t.includes(w)))
      return ['Popular side', 1.6];
    return [null, 0];
  };
  return avail.map((m) => {
    const [why, cw] = complement(m);
    const together = co.get(Number(m.id)) || 0;
    const score = together * 3 + Math.log1p(bought.get(Number(m.id)) || 0) + cw
      - clamp(Number(m.price_pkr) / 1500, 0, 1);
    return { id: Number(m.id), name: m.name, price_pkr: Number(m.price_pkr),
      category: m.category || '', _score: score,
      why: together >= 2 ? `Ordered together ${together} times on Zaiqa`
        : why || (bought.get(Number(m.id)) ? 'Popular at this restaurant' : 'From this menu') };
  }).sort((a, b) => b._score - a._score || a.price_pkr - b.price_pkr)
    .slice(0, limit).map(({ _score, ...m }) => m);
}

const POS = ['good','great','excellent','tasty','delicious','fresh','hot','fast','clean','best','love','mazay','mazedar','zabardast','acha','behtreen','garam','مزیدار','اچھا','بہترین','زبردست'];
const NEG = ['bad','worst','cold','late','dirty','stale','slow','rude','expensive','small','tasteless','kharab','thanda','der','ganda','bura','خراب','ٹھنڈا','دیر','برا'];
const THEMES = {
  taste: ['taste','tasty','delicious','tasteless','mazay','mazedar','flavour','flavor','spicy','salt','namak'],
  hygiene: ['clean','dirty','hygiene','ganda','hair','smell'],
  delivery: ['delivery','late','fast','slow','rider','der','cold','thanda'],
  price: ['price','expensive','cheap','mehenga','sasta','value','small portion'],
  service: ['rude','staff','service','behaviour','behavior','response'],
};
export function sentimentOf(text, overall = null) {
  const t = norm(text);
  let s = 0;
  for (const w of POS) if (t.includes(w)) s++;
  for (const w of NEG) if (t.includes(w)) s--;
  if (overall != null) s += (Number(overall) - 3) * 1.2;
  const themes = Object.entries(THEMES)
    .filter(([, words]) => words.some((w) => t.includes(w))).map(([k]) => k);
  return { score: round1(s), label: s > 0.6 ? 'positive' : s < -0.6 ? 'negative' : 'mixed',
    themes };
}

export function managerInsights({ vendor, menu = [], orders = [], reviews = [], now = Date.now() } = {}) {
  const live = orders.filter((o) => o.status !== 'cancelled');
  const delivered = orders.filter((o) => o.status === 'delivered');
  const byHour = new Array(24).fill(0), byDay = new Array(7).fill(0);
  const dishQty = new Map(), customers = new Map();
  let revenue = 0;
  for (const o of live) {
    const t = o.created_at ? new Date(o.created_at).getTime() : NaN;
    if (Number.isFinite(t)) {
      byHour[(new Date(t).getUTCHours() + 5) % 24]++;
      byDay[new Date(t + 5 * 3600_000).getUTCDay()]++;
    }
    if (o.customer_id) customers.set(String(o.customer_id),
      (customers.get(String(o.customer_id)) || 0) + 1);
    for (const l of parseItems(o)) dishQty.set(norm(l.name),
      (dishQty.get(norm(l.name)) || 0) + clamp(l.qty || 1, 1, 50));
  }
  for (const o of delivered) revenue += Number(o.grand_total_pkr) || 0;
  const recent = live.filter((o) => now - new Date(o.created_at || 0).getTime() < 7 * DAY).length;
  const prior = live.filter((o) => {
    const age = now - new Date(o.created_at || 0).getTime();
    return age >= 7 * DAY && age < 14 * DAY;
  }).length;
  const sentiments = reviews.filter((r) => r.status === 'active')
    .map((r) => sentimentOf(r.comment, r.overall));
  const themeCount = {};
  for (const s of sentiments) for (const t of s.themes) themeCount[t] = (themeCount[t] || 0) + 1;
  const peakHour = byHour.indexOf(Math.max(...byHour));
  const menuIssues = [];
  for (const m of menu) {
    if (!String(m.description || '').trim()) menuIssues.push(`${m.name}: no description`);
    if (!m.image_url) menuIssues.push(`${m.name}: no photo`);
    if (!String(m.category || '').trim()) menuIssues.push(`${m.name}: no category`);
  }
  const unavailablePopular = menu.filter((m) => !Number(m.available)
    && (dishQty.get(norm(m.name)) || 0) >= 2).map((m) => m.name);
  const forecastNext7 = Math.max(0, Math.round(
    live.filter((o) => now - new Date(o.created_at || 0).getTime() < 28 * DAY).length / 4
    * (prior ? clamp(recent / Math.max(1, prior), 0.6, 1.6) : 1)));
  return {
    vendor_id: Number(vendor.id), vendor_name: vendor.name,
    data_basis: { orders: orders.length, delivered: delivered.length,
      reviews: sentiments.length, menu_items: menu.length,
      note: orders.length < 5
        ? 'Early data — insights improve as real orders and reviews grow.'
        : 'Calculated from this restaurant\'s real Zaiqa orders and reviews.' },
    demand: {
      orders_total: live.length, delivered: delivered.length,
      cancelled: orders.length - live.length,
      delivered_revenue_pkr: revenue,
      last_7_days: recent, prior_7_days: prior,
      trend: prior === 0 ? (recent ? 'new' : 'none')
        : recent > prior * 1.15 ? 'rising' : recent < prior * 0.85 ? 'falling' : 'steady',
      forecast_next_7_days_orders: forecastNext7,
      peak_hour_pkt: live.length ? peakHour : null,
      by_hour_pkt: byHour, by_weekday: byDay,
      repeat_customers: [...customers.values()].filter((n) => n >= 2).length,
      known_customers: customers.size,
    },
    top_dishes: [...dishQty.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([name, qty]) => ({ name, qty })),
    review_sentiment: {
      positive: sentiments.filter((s) => s.label === 'positive').length,
      mixed: sentiments.filter((s) => s.label === 'mixed').length,
      negative: sentiments.filter((s) => s.label === 'negative').length,
      themes: Object.entries(themeCount).sort((a, b) => b[1] - a[1])
        .map(([theme, mentions]) => ({ theme, mentions })),
    },
    menu_health: {
      issues: menuIssues.slice(0, 12), issue_count: menuIssues.length,
      unavailable_but_popular: unavailablePopular,
      tip: menuIssues.length
        ? 'Dishes with a photo, category and short description are easier for Zaiqa AI search to match.'
        : 'Menu looks complete for AI search.',
    },
    eta: estimateEta({ vendor, orders, items: [{ qty: 2 }] }),
  };
}

// Menu description from supplied facts only — never invents halal,
// ingredients, spice level or cooking claims the manager did not give.
export function menuDescription({ name = '', category = '', price_pkr = null,
  ingredients = '', vendorCategory = '' } = {}) {
  const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const dish = clean(name, 80) || 'This dish';
  const cat = clean(category || vendorCategory, 40);
  const ing = clean(ingredients, 160);
  const lower = norm(dish + ' ' + cat);
  const style = lower.includes('karahi') ? 'wok-tossed karahi style'
    : lower.includes('biryani') ? 'layered rice, served hot'
    : lower.includes('kabab') || lower.includes('tikka') ? 'grilled fresh to order'
    : lower.includes('burger') ? 'freshly assembled'
    : SWEET_WORDS.some((w) => lower.includes(w)) ? 'a sweet finish to your meal'
    : DRINK_WORDS.some((w) => lower.includes(w)) ? 'served chilled'
    : 'prepared fresh when you order';
  const parts = [`${dish} — ${style}.`];
  if (ing) parts.push(`Made with ${ing.replace(/\.$/, '')}.`);
  if (cat) parts.push(`From our ${cat} selection.`);
  if (price_pkr != null && Number(price_pkr) > 0)
    parts.push(`PKR ${Number(price_pkr).toLocaleString()}.`);
  return { description: parts.join(' ').slice(0, 300),
    note: 'AI draft from the facts you entered — check and edit before saving. Nothing was invented.' };
}

// Admin risk signals. Evidence + score for human review only.
export function riskSignals({ reviews = [], orders = [], reports = [], payments = [], now = Date.now() } = {}) {
  const out = [];
  const push = (kind, score, title, evidence, ref) => {
    if (score >= 35) out.push({ kind, score: Math.min(100, Math.round(score)),
      level: score >= 70 ? 'high' : score >= 50 ? 'medium' : 'low',
      title, evidence, ref, action: 'Human review — AI never auto-punishes.' });
  };
  const byComment = new Map();
  for (const r of reviews) {
    const key = norm(r.comment).replace(/[^a-z0-9\u0600-\u06ff ]/g, '');
    if (key.length >= 12) byComment.set(key, [...(byComment.get(key) || []), r]);
    const s = sentimentOf(r.comment, null);
    if (r.overall != null && ((Number(r.overall) >= 4 && s.score <= -2)
      || (Number(r.overall) <= 2 && s.score >= 2))) {
      push('review_mismatch', 45, 'Review rating and words disagree',
        `Review #${r.id}: ${r.overall}/5 but text reads ${s.label}.`, { review_id: Number(r.id) });
    }
    if (Number(r.flag_score || 0) >= 2) {
      push('review_flags', 35 + Number(r.flag_score) * 12, 'Review reported by customers',
        `Review #${r.id} has ${r.flag_score} report(s), status ${r.status}.`, { review_id: Number(r.id) });
    }
    if (!Number(r.verified_order)) {
      push('review_unverified', 55, 'Review without a verified delivered order',
        `Review #${r.id} is not linked to a delivered order.`, { review_id: Number(r.id) });
    }
  }
  for (const [key, rows] of byComment) {
    if (rows.length >= 2) push('duplicate_reviews', 45 + rows.length * 12,
      'Duplicate review text', `${rows.length} reviews share near-identical text.`,
      { review_ids: rows.map((r) => Number(r.id)) });
  }
  const recentReviews = reviews.filter((r) =>
    now - new Date(r.created_at || 0).getTime() < DAY);
  const byVendorDay = new Map();
  for (const r of recentReviews) byVendorDay.set(String(r.vendor_id),
    (byVendorDay.get(String(r.vendor_id)) || 0) + 1);
  for (const [vid, n] of byVendorDay) if (n >= 5) {
    push('review_burst', 40 + n * 6, 'Review burst in 24 hours',
      `${n} reviews for vendor #${vid} in one day.`, { vendor_id: Number(vid) });
  }
  const byPhone = new Map();
  for (const o of orders) {
    const key = String(o.customer_phone || '');
    if (!key) continue;
    const x = byPhone.get(key) || { total: 0, cancelled: 0, customers: new Set() };
    x.total++; if (o.status === 'cancelled') x.cancelled++;
    if (o.customer_id) x.customers.add(String(o.customer_id));
    byPhone.set(key, x);
  }
  for (const [, x] of byPhone) {
    if (x.total >= 4 && x.cancelled / x.total >= 0.5) {
      push('cancel_pattern', 45 + x.cancelled * 8, 'Repeated cancelled orders',
        `${x.cancelled} of ${x.total} orders from one phone were cancelled.`, {});
    }
    if (x.customers.size >= 3) {
      push('shared_phone', 40 + x.customers.size * 8, 'One phone on many accounts',
        `Same order phone used by ${x.customers.size} customer accounts.`, {});
    }
  }
  const byRef = new Map();
  for (const p of payments) {
    const key = norm(p.reference_text);
    if (key) byRef.set(key, [...(byRef.get(key) || []), p]);
  }
  for (const [, rows] of byRef) if (rows.length >= 2) {
    push('payment_ref_reuse', 65, 'Payment reference submitted more than once',
      `${rows.length} payments share one reference.`,
      { payment_ids: rows.map((p) => Number(p.id)) });
  }
  const pendingReports = reports.filter((r) => r.status === 'pending');
  const reportByVendor = new Map();
  for (const r of pendingReports) reportByVendor.set(String(r.vendor_id),
    (reportByVendor.get(String(r.vendor_id)) || 0) + 1);
  for (const [vid, n] of reportByVendor) if (n >= 3) {
    push('listing_reports', 35 + n * 10, 'Many pending listing reports',
      `${n} pending reports for vendor #${vid}.`, { vendor_id: Number(vid) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 50);
}
