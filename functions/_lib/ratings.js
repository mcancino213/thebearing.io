// Google Places ratings. Only the place id is stored (Google's terms allow storing
// place ids; other fields are fetched live and never cached by us).
// Secret: GOOGLE_PLACES_API_KEY (Cloudflare Worker secret). No key => {configured:false}.
// Confirmed by Miguel: listing ids / old names that name-search cannot find.
const TA_ID = { 'nour-el-nil-x': '12569103', 'family-hotel-sonnwies': '1742569', 'nihi-sumba': '486594' };
const ALIAS = { 'family-hotel-sonnwies': 'Familyhotel Sonnwies Dolomites', 'fleming-villa-goldeneye': 'GoldenEye Jamaica' };
// Villa pages that show the whole resort's rating (confirmed by Miguel).
const SCOPE = { 'fleming-villa-goldeneye': 'GoldenEye resort' };
const SEARCH = 'https://places.googleapis.com/v1/places:searchText';
const DETAIL = 'https://places.googleapis.com/v1/places/';

function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
const STOP = { the: 1, of: 1, by: 1, and: 1, hotel: 1, resort: 1, at: 1, in: 1 };
function toks(s) { return norm(s).split(' ').filter(function (w) { return w && !STOP[w]; }); }
function nameMatch(a, b) {
  const x = toks(a), y = toks(b);
  if (!x.length || !y.length) return false;
  const ys = y.join(' ');
  const hit = x.filter(function (w) { return ys.indexOf(w) >= 0; }).length;
  return hit / x.length >= 0.6;
}
async function g(url, key, mask, body) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: Object.assign({ 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask }, body ? { 'content-type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
    cf: { cacheTtl: 0, cacheEverything: false }
  });
  if (!res.ok) { let m = ''; try { const j = await res.json(); m = (j.error && (j.error.status + ': ' + j.error.message)) || ''; } catch (e) { /* ignore */ } throw new Error('google ' + res.status + ' ' + m.slice(0, 160)); }
  return res.json();
}
export function keyInfo(env) { const k = env.GOOGLE_PLACES_API_KEY; return k ? { len: String(k).length, trimmedLen: String(k).trim().replace(/^["']|["']$/g, '').length, startsAIza: /^\s*["']?AIza/.test(String(k)) } : null; }
export async function googleRating(env, slug, prop) {
  const rawKey = env.GOOGLE_PLACES_API_KEY;
  if (!rawKey) return { configured: false };
  const key = String(rawKey).trim().replace(/^["']|["']$/g, '');
  const idKey = 'rating:gid:' + slug;
  let id = await env.DOSSIERS.get(idKey);
  let matched = null;
  if (!id) {
    const name = ALIAS[slug] || (slug === 'nour-el-nil-x' ? 'Nour El Nil dahabiya' : String(prop.name || ''));
    const loc = String((prop.render && prop.render.location_line) || [prop.region, prop.country].filter(Boolean).join(', '));
    const r = await g(SEARCH, key, 'places.id,places.displayName,places.formattedAddress', { textQuery: name + ' ' + loc, maxResultCount: 3 });
    const cands = (r.places || []).map(function (p) { return { id: p.id, name: p.displayName && p.displayName.text, address: p.formattedAddress }; });
    const hit = cands.find(function (c) { return nameMatch(name, c.name); });
    if (!hit) return { configured: true, matched: false, candidates: cands.map(function (c) { return { name: c.name, address: c.address }; }) };
    id = hit.id; matched = hit;
    await env.DOSSIERS.put(idKey, id);
  }
  const d = await g(DETAIL + encodeURIComponent(id), key, 'displayName,formattedAddress,rating,userRatingCount,googleMapsUri');
  if (!d.rating || (d.userRatingCount || 0) < 10) return { configured: true, matched: true, google: null, note: 'fewer than 10 reviews' };
  if (!d.rating) return { configured: true, matched: true, google: null };
  return { configured: true, matched: true, google: { scope: SCOPE[slug] || '', rating: d.rating, count: d.userRatingCount || 0, url: d.googleMapsUri || '', name: d.displayName && d.displayName.text, address: d.formattedAddress } };
}

// ── Tripadvisor (Terra API). Only the location id is stored; rating is fetched live. ──
const TA = 'https://terra.tripadvisor.com/api/locations';
async function ta(url, key) {
  let res = await fetch(url, { headers: { 'X-API-Key': key, accept: 'application/json' }, cf: { cacheTtl: 0, cacheEverything: false } });
  if (res.status === 401 || res.status === 403) {
    res = await fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'key=' + encodeURIComponent(key), { headers: { accept: 'application/json' }, cf: { cacheTtl: 0, cacheEverything: false } });
  }
  if (res.status === 404) return null;
  if (!res.ok) { let m = ''; try { m = (await res.text()).slice(0, 160); } catch (e) { /* ignore */ } throw new Error('tripadvisor ' + res.status + ' ' + m); }
  return res.json();
}
function taName(loc) {
  loc = loc && loc.location ? loc.location : loc;
  const n = loc && loc.names;
  const first = Array.isArray(n) ? n[0] : n;
  if (!first) return '';
  if (typeof first === 'string') return first;
  return String(first.name || first.value || first.text || '');
}
function shape(o, pre, out, depth) {
  if (!o || typeof o !== 'object' || depth > 3) return out;
  Object.keys(o).forEach(function (k) {
    const v = o[k];
    out.push(pre + k + (Array.isArray(v) ? '[]' : typeof v === 'object' && v ? '{}' : ''));
    if (v && typeof v === 'object') shape(Array.isArray(v) ? v[0] : v, pre + k + '.', out, depth + 1);
  });
  return out;
}
export async function tripadvisorRating(env, slug, prop, diag) {
  const raw = env.TRIPADVISOR_API_KEY;
  if (!raw) return { configured: false };
  const key = String(raw).trim().replace(/^["']|["']$/g, '');
  const idKey = 'rating:taid:' + slug;
  let id = TA_ID[slug] || await env.DOSSIERS.get(idKey);
  if (!id) {
    const name = ALIAS[slug] || (slug === 'nour-el-nil-x' ? 'Nour El Nil' : String(prop.name || ''));
    const q = new URLSearchParams({ query: name, size: '5' });
    if (prop.country) q.set('geo_name', String(prop.country));
    let r = await ta(TA + '/search?' + q.toString(), key);
    let data = (r && r.data) || [];
    let tried = ['geo_name=' + (prop.country || '') + ' -> ' + data.length];
    if (!data.length) { q.delete('geo_name'); r = await ta(TA + '/search?' + q.toString(), key); data = (r && r.data) || []; tried.push('no geo -> ' + data.length + ' total=' + (r && r.pagination && r.pagination.total_elements)); }
    const cands = data.map(function (l) { const L = l.location || l; return { id: L.id, name: taName(L) || String(l.matched_value || '') }; });
    const hit = cands.find(function (c) { return nameMatch(name, c.name); });
    if (!hit) return { configured: true, matched: false, tried: tried, candidates: cands.map(function (c) { return c.name; }), firstShape: diag && data[0] ? shape(data[0], '', [], 0).slice(0, 40) : undefined };
    id = String(hit.id);
    await env.DOSSIERS.put(idKey, id);
  }
  const dd = await ta(TA + '/' + encodeURIComponent(id) + '?version=1', key);
  const d = dd && (dd.location || dd);
  if (!d) return { configured: true, matched: true, tripadvisor: null, note: 'not licensed or not found' };
  const ov = (d.traveler_ratings && d.traveler_ratings.overall) || {};
  const rating = Number(ov.rating != null ? ov.rating : ov.value != null ? ov.value : ov.average != null ? ov.average : ov.score);
  const count = Number(ov.review_count != null ? ov.review_count : ov.count != null ? ov.count : ov.total_count != null ? ov.total_count : ov.num_reviews);
  const out = { configured: true, matched: true, tripadvisor: null };
  if (diag) out.shape = shape(d, '', [], 0).slice(0, 80);
  if (isFinite(rating) && rating > 0 && count >= 10) {
    out.tripadvisor = { scope: SCOPE[slug] || '', rating: rating, count: count, icon: ov.icon_url || '', url: String((d.urls && d.urls.tripadvisor && d.urls.tripadvisor.main) || ('https://www.tripadvisor.com/Hotel_Review-d' + id)), name: taName(d) };
  } else if (diag) { out.note = 'rating/count not found or under 10 reviews'; }
  return out;
}
