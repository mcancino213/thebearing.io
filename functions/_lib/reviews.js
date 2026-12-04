// Verified guest reviews (v81v).
// A review can only be written through a one-time link emailed to a guest after a confirmed
// stay on The Bearing, so every review shown is from a real booking. Reviews are stored in KV
// under reviews:<slug> and shown on the property page separately from Google / Tripadvisor.
//
//   cron (hourly)        → runReviewRequests(): emails guests ~1 day after departure
//   GET  /api/review?t=  → what the review page needs (property + first name)
//   POST /api/review     → submit {t, rating, title, text, name}
//   GET  /api/reviews?slug= → published reviews for a property
//
// Safety: only bookings that are confirmed, not cancelled, whose departure was 1–30 days ago
// are emailed (so old / test bookings are never mailed), and each booking is emailed once.

const DAY = 86400000;

function json(obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
function clean(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max); }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function monthYear(iso) {
  const d = new Date(String(iso || '').slice(0, 10) + 'T12:00:00Z');
  if (isNaN(d)) return '';
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export async function handleReviews(request, env, url) {
  const path = url.pathname;
  if (path !== '/api/review' && path !== '/api/reviews') return null;
  if (!env.DOSSIERS) return json({ error: 'unavailable' }, 503);

  if (path === '/api/reviews' && request.method === 'GET') {
    const slug = clean(url.searchParams.get('slug'), 80);
    if (!slug) return json({ error: 'slug required' }, 400);
    let list = [];
    try { list = JSON.parse((await env.DOSSIERS.get('reviews:' + slug)) || '[]'); } catch (e) { list = []; }
    list = list.filter(function (r) { return !r.hidden; });
    const count = list.length;
    const avg = count ? Math.round(list.reduce(function (a, r) { return a + r.rating; }, 0) / count * 10) / 10 : 0;
    return json({ count: count, avg: avg, reviews: list.slice(-50).reverse().map(function (r) { return { rating: r.rating, title: r.title, text: r.text, name: r.name, stay: r.stay, at: r.at }; }) });
  }

  if (path === '/api/review' && request.method === 'GET') {
    const t = clean(url.searchParams.get('t'), 80);
    const rec = t ? await env.DOSSIERS.get('reviewtoken:' + t, 'json') : null;
    if (!rec) return json({ error: 'This review link is not valid or has already been used.' }, 404);
    return json({ property: rec.property, slug: rec.slug, firstname: rec.firstname || '', stay: monthYear(rec.departure) });
  }

  if (path === '/api/review' && request.method === 'POST') {
    let b; try { b = await request.json(); } catch (e) { return json({ error: 'invalid JSON' }, 400); }
    const t = clean(b.t, 80);
    const rec = t ? await env.DOSSIERS.get('reviewtoken:' + t, 'json') : null;
    if (!rec) return json({ error: 'This review link is not valid or has already been used.' }, 404);
    const rating = Math.round(Number(b.rating));
    const text = clean(b.text, 2000);
    if (!(rating >= 1 && rating <= 5)) return json({ error: 'Please choose a rating from 1 to 5.' }, 400);
    if (text.length < 20) return json({ error: 'Please write at least a couple of sentences.' }, 400);
    const name = clean(b.name, 60) || (rec.firstname || 'Guest');
    const item = {
      id: 'rv_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      rating: rating, title: clean(b.title, 100), text: text, name: name,
      stay: monthYear(rec.departure), at: new Date().toISOString(), ref: rec.ref
    };
    const key = 'reviews:' + rec.slug;
    let list = []; try { list = JSON.parse((await env.DOSSIERS.get(key)) || '[]'); } catch (e) { list = []; }
    list.push(item);
    await env.DOSSIERS.put(key, JSON.stringify(list));
    await env.DOSSIERS.delete('reviewtoken:' + t); // one review per stay
    return json({ ok: true, property: rec.property, slug: rec.slug });
  }
  return json({ error: 'method not allowed' }, 405);
}

// Called from the hourly cron. deps.send = sendBrandedEmail from envoy.js.
export async function runReviewRequests(env, deps) {
  if (!env.RESEND_API_KEY || !env.DOSSIERS) return { sent: 0 };
  const idx = JSON.parse((await env.DOSSIERS.get('__bookings_index')) || '[]');
  const now = Date.now();
  let sent = 0;
  // newest bookings are appended last; only look at the most recent 300
  const refs = idx.slice(-300);
  for (let i = 0; i < refs.length; i++) {
    const raw = await env.DOSSIERS.get('booking:' + refs[i]);
    if (!raw) continue;
    let bk; try { bk = JSON.parse(raw); } catch (e) { continue; }
    if (bk.reviewRequestedAt || bk.status !== 'confirmed' || !bk.email || !bk.departure || !(bk.slug || bk.propertySlug)) continue;
    const dep = new Date(String(bk.departure).slice(0, 10) + 'T12:00:00Z').getTime();
    if (isNaN(dep)) continue;
    const ago = now - dep;
    if (ago < DAY || ago > 30 * DAY) continue;
    const slug = bk.slug || bk.propertySlug;
    bk.reviewRequestedAt = new Date().toISOString(); // stamp first so a retry never double-sends
    await env.DOSSIERS.put('booking:' + bk.ref, JSON.stringify(bk));
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
    await env.DOSSIERS.put('reviewtoken:' + token, JSON.stringify({ ref: bk.ref, slug: slug, property: bk.property || slug, firstname: bk.firstname || '', departure: bk.departure }), { expirationTtl: 60 * 86400 });
    const link = 'https://thebearing.io/review?t=' + token;
    const prop = bk.property || 'your stay';
    const first = bk.firstname || 'there';
    await deps.send({
      env: env, to: bk.email, logTag: 'ReviewRequest',
      subject: 'How was ' + prop + '?',
      text: 'Hi ' + first + ',\n\nThank you for staying at ' + prop + '. If you have a few minutes, we would love to hear how it went. Your review will appear on the property page as a verified stay.\n\n' + link + '\n\nThe Bearing\nhttps://thebearing.io',
      shell: {
        preheader: 'Tell future guests how ' + prop + ' was.',
        kicker: 'The Bearing · Your stay',
        heading: 'How was ' + prop + '?',
        intro: 'Hi ' + esc(first) + ', thank you for staying with us. A few honest words from you help the next traveller choose well. Your review is shown as a verified stay.',
        ctaUrl: link, ctaLabel: 'Write your review',
        footerNote: 'This link is just for you and works once.'
      }
    });
    sent++;
    if (sent >= 20) break;
  }
  return { sent: sent };
}

// Admin: list every review (including hidden) and hide / show / delete one. Caller has already
// checked admin. Hidden reviews stay in KV but are not shown publicly.
export async function adminReviews(request, env) {
  if (request.method === 'GET') {
    const idx = JSON.parse((await env.DOSSIERS.get('__property_index')) || '[]');
    const out = [];
    for (let i = 0; i < idx.length; i++) {
      const list = JSON.parse((await env.DOSSIERS.get('reviews:' + idx[i])) || '[]');
      list.forEach(function (r) { out.push(Object.assign({ slug: idx[i] }, r)); });
    }
    out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return json({ reviews: out });
  }
  if (request.method === 'POST') {
    let b; try { b = await request.json(); } catch (e) { return json({ error: 'invalid JSON' }, 400); }
    const slug = clean(b.slug, 80), id = clean(b.id, 40), action = clean(b.action, 10);
    const key = 'reviews:' + slug;
    let list = []; try { list = JSON.parse((await env.DOSSIERS.get(key)) || '[]'); } catch (e) { list = []; }
    const i = list.findIndex(function (r) { return r.id === id; });
    if (i < 0) return json({ error: 'review not found' }, 404);
    if (action === 'delete') list.splice(i, 1);
    else if (action === 'hide') list[i].hidden = true;
    else if (action === 'show') delete list[i].hidden;
    else return json({ error: 'action must be hide, show or delete' }, 400);
    await env.DOSSIERS.put(key, JSON.stringify(list));
    return json({ ok: true });
  }
  return json({ error: 'method not allowed' }, 405);
}
