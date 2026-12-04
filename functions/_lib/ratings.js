// Google Places ratings. Only the place id is stored (Google's terms allow storing
// place ids; other fields are fetched live and never cached by us).
// Secret: GOOGLE_PLACES_API_KEY (Cloudflare Worker secret). No key => {configured:false}.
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
    const name = prop.slug === 'nour-el-nil-x' ? 'Nour El Nil dahabiya' : String(prop.name || '');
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
  return { configured: true, matched: true, google: { rating: d.rating, count: d.userRatingCount || 0, url: d.googleMapsUri || '', name: d.displayName && d.displayName.text, address: d.formattedAddress } };
}
