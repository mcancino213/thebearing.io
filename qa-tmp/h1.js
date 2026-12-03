window.QA = (function () {
  const F = 'https://measured-joey-15.clerk.accounts.dev';
  const PROPS = JSON.parse(localStorage.getItem('tb_qa_props'));
  const cache = {};
  // page fetch is wrapped to add the admin token; use an untouched fetch so anonymous means anonymous
  const _if = document.createElement('iframe'); _if.style.display = 'none'; document.body.appendChild(_if);
  const NF = _if.contentWindow.fetch.bind(_if.contentWindow);
  const Q = { results: [], cur: null, done: false, started: null, CUST: null, calls: 0, slow: [], created: { refs: [], convs: [] } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function creds(role) { return JSON.parse(localStorage.getItem(role === 'cust' ? 'tb_qa_cust' : 'tb_qa_part')); }
  async function mint(role) {
    if (role === 'admin') return await Clerk.session.getToken({ skipCache: true });
    const c = creds(role);
    const r = await fetch(F + '/v1/client/sessions/' + c.sid + '/tokens?__clerk_db_jwt=' + c.dbj, { method: 'POST' }).then(r => r.json()).catch(() => ({}));
    return r.jwt || null;
  }
  async function tok(role) {
    if (!role) return null;
    const c = cache[role];
    if (c && Date.now() - c.t < 30000) return c.j;
    let j = null;
    for (let i = 0; i < 240; i++) {   // wait up to 20 min for a renewed session
      j = await mint(role);
      if (j) break;
      Q.paused = role + ' session expired since ' + new Date().toISOString();
      await sleep(5000);
    }
    Q.paused = null;
    if (!j) throw new Error('no token for ' + role);
    cache[role] = { j, t: Date.now() };
    return j;
  }
  async function api(role, method, path, body) {
    const h = {};
    if (body) h['Content-Type'] = 'application/json';
    const t = await tok(role);
    if (t) h['X-Clerk-Session'] = t;
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 40000);
    const t0 = Date.now();
    Q.calls++;
    try {
      const r = await NF(path, { method, headers: h, credentials: 'omit', body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      const tx = await r.text();
      let j = null; try { j = JSON.parse(tx); } catch (_) { }
      const ms = Date.now() - t0;
      if (ms > 6000) Q.slow.push([method, path.slice(0, 50), ms]);
      return { s: r.status, j: j || {}, tx: j ? null : tx.slice(0, 160), ms };
    } catch (e) { return { s: 0, j: {}, tx: String(e), ms: Date.now() - t0 }; }
    finally { clearTimeout(to); }
  }
  async function init() {
    const c = await fetch(F + '/v1/client?__clerk_db_jwt=' + creds('cust').dbj).then(r => r.json());
    const u = c.response.sessions[0].user;
    Q.CUST = { id: u.id, email: u.email_addresses[0].email_address };
    Q.PART = { id: 'user_3MvoRWMUGRewEh7tzQHgkKOLCsv' };
    return !!Q.CUST.email;
  }
  let dayCounter = 0;
  function dates(n) {
    dayCounter += 3;
    const a = new Date(Date.UTC(2027, 2, 1) + dayCounter * 86400000);
    const d = new Date(a.getTime() + (n || 5) * 86400000);
    const f = x => x.toISOString().slice(0, 10);
    return { arrival: f(a), departure: f(d), nights: n || 5 };
  }
  function prop(slug) { return PROPS.find(p => p.s === slug); }

  function S(id, name) {
    const s = { id, name, fails: [], notes: [], t0: Date.now() };
    s.ck = (cond, label, detail, sev) => { if (!cond) s.fails.push({ label, detail: detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 260), sev: sev || 'bug' }); return !!cond; };
    s.note = (x) => s.notes.push(typeof x === 'string' ? x : JSON.stringify(x).slice(0, 260));
    return s;
  }

  // ---- actions ----
  async function enquire(s, o) {
    o = o || {};
    const p = prop(o.slug || 'nour-el-nil-x');
    const d = o.dates || dates(o.nights);
    const guest = o.guest || Q.CUST;
    const enquiry = { arrival: d.arrival, departure: d.departure, guests: o.guests === undefined ? '2' : o.guests, cabin: o.cabin !== undefined ? o.cabin : (p.rooms[0] || ''), notes: '[QA-' + s.id + '] ' + (o.notes || '') };
    const text = o.msg || ('Hello, I would like to enquire about ' + p.n + ' for ' + d.arrival + ' to ' + d.departure + '. [QA-' + s.id + ']');
    const body = { action: 'create', propertySlug: p.s, propertyName: p.n, guestId: guest.id, guestEmail: guest.email, guestName: 'QA Test ' + s.id, enquiry };
    if (o.loud) body.firstMessage = text;
    const r = await api(o.as === undefined ? 'cust' : o.as, 'POST', '/api/conversation', body);
    s.ck(r.s === 200 && r.j.id, 'enquiry create returns 200 + id', { s: r.s, j: r.j, tx: r.tx });
    if (!r.j.id) throw new Error('enquiry create failed');
    s.conv = r.j.id; s.slug = p.s; s.p = p; s.d = d; s.enq = enquiry;
    s.ref = r.j.conversation && r.j.conversation.bookingRef;
    s.ck(!!s.ref, 'enquiry creates linked booking ref', r.j.conversation);
    Q.created.convs.push(s.conv); if (s.ref) Q.created.refs.push(s.ref);
    if (!o.loud) {
      for (const role of ['admin', 'partner', 'guest']) await api('admin', 'POST', '/api/notify-toggle', { id: s.conv, role, enabled: false });
      if (!o.noFirst) { const m = await api('cust', 'POST', '/api/conversation', { action: 'message', id: s.conv, role: 'guest', text, senderName: 'QA Test ' + s.id }); s.ck(m.s === 200, 'first guest message accepted', m); }
    }
    return r;
  }
  async function conv(s, role) { const r = await api(role || 'admin', 'GET', '/api/conversation?id=' + encodeURIComponent(s.conv)); return r; }
  async function booking(s, role) { const r = await api(role || 'admin', 'GET', '/api/booking?ref=' + encodeURIComponent(s.ref)); return r.j.data || null; }
  async function say(s, role, text, extra) {
    const b = Object.assign({ action: 'message', id: s.conv, role: role === 'cust' ? 'guest' : (role === 'part' ? 'partner' : 'admin'), text, senderName: role === 'cust' ? 'QA Test ' + s.id : (role === 'part' ? s.p.n : 'The Bearing') }, extra || {});
    return api(role, 'POST', '/api/conversation', b);
  }
  async function offer(s, o) {
    o = o || {};
    const b = await booking(s);
    const body = Object.assign({
      bookingId: s.ref, propertySlug: s.slug, propertyName: s.p.n,
      arrival: (b && b.arrival) || s.d.arrival, departure: (b && b.departure) || s.d.departure, nights: s.d.nights, guests: Number((b && b.guests) || 2) || 2,
      room: (b && b.room) || '', pricing_mode: 'package', total_amount: 8400,
      inclusions: ['All meals', 'Transfers'], exclusions: 'Flights', cancellation_terms: 'Non-refundable deposit', partner_notes: 'QA offer ' + s.id,
      sendImmediately: true
    }, o.body || {});
    const r = await api(o.as === undefined ? 'part' : o.as, 'POST', '/api/offer', body);
    if (r.j && r.j.offer) { s.offers = s.offers || []; s.offers.push(r.j.offer.id); s.offer = r.j.offer.id; }
    return r;
  }
  async function getOffer(id, role) { const r = await api(role || 'admin', 'GET', '/api/offer?id=' + encodeURIComponent(id)); return r; }
  async function offerAct(role, id, action, extra) { return api(role, 'PATCH', '/api/offer', Object.assign({ id, action }, extra || {})); }
  async function decline(s, id, o) { o = o || {}; return offerAct(o.as === undefined ? 'cust' : o.as, id || s.offer, 'decline', { requesterEmail: o.email || Q.CUST.email, reason: o.reason === undefined ? 'Too expensive for us' : o.reason }); }
  async function intent(s, id, o) { o = o || {}; return api(o.as === undefined ? 'cust' : o.as, 'POST', '/api/checkout/create-intent', { offerId: id || s.offer, requesterEmail: o.email || Q.CUST.email }); }
  async function cancel(s, o) { o = o || {}; return api(o.as === undefined ? 'cust' : o.as, 'PATCH', '/api/booking', { ref: s.ref, action: 'cancel-enquiry', requesterEmail: o.email || Q.CUST.email }); }
  async function simConfirm(s) { return api('admin', 'PATCH', '/api/booking', { ref: s.ref, status: 'confirmed', paymentStatus: 'deposit_paid' }); }
  function okIntent(r) { return r.s === 200 && (r.j.clientSecret || r.j.client_secret || r.j.paymentIntentClientSecret); }

  async function run(list, from) {
    Q.started = Date.now(); Q.done = false;
    await init();
    for (let i = from || 0; i < list.length; i++) {
      const [id, name, fn] = list[i];
      const s = S(id, name); Q.cur = id + ' ' + name;
      try { await fn(s); } catch (e) { s.fails.push({ label: 'scenario threw', detail: String(e && e.stack || e).slice(0, 300), sev: 'harness' }); }
      s.ms = Date.now() - s.t0;
      Q.results.push({ id: s.id, name: s.name, fails: s.fails, notes: s.notes, ms: s.ms, conv: s.conv, ref: s.ref, slug: s.slug, offers: s.offers || [] });
      try { localStorage.setItem('tb_qa_results', JSON.stringify(Q.results)); localStorage.setItem('tb_qa_created', JSON.stringify(Q.created)); } catch (_) { }
    }
    Q.done = true; Q.cur = null; Q.finished = Date.now();
  }
  return { Q, api, tok, init, dates, prop, S, enquire, conv, booking, say, offer, getOffer, offerAct, decline, intent, cancel, simConfirm, okIntent, run, sleep, PROPS };
})();
'h1 ok';
