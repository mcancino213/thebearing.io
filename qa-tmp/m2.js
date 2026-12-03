(function () {
  const X = window.MQA, M = X.M; M.flows = []; M.data = {};
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const J = (m, p, b) => fetch(p, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
  const R = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
  function frame() { let f = document.getElementById('mqa-frame'); if (!f) { f = document.createElement('iframe'); f.id = 'mqa-frame'; f.style.cssText = 'position:fixed;left:0;top:0;width:375px;height:812px;border:0;z-index:99999;background:#fff;'; document.body.appendChild(f); } return f; }
  function load(url, wait) { const f = frame(); return new Promise(res => { let d = false; const fin = () => { if (d) return; d = true; try { const st = f.contentDocument.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;}'; f.contentDocument.head.appendChild(st); } catch (_) { } setTimeout(() => res(f.contentWindow), wait || 3500); }; f.onload = fin; setTimeout(fin, 15000); f.src = url; }); }
  // text bleeding past the screen or cut by a clipping parent; buttons hidden under something
  X.audit2 = function (W) {
    const D = W.document, vw = W.innerWidth, out = { bleed: [], cut: [], zoomInputs: [] }; const seen = {};
    const clipAnc = e => { let p = e.parentElement; while (p && p !== D.body) { const cs = W.getComputedStyle(p); if (cs.overflowX !== 'visible') return p; p = p.parentElement; } return null; };
    for (const e of D.body.querySelectorAll('*')) {
      let has = false; for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim().length > 2) { has = true; break; }
      if (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT') { const b = e.getBoundingClientRect(); if (b.width > 0 && e.type !== 'hidden' && e.type !== 'checkbox' && e.type !== 'radio' && parseFloat(W.getComputedStyle(e).fontSize) < 16 && out.zoomInputs.length < 8) out.zoomInputs.push(X.sel(e)); }
      if (!has) continue;
      const cs = W.getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') continue;
      const rg = D.createRange(); rg.selectNodeContents(e); const b = rg.getBoundingClientRect(); if (!b.width || !b.height) continue;
      const er = e.getBoundingClientRect(); if (er.left >= vw || er.right <= 0) continue;
      const k = X.sel(e); if (seen[k]) continue;
      const ca = clipAnc(e);
      if (ca) { const cr = ca.getBoundingClientRect(); const scrollable = /(auto|scroll)/.test(W.getComputedStyle(ca).overflowX); if (!scrollable && b.right > cr.right + 3 && cs.textOverflow !== 'ellipsis' && W.getComputedStyle(ca).textOverflow !== 'ellipsis' && out.cut.length < 8) { seen[k] = 1; out.cut.push(k + ' "' + e.textContent.trim().slice(0, 28) + '" +' + Math.round(b.right - cr.right) + 'px'); } }
      else if ((b.right > vw + 3 || b.left < -3) && out.bleed.length < 8) { seen[k] = 1; out.bleed.push(k + ' "' + e.textContent.trim().slice(0, 28) + '" r=' + Math.round(b.right)); }
    }
    return out;
  };
  X.obscured = function (W, el) { if (!el) return 'missing'; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); if (!b.width) return 'not visible'; const t = W.document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return (t && (t === el || el.contains(t) || t.contains(el))) ? null : (t ? X.sel(t) : 'nothing'); };
  const inView = (r, vw, vh) => r && r.l >= -2 && r.r <= vw + 2 && r.t >= -2 && r.b <= vh + 2;

  X.setup = async function () {
    const uid = Clerk.user.id, email = 'admin@thebearing.io';
    const mk = async (slug, name, cabin, a, d) => { const r = await J('POST', '/api/conversation', { action: 'create', propertySlug: slug, propertyName: name, guestId: uid, guestEmail: email, guestName: 'QA Test Mobile', enquiry: { arrival: a, departure: d, guests: '2 adults', cabin: cabin, notes: '[QA-M] mobile sweep' } }); for (const role of ['admin', 'partner', 'guest']) await J('POST', '/api/notify-toggle', { id: r.j.id, role, enabled: false }); await J('POST', '/api/conversation', { action: 'message', id: r.j.id, role: 'guest', text: 'Hello, we would love to come for our anniversary. Is this available? [QA]', senderName: 'QA Test Mobile' }); await J('POST', '/api/conversation', { action: 'message', id: r.j.id, role: 'partner', text: 'Thank you for your enquiry. Yes, those dates are open and we would be delighted to welcome you. I will prepare an offer with everything included.', senderName: name }); return { conv: r.j.id, ref: r.j.conversation.bookingRef, slug, name }; };
    const off = (x, total, a, d, room) => J('POST', '/api/offer', { bookingId: x.ref, propertySlug: x.slug, propertyName: x.name, arrival: a, departure: d, nights: 5, guests: 2, room, total_amount: total, inclusions: ['All meals and soft drinks', 'Guided temple visits', 'Airport transfers in both directions'], exclusions: 'International flights, visas, gratuities', cancellation_terms: 'Deposit non-refundable. Balance refundable until 60 days before arrival.', partner_notes: 'We have held the cabin for you for seven days.', sendImmediately: true });
    const A = await mk('nour-el-nil-x', 'Nour El Nil X', 'Luxury Room', '2027-10-04', '2027-10-09'); const oa = await off(A, 8400, '2027-10-04', '2027-10-09', 'Luxury Room'); A.offer = oa.j.offer && oa.j.offer.id;
    const B = await mk('aqua-nera', 'Aqua Nera', 'Design Suite', '2027-11-06', '2027-11-11'); const ob = await off(B, 12000, '2027-11-06', '2027-11-11', 'Design Suite'); B.offer = ob.j.offer && ob.j.offer.id;
    const pi = await J('POST', '/api/checkout/create-intent', { offerId: B.offer, requesterEmail: email }); const pay = await J('POST', '/api/admin/test-pay', { paymentIntentId: pi.j.payment_intent_id }); const sy = await J('POST', '/api/checkout/sync-payment', { paymentIntentId: pi.j.payment_intent_id, requesterEmail: email }); B.paid = [pi.s, pay.j.ok, sy.s];
    const am = await J('POST', '/api/amendment', { bookingRef: B.ref, slug: B.slug, room: 'Design Suite', arrival: '2027-11-08', departure: '2027-11-13', guests: 2, total_amount: 12000, partner_note: 'The 6 November sailing is being serviced; may we move you two days later?' }); B.amend = am.s;
    M.data = { A, B, uid }; return M.data;
  };

  const flows = {
    async menu(url) { const W = await load(url, 2500); const D = W.document, o = { flow: 'menu', url }; const b = D.getElementById('nav-menu-btn'); o.btn = R(b); o.btnVisible = !!(b && o.btn.w >= 24 && o.btn.h >= 24 && o.btn.r <= W.innerWidth + 1 && W.getComputedStyle(b).display !== 'none'); o.bars = b ? [...b.children].filter(c => c.getBoundingClientRect().width > 8).length : 0; if (b) { b.click(); await sleep(500); const acct = D.body.classList.contains('tb-acct-open'); const menu = D.getElementById('nav-menu'); o.opened = acct ? 'account drawer' : (menu && menu.classList.contains('open') ? 'site menu' : 'NOTHING'); o.items = acct ? D.querySelectorAll('.account-wrap .sidebar a.sidebar-item').length : D.querySelectorAll('.nav-menu-panel .menu-link').length; } return o; },
    async enquiry(slug) {
      const W = await load('/property?slug=' + slug, 4500); const D = W.document, o = { flow: 'enquiry', slug, problems: [] };
      for (const s of ['.book-bar-btn', '.cabin-btn', '.promise-btn']) { const el = D.querySelector(s); const ob = el ? X.obscured(W, el) : 'missing'; if (ob && !(s === '.cabin-btn' && ob === 'missing')) o.problems.push(s + ' covered by/as: ' + ob); }
      W.scrollTo(0, 0); if (typeof W.openEnquiry !== 'function') { o.problems.push('openEnquiry missing'); return o; }
      W.openEnquiry(); await sleep(1200);
      const ov = D.getElementById('inq-overlay'); o.open = ov && ov.classList.contains('open'); const sheet = ov && ov.firstElementChild; o.sheet = R(sheet);
      if (o.sheet && (o.sheet.w > W.innerWidth + 1 || o.sheet.l < -1)) o.problems.push('sheet wider than screen');
      o.sheetScrolls = sheet ? [sheet.scrollHeight, sheet.clientHeight, W.getComputedStyle(sheet).overflowY] : null;
      const ids = ['inq-name', 'inq-email', 'inq-phone', 'inq-checkin', 'inq-checkout', 'inq-adults', 'inq-children', 'inq-cabin', 'inq-notes']; o.small = [];
      ids.forEach(id => { const e = D.getElementById(id); if (!e) return; const r = R(e); if (r.w && (r.r > W.innerWidth + 1 || r.l < 0)) o.problems.push(id + ' off screen'); if (r.w && parseFloat(W.getComputedStyle(e).fontSize) < 16) o.small.push(id); });
      o.prefill = [D.getElementById('inq-name').value ? 'name ok' : 'name EMPTY', D.getElementById('inq-email').value ? 'email ok' : 'email EMPTY'];
      o.a2 = X.audit2(W); o.cabins = D.getElementById('inq-cabin') ? D.getElementById('inq-cabin').options.length : 0;
      const set = (id, v) => { const e = D.getElementById(id); if (e) { e.value = v; e.dispatchEvent(new W.Event('input', { bubbles: true })); e.dispatchEvent(new W.Event('change', { bubbles: true })); } };
      set('inq-checkin', '2027-09-12'); set('inq-checkout', '2027-09-17'); set('inq-notes', '[QA-M] mobile sweep enquiry'); const cab = D.getElementById('inq-cabin'); if (cab && cab.options.length > 1) { cab.selectedIndex = 1; cab.dispatchEvent(new W.Event('change', { bubbles: true })); }
      const btn = [...D.querySelectorAll('#inq-overlay .f-next')].find(b => b.getBoundingClientRect().width > 0); o.submitBtn = R(btn); const cov = btn ? X.obscured(W, btn) : 'missing'; if (cov) o.problems.push('submit button covered by ' + cov);
      if (!btn) return o; btn.click(); await sleep(900); o.step1 = btn.textContent.trim().slice(0, 30); o.review = (D.getElementById('inq-overlay').innerText.match(/[^\n]*@[^\n]*/) || [''])[0].slice(0, 60); const btn2 = [...D.querySelectorAll('#inq-overlay .f-next')].find(b => b.getBoundingClientRect().width > 0 && /conversation/i.test(b.textContent)); if (btn2) { const c2 = X.obscured(W, btn2); if (c2) o.problems.push('final button covered by ' + c2); btn2.click(); } else o.problems.push('no "Open my conversation" button after review'); let landed = null; for (let i = 0; i < 30; i++) { await sleep(700); try { const f = frame().contentWindow; if (/conversations/.test(f.location.pathname)) { landed = f.location.pathname + f.location.search; break; } } catch (_) { } }
      o.landed = landed; if (!landed) { o.problems.push('did not land in the conversation'); o.btnText = btn.textContent.trim().slice(0, 60); return o; }
      await sleep(4500); const W2 = frame().contentWindow, D2 = W2.document; o.convId = new URLSearchParams(W2.location.search).get('id'); if (o.convId) (M.created = M.created || []).push(o.convId);
      const lay = D2.getElementById('ch-layout'); o.threadOpen = !!(lay && lay.classList.contains('thread-open')); const msgs = [...D2.querySelectorAll('.ch-msg')]; o.msgCount = msgs.length; o.firstMsg = msgs[0] ? msgs[0].innerText.replace(/\s+/g, ' ').slice(0, 110) : null;
      return o;
    },
    async envoy(url, q) {
      const W = await load(url, 3500); const D = W.document, o = { flow: 'envoy', url, q, problems: [] };
      const fab = D.getElementById('ci-fab') || D.querySelector('.ci-fab'); o.fab = R(fab); if (typeof W.openEnvoy !== 'function') { o.problems.push('openEnvoy missing'); return o; }
      W.openEnvoy(); await sleep(900); const dr = D.querySelector('.ci-drawer'); o.drawerOpen = dr && dr.classList.contains('open'); o.drawer = R(dr); if (o.drawer && (o.drawer.l < -1 || o.drawer.w > W.innerWidth)) o.problems.push('drawer off screen');
      const inp = D.getElementById('ci-input'); o.inputFont = inp ? parseFloat(W.getComputedStyle(inp).fontSize) : null; if (!inp) { o.problems.push('no input'); return o; }
      const before = dr.innerText.length; inp.value = q; if (typeof W.ciSend === 'function') W.ciSend(); else { o.problems.push('ciSend missing'); return o; }
      let ans = ''; for (let i = 0; i < 40; i++) { await sleep(1000); const t = dr.innerText; if (t.length > before + q.length + 80 && !/thinking|typing…/i.test(t.slice(-40))) { ans = t; if (i > 6) break; } }
      o.answerChars = ans ? ans.length - before : 0; o.answerTail = ans ? ans.replace(/\s+/g, ' ').slice(-170) : null; if (!ans) o.problems.push('no answer within 40 s');
      const dr2 = dr.getBoundingClientRect(); const wide = [...dr.querySelectorAll('*')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > dr2.right + 3 || b.left < dr2.left - 3); }).slice(0, 4).map(e => X.sel(e)); if (wide.length) o.problems.push('content wider than the drawer: ' + wide.join(', '));
      o.cards = dr.querySelectorAll('a[href*="property"]').length; const send = D.getElementById('ci-send') || dr.querySelector('button[onclick*="ciSend"]'); o.sendBtn = R(send);
      return o;
    },
    async conversation(id, label) {
      const W = await load('/conversations.html?id=' + id, 5500); const D = W.document, o = { flow: 'conversation', label, problems: [] }; const vw = W.innerWidth, vh = W.innerHeight;
      const lay = D.getElementById('ch-layout'); o.threadOpen = !!(lay && lay.classList.contains('thread-open'));
      o.hdr = R(D.querySelector('.ch-thread-hdr')); o.input = R(D.querySelector('.ch-input-wrap')); o.back = R(D.querySelector('.ch-back-btn'));
      if (!inView(o.hdr, vw, vh)) o.problems.push('thread header not fully on screen'); if (!inView(o.input, vw, vh)) o.problems.push('message box not fully on screen'); if (!o.back || !o.back.w) o.problems.push('no back button');
      o.cards = [...D.querySelectorAll('.ch-msg .ch-bubble')].map(b => { const r = b.getBoundingClientRect(); return (b.className.replace('ch-bubble', '').trim() || 'text') + ':' + Math.round(r.width); }).slice(0, 12);
      [...D.querySelectorAll('.ch-msg, .ch-bubble')].forEach(b => { const r = b.getBoundingClientRect(); if (r.width && (r.right > vw + 2 || r.left < -2)) o.problems.push('bubble off screen: ' + X.sel(b)); });
      o.a2 = X.audit2(W);
      const ta = D.getElementById('ch-input'); if (ta && typeof W.chSend === 'function') { const n0 = D.querySelectorAll('.ch-msg').length; ta.value = 'Sent from the phone layout check. [QA]'; ta.dispatchEvent(new W.Event('input', { bubbles: true })); W.chSend(); await sleep(4500); o.sent = D.querySelectorAll('.ch-msg').length > n0; if (!o.sent) o.problems.push('sent message did not appear'); }
      const am = D.querySelector('.ch-amend-card, [class*="amendment"]'); if (am) { o.amendCard = R(am); o.amendBtns = [...am.querySelectorAll('button')].map(b => b.textContent.trim().slice(0, 18) + ':' + Math.round(b.getBoundingClientRect().width)); }
      const cta = D.querySelector('.ch-offer-card-cta'); if (cta) {
        cta.scrollIntoView({ block: 'center' }); cta.click(); await sleep(2200);
        const acc = D.getElementById('tb-offer-accept'); let modal = acc; while (modal && modal.parentElement && modal.parentElement !== D.body && W.getComputedStyle(modal).position !== 'fixed') modal = modal.parentElement;
        o.offerModal = R(modal); o.acceptBtn = R(acc); if (!acc) o.problems.push('offer modal has no accept button (or did not open)');
        if (modal) { const inner = [...modal.querySelectorAll('*')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 2 || b.left < -2); }).slice(0, 4).map(e => X.sel(e)); if (inner.length) o.problems.push('offer modal content off screen: ' + inner.join(', ')); const sc = [...modal.querySelectorAll('*')].concat([modal]).find(e => /(auto|scroll)/.test(W.getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4); o.modalScrolls = !!sc; if (acc) { const cov = X.obscured(W, acc); if (cov) o.problems.push('accept button covered by ' + cov); } o.modalA2 = X.audit2(W); }
        if (acc && label === 'offer') { acc.click(); let sheet = null; for (let i = 0; i < 16; i++) { await sleep(900); sheet = D.getElementById('tb-checkout-sheet') || D.querySelector('[id*="checkout"]'); if (sheet && D.querySelector('iframe[name^="__privateStripeFrame"], iframe[src*="stripe"]')) break; }
          o.checkout = R(sheet); const sf = [...D.querySelectorAll('iframe[name^="__privateStripeFrame"], iframe[src*="js.stripe.com"]')].map(f => R(f)).filter(r => r.w > 50); o.stripeFrames = sf.slice(0, 3); if (!sheet) o.problems.push('payment sheet did not open'); else if (!sf.length) o.problems.push('Stripe card form did not load in the sheet'); if (o.checkout && (o.checkout.w > vw + 1 || o.checkout.l < -1)) o.problems.push('payment sheet wider than screen'); sf.forEach(r => { if (r.r > vw + 1) o.problems.push('card form wider than screen'); });
          const payBtn = sheet && [...sheet.querySelectorAll('button')].find(b => /pay/i.test(b.textContent)); o.payBtn = payBtn ? payBtn.textContent.trim().slice(0, 40) + ' ' + JSON.stringify(R(payBtn)) : null; if (sheet) o.sheetText = sheet.innerText.replace(/\s+/g, ' ').slice(0, 220); }
      }
      return o;
    },
    async bookings(ref) {
      const W = await load('/bookings.html?ref=' + ref, 7500); const D = W.document, o = { flow: 'bookings', problems: [] }; const vw = W.innerWidth;
      const rows = [...D.querySelectorAll('.bk-row')]; o.rows = rows.length;
      rows.forEach(r => { const body = r.querySelector('.bk-row-body'); const bw = body ? body.getBoundingClientRect().width : 0; if (bw && bw < 150) o.problems.push('row text squeezed to ' + Math.round(bw) + 'px: ' + (body.innerText || '').slice(0, 24)); const rr = r.getBoundingClientRect(); [...r.querySelectorAll('*')].forEach(c => { const b = c.getBoundingClientRect(); if (b.width && b.right > rr.right + 2 && o.problems.length < 8) o.problems.push('spills out of row: ' + X.sel(c)); }); });
      const wrap = [...D.querySelectorAll('.bk-conf-wrap')].find(w => w.getAttribute('data-ref') === ref); const det = wrap && wrap.querySelector('.bk-conf-detail'); o.focused = !!wrap; o.expanded = !!(det && det.style.display !== 'none'); o.scrollY = W.scrollY; if (wrap) o.rowTop = Math.round(wrap.getBoundingClientRect().top);
      if (det) { [...det.querySelectorAll('*')].forEach(c => { const b = c.getBoundingClientRect(); if (b.width && (b.right > vw + 2) && o.problems.length < 10) o.problems.push('detail off screen: ' + X.sel(c)); }); }
      o.offerCards = D.querySelectorAll('.bk-offer-card').length; o.a = X.audit(W, 'bookings'); o.a2 = X.audit2(W); delete o.a.url;
      return o;
    }
  };
  X.flows = flows;
  X.runFlows = async function (list) { M.flowsDone = false; for (const [name, ...args] of list) { M.cur = name + ' ' + args.join(' '); try { M.flows.push(await flows[name](...args)); } catch (e) { M.flows.push({ flow: name, args, error: String(e && e.stack || e).slice(0, 240) }); } } M.flowsDone = true; M.cur = null; };
  X.crawl2 = async function (urls, wait) { M.done2 = false; M.r2 = []; for (const u of urls) { M.cur = u; try { const W = await load(u, wait || 3500); W.scrollTo(0, W.document.documentElement.scrollHeight); await sleep(800); W.scrollTo(0, 0); await sleep(400); const a = X.audit(W, u), b = X.audit2(W); M.r2.push(Object.assign(a, b)); } catch (e) { M.r2.push({ url: u, error: String(e).slice(0, 120) }); } } M.done2 = true; M.cur = null; };
})();
'm2 ok';
