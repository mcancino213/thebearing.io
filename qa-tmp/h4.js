(function () {
  const A = window.QA, Q = A.Q;
  const { api, enquire, conv, booking, say, offer, getOffer, offerAct, decline, intent, cancel, dates } = A;
  const L = [];
  const add = (id, name, fn) => L.push([id, name, fn]);
  const types = c => (c.j.messages || []).map(m => m.type || m.role);
  const pay = (pi, card) => api('admin', 'POST', '/api/admin/test-pay', { paymentIntentId: pi, card: card || 'visa' });
  const sync = (pi, as) => api(as === undefined ? 'cust' : as, 'POST', '/api/checkout/sync-payment', { paymentIntentId: pi, requesterEmail: Q.CUST.email });
  async function waitFor(s, pred, ms) { const t0 = Date.now(); let b; while (Date.now() - t0 < (ms || 25000)) { b = await booking(s); if (b && pred(b)) return { b, ms: Date.now() - t0 }; await A.sleep(2000); } return { b, ms: Date.now() - t0, timeout: true }; }
  async function toIntent(s, slug, total) {
    await enquire(s, { slug: slug || 'nour-el-nil-x' });
    const o = await offer(s, { body: { total_amount: total || 8400 } }); s.ck(o.s === 200, 'offer sent', o);
    const i = await intent(s); s.ck(i.s === 200 && i.j.payment_intent_id, 'payment intent created', i);
    s.pi = i.j.payment_intent_id; s.amount = i.j.amount; return i;
  }
  async function paidBooking(s, slug, total) {
    await toIntent(s, slug, total);
    const p = await pay(s.pi); s.ck(p.j.ok === true, 'test card payment succeeded', p.j);
    const y = await sync(s.pi); s.ck(y.s === 200, 'post-payment sync accepted', y);
    const w = await waitFor(s, b => b.status === 'confirmed'); s.ck(!w.timeout, 'booking confirmed after payment', w.b && [w.b.status, w.b.paymentStatus]);
    return w.b;
  }
  const amend = (s, o, as) => api(as === undefined ? 'part' : as, 'POST', '/api/amendment', Object.assign({ bookingRef: s.ref, slug: s.slug, partner_note: 'QA amendment' }, o));

  add('P01', 'pay deposit — webhook alone confirms the booking', async s => {
    await toIntent(s);
    s.ck(s.amount === 8400 * s.p.c, 'amount charged equals the deposit in cents', s.amount);
    const p = await pay(s.pi); s.ck(p.j.ok === true && p.j.livemode === false, 'test payment succeeded in test mode', p.j);
    const w = await waitFor(s, b => b.status === 'confirmed', 30000);
    s.ck(!w.timeout, 'Stripe webhook confirms the booking without the page calling back', { waited: w.ms, st: w.b && w.b.status }); s.note('webhook confirm took ~' + w.ms + ' ms');
    if (w.timeout) { const y = await sync(s.pi); s.note('fallback sync: ' + y.s + ' ' + JSON.stringify(y.j).slice(0, 120)); }
    const b = await booking(s);
    s.ck(b.paymentStatus === 'deposit_paid', 'payment status deposit_paid', b.paymentStatus);
    s.ck(b.confirmed_total_amount === 8400 && b.confirmed_offer_id === s.offer, 'agreed totals recorded on the booking', [b.confirmed_total_amount, b.confirmed_offer_id]);
    s.ck(Number(b.depositPaidAmount) === 8400 * s.p.c / 100 || Number(b.depositPaidAmount) === 8400 * s.p.c, 'deposit paid amount recorded', b.depositPaidAmount);
    const g = await getOffer(s.offer); s.ck(g.j.data.status === 'accepted', 'offer marked accepted', g.j.data.status);
    const c = await conv(s, 'cust'); s.ck(c.j.messages.filter(m => m.type === 'booking_confirmed').length === 1, 'one "booking confirmed" card in the thread', types(c));
    s.ck(b.seenByPartner === false && b.seenByAdmin === false, 'flagged as new for partner and admin', [b.seenByPartner, b.seenByAdmin]);
    const pl = await api('part', 'GET', '/api/booking?slug=' + s.slug); const row = (pl.j.bookings || []).find(x => x.ref === s.ref); s.ck(row && row.status === 'confirmed', 'partner bookings list shows it confirmed', row && row.status);
  });
  add('P02', 'pay deposit — page sync and webhook together do not double-process', async s => {
    await toIntent(s, 'aqua-nera', 10000);
    const p = await pay(s.pi); s.ck(p.j.ok, 'paid', p.j);
    const ys = await Promise.all([sync(s.pi), sync(s.pi)]); s.ck(ys.every(y => y.s === 200), 'two simultaneous syncs both answer OK', ys.map(y => y.s + ':' + (y.j.status || '')));
    await A.sleep(9000);
    const b = await booking(s); s.ck(b.status === 'confirmed' && b.paymentStatus === 'deposit_paid', 'confirmed once', [b.status, b.paymentStatus]);
    const c = await conv(s, 'cust'); const n = c.j.messages.filter(m => m.type === 'booking_confirmed').length; s.ck(n === 1, 'exactly one confirmation card (no duplicates)', n + ' cards');
    const y3 = await sync(s.pi); s.ck(y3.s === 200 && /already/.test(y3.j.status || ''), 'later sync reports already processed', y3.j);
  });
  add('P03', 'declined card, then a successful retry', async s => {
    await toIntent(s, 'grace-galapagos', 9000);
    let p = await pay(s.pi, 'declined'); s.ck(p.j.ok === false && /declin/i.test((p.j.error || '') + (p.j.code || '')), 'declined card reported as declined', p.j);
    let b = await booking(s); s.ck(b.status === 'offer_sent' && b.paymentStatus !== 'deposit_paid', 'booking unchanged after a declined card', [b.status, b.paymentStatus]);
    const y = await sync(s.pi); s.ck(y.s === 400, 'sync refuses an unpaid intent', y);
    const i2 = await intent(s); s.ck(i2.s === 200, 'guest can try again', i2); s.note('retry intent same as first: ' + (i2.j.payment_intent_id === s.pi));
    p = await pay(i2.j.payment_intent_id); s.ck(p.j.ok, 'retry with a good card succeeds', p.j);
    await sync(i2.j.payment_intent_id); const w = await waitFor(s, x => x.status === 'confirmed'); s.ck(!w.timeout, 'booking confirmed after retry', w.b && w.b.status);
  });
  add('P04', 'insufficient funds and expired card', async s => {
    await toIntent(s, 'zambezi-queen', 7000);
    let p = await pay(s.pi, 'insufficient'); s.ck(p.j.ok === false, 'insufficient funds refused', p.j); s.note('insufficient: ' + p.j.decline_code + ' / ' + p.j.error);
    p = await pay(s.pi, 'expired'); s.ck(p.j.ok === false, 'expired card refused', p.j); s.note('expired: ' + p.j.code + ' / ' + p.j.error);
    const b = await booking(s); s.ck(b.status === 'offer_sent', 'booking still awaiting payment', b.status);
    const c = await conv(s, 'cust'); s.ck(!c.j.messages.some(m => m.type === 'booking_confirmed'), 'no confirmation card after failed payments', types(c));
  });
  add('P05', 'cannot pay twice', async s => {
    await paidBooking(s, 'aqua-blu', 8000);
    const i = await intent(s); s.ck(i.s === 400, 'no new payment intent on a confirmed booking', i);
    const p = await pay(s.pi); s.ck(p.j.ok === false, 'the same payment cannot be confirmed twice', p.j);
    const c = await conv(s, 'cust'); s.ck(c.j.messages.filter(m => m.type === 'booking_confirmed').length === 1, 'still one confirmation card', types(c));
  });
  add('P06', 'two payment attempts opened for one offer', async s => {
    await toIntent(s, 'secret-atlas-svalbard', 6000);
    const i2 = await intent(s); const same = i2.j.payment_intent_id === s.pi; s.note('second intent reuses the first: ' + same);
    const p = await pay(s.pi); s.ck(p.j.ok, 'first paid', p.j); await sync(s.pi); await waitFor(s, b => b.status === 'confirmed');
    if (!same) { const p2 = await pay(i2.j.payment_intent_id); s.ck(p2.j.ok === false, 'a leftover second payment attempt cannot also be charged (double charge)', p2.j); }
  });
  add('P07', 'partner withdraws the offer while the guest is paying', async s => {
    await toIntent(s, 'fogo-island-inn', 9000);
    const w = await offerAct('part', s.offer, 'withdraw'); s.ck(w.s === 200, 'offer withdrawn', w);
    const p = await pay(s.pi); s.note('payment on withdrawn offer: ' + JSON.stringify(p.j).slice(0, 120));
    const y = await sync(s.pi); s.note('sync: ' + y.s + ' ' + JSON.stringify(y.j).slice(0, 160)); await A.sleep(8000);
    const b = await booking(s); const g = await getOffer(s.offer); s.note('booking ' + b.status + '/' + b.paymentStatus + ', offer ' + g.j.data.status);
    s.ck(!p.j.ok || b.status === 'confirmed' || b.paymentFlag || b.needsRefund || b.orphanPayment, 'money taken on a withdrawn offer is either applied or flagged for refund', { paid: p.j.ok, status: b.status, pay: b.paymentStatus });
  });
  add('P08', 'guest declines, then the open payment completes', async s => {
    await toIntent(s, 'deplar-farm', 9000);
    const d = await decline(s); s.ck(d.s === 200, 'declined', d);
    const p = await pay(s.pi); const y = await sync(s.pi); await A.sleep(8000);
    const b = await booking(s); s.note('paid=' + p.j.ok + ' sync=' + y.s + ' booking ' + b.status + '/' + b.paymentStatus);
    s.ck(!p.j.ok || b.status === 'confirmed' || b.needsRefund || b.orphanPayment, 'money taken after a decline is either applied or flagged for refund', { paid: p.j.ok, status: b.status, pay: b.paymentStatus });
  });
  add('P09', 'guest cancels, then the open payment completes', async s => {
    await toIntent(s, 'nihi-sumba', 9000);
    const cx = await cancel(s); s.ck(cx.s === 200, 'cancelled', cx);
    const p = await pay(s.pi); const y = await sync(s.pi); await A.sleep(8000);
    const b = await booking(s); s.note('paid=' + p.j.ok + ' sync=' + y.s + ' booking ' + b.status + '/' + b.paymentStatus);
    s.ck(!p.j.ok || b.status === 'confirmed' || b.needsRefund || b.orphanPayment, 'money taken after a cancel is either applied or flagged for refund', { paid: p.j.ok, status: b.status, pay: b.paymentStatus });
  });
  add('P10', 'offer expires between opening payment and paying', async s => {
    await enquire(s, { slug: 'three-camel-lodge' });
    const vu = new Date(Date.now() + 25000).toISOString();
    const o = await offer(s, { body: { total_amount: 5000, valid_until: vu } }); s.ck(o.s === 200, 'offer valid for 25 s', o);
    const i = await intent(s); s.ck(i.s === 200, 'intent while valid', i); s.pi = i.j.payment_intent_id;
    await A.sleep(28000);
    const i2 = await intent(s); s.ck(i2.s === 400 && /expired/.test(i2.j.error || ''), 'new payment refused once expired', i2);
    const p = await pay(s.pi); const y = await sync(s.pi); await A.sleep(8000); const b = await booking(s);
    s.note('paid=' + p.j.ok + ' sync=' + y.s + ' booking ' + b.status + '/' + b.paymentStatus);
    s.ck(!p.j.ok || b.status === 'confirmed', 'a payment already in progress when the offer lapses still confirms the booking', { paid: p.j.ok, status: b.status });
  });
  add('P11', 'amendment upgrade: pay the difference', async s => {
    const b0 = await paidBooking(s, 'nour-el-nil-x', 8400); if (!b0) return;
    const r = await amend(s, { room: 'Panoramic Suite', arrival: b0.arrival, departure: b0.departure, guests: b0.guests, total_amount: 10400 });
    s.ck(r.s === 200 && r.j.amendment, 'partner proposes an upgrade', r); if (!r.j.amendment) return; const am = r.j.amendment;
    s.ck(am.previous_state.total_amount === 8400 && am.delta_total === 2000, 'difference computed from the paid booking', [am.previous_state.total_amount, am.delta_total, am.delta_deposit]);
    s.ck(Math.abs(am.delta_deposit - 2000 * s.p.c / 100) < 0.01, 'extra deposit is the commission share of the difference', am.delta_deposit);
    const ap = await api('cust', 'PATCH', '/api/amendment', { offerId: am.id, action: 'approve', requesterEmail: Q.CUST.email }); s.ck(ap.s === 400 && ap.j.code === 'PAYMENT_REQUIRED', 'approve asks for payment', ap);
    const pi = await api('cust', 'POST', '/api/amendment/create-intent', { amendmentId: am.id, requesterEmail: Q.CUST.email }); s.ck(pi.s === 200 && pi.j.payment_intent_id, 'payment intent for the difference', pi);
    s.ck(pi.j.amount === Math.round(am.delta_deposit * 100), 'amount equals the extra deposit', pi.j.amount);
    const bad = await pay(pi.j.payment_intent_id, 'declined'); s.ck(bad.j.ok === false, 'declined card on amendment', bad.j);
    let b = await booking(s); s.ck(b.room === b0.room && b.pending_amendment_id === am.id, 'booking unchanged after declined amendment payment', [b.room, b.pending_amendment_id]);
    const p = await pay(pi.j.payment_intent_id); s.ck(p.j.ok, 'amendment paid', p.j);
    const y = await api('cust', 'POST', '/api/checkout/sync-payment', { paymentIntentId: pi.j.payment_intent_id, requesterEmail: Q.CUST.email }); s.ck(y.s === 200, 'amendment sync ok', y);
    const w = await waitFor(s, x => x.room === 'Panoramic Suite'); b = w.b;
    s.ck(!w.timeout && !b.pending_amendment_id, 'booking updated to the upgraded room and pending cleared', [b.room, b.pending_amendment_id]);
    s.ck(b.confirmed_total_amount === 10400, 'booking total updated', b.confirmed_total_amount);
    s.ck(b.status === 'confirmed', 'still confirmed', b.status);
    const c = await conv(s, 'cust'); s.ck(c.j.messages.filter(m => m.type === 'amendment_accepted').length === 1, 'one "amendment accepted" card', types(c));
  });
  add('P12', 'amendment at the same price: no payment needed', async s => {
    const b0 = await paidBooking(s, 'hebridean-princess', 12000); if (!b0) return; const nd = dates(5);
    const r = await amend(s, { room: b0.room, arrival: nd.arrival, departure: nd.departure, guests: b0.guests, total_amount: 12000 });
    s.ck(r.s === 200 && r.j.amendment && r.j.amendment.delta_total === 0, 'date change at same price', r.j.amendment && [r.j.amendment.amendment_kind, r.j.amendment.delta_total]); if (!r.j.amendment) return;
    const ap = await api('cust', 'PATCH', '/api/amendment', { offerId: r.j.amendment.id, action: 'approve', requesterEmail: Q.CUST.email }); s.ck(ap.s === 200, 'guest approves without paying', ap);
    const b = await booking(s); s.ck(b.arrival === nd.arrival && !b.pending_amendment_id && b.status === 'confirmed', 'dates moved', [b.arrival, b.pending_amendment_id, b.status]);
    const pi = await api('cust', 'POST', '/api/amendment/create-intent', { amendmentId: r.j.amendment.id, requesterEmail: Q.CUST.email }); s.ck(pi.s === 400, 'no payment possible on an accepted amendment', pi);
  });
  add('P13', 'amendment downgrade and decline', async s => {
    const b0 = await paidBooking(s, 'the-newt', 9000); if (!b0) return;
    const r = await amend(s, { room: 'Smaller Room', arrival: b0.arrival, departure: b0.departure, guests: b0.guests, total_amount: 6000 });
    s.note('downgrade: ' + r.s + ' ' + JSON.stringify(r.j).slice(0, 220));
    s.ck(r.s === 400 ? /refund|lower|contact|decrease|reduc/i.test(r.j.error || '') : r.s === 200, 'downgrade answered clearly', r);
    const nd = dates(4);
    const r2 = await amend(s, { room: b0.room, arrival: nd.arrival, departure: nd.departure, guests: b0.guests, total_amount: 9800 }); s.ck(r2.s === 200, 'upgrade proposed', r2); if (!r2.j.amendment) return;
    const pi = await api('cust', 'POST', '/api/amendment/create-intent', { amendmentId: r2.j.amendment.id, requesterEmail: Q.CUST.email });
    const d = await api('cust', 'PATCH', '/api/amendment', { offerId: r2.j.amendment.id, action: 'decline', requesterEmail: Q.CUST.email }); s.ck(d.s === 200, 'guest declines the amendment', d);
    const p = await pay(pi.j.payment_intent_id); await api('cust', 'POST', '/api/checkout/sync-payment', { paymentIntentId: pi.j.payment_intent_id, requesterEmail: Q.CUST.email }); await A.sleep(8000);
    const b = await booking(s); s.note('paid after declining amendment=' + p.j.ok + ' booking arrival ' + b.arrival + ' total ' + b.confirmed_total_amount);
    s.ck(!p.j.ok || b.arrival === nd.arrival || b.needsRefund || b.orphanPayment, 'money taken on a declined amendment is either applied or flagged for refund', { paid: p.j.ok, arr: b.arrival });
  });
  add('P14', 'payment and sync by the wrong people', async s => {
    await toIntent(s, 'islas-secas', 7000);
    let r = await api('cust', 'POST', '/api/admin/test-pay', { paymentIntentId: s.pi }); s.ck(r.s === 403, 'guest cannot use the test-payment hook', r.s, 'sec');
    r = await api(null, 'POST', '/api/admin/test-pay', { paymentIntentId: s.pi }); s.ck(r.s === 403, 'anonymous cannot use the test-payment hook', r.s, 'sec');
    r = await api('admin', 'POST', '/api/admin/test-pay', { paymentIntentId: 'pi_nonexistent_123' }); s.ck(r.j.ok === false, 'unknown payment refused', r.j);
    const p = await pay(s.pi); s.ck(p.j.ok, 'paid', p.j);
    r = await api(null, 'POST', '/api/checkout/sync-payment', { paymentIntentId: s.pi, requesterEmail: Q.CUST.email }); s.note('anonymous sync of a genuinely paid intent: ' + r.s + ' ' + (r.j.status || r.j.error || ''));
    r = await api('part', 'POST', '/api/checkout/sync-payment', { paymentIntentId: s.pi, requesterEmail: 'admin@thebearing.io' }); s.ck(r.s === 403 || r.s === 200, 'sync with wrong email handled', r.s);
    r = await api('cust', 'POST', '/api/checkout/sync-payment', { paymentIntentId: 'pi_garbage', requesterEmail: Q.CUST.email }); s.ck(r.s >= 400, 'garbage payment id refused', r.s);
    const w = await waitFor(s, b => b.status === 'confirmed'); s.ck(!w.timeout, 'booking confirmed', w.b && w.b.status);
  });
  add('P15', 'Reserve Credits rules and balances', async s => {
    const c0 = await api('cust', 'GET', '/api/credits/me?guestId=' + Q.CUST.id); s.note('credits before: ' + JSON.stringify(c0.j).slice(0, 200));
    await enquire(s, { slug: 'aqua-nera' }); await offer(s, { body: { total_amount: 9000 } });
    let r = await api('cust', 'POST', '/api/checkout/create-intent', { offerId: s.offer, requesterEmail: Q.CUST.email, applyCredits: true });
    s.ck(r.s === 400 && /Nour El Nil/.test(r.j.error || ''), 'credits refused on a non-Nour El Nil booking', r);
    const s2 = A.S(s.id, s.name); await enquire(s2, { slug: 'nour-el-nil-x' }); await offer(s2, { body: { total_amount: 8400 } });
    r = await api('cust', 'POST', '/api/checkout/create-intent', { offerId: s2.offer, requesterEmail: Q.CUST.email, applyCredits: true });
    s.note('apply credits on NEN X: ' + r.s + ' ' + JSON.stringify(r.j).slice(0, 200));
    s.ck(r.s === 200 || (r.s === 400 && /insufficient|credit|Nour/i.test(r.j.error || '')), 'credits on Nour El Nil X answered clearly', r);
    r = await api('cust', 'POST', '/api/checkout/create-intent', { offerId: s2.offer, requesterEmail: Q.CUST.email, applyCredits: true, applyCreditsMemberId: 'user_someone_else' });
    s.ck(r.s !== 200 || !r.j.creditsApplied, 'cannot spend another member\'s credits by naming their id', { s: r.s, j: JSON.stringify(r.j).slice(0, 120) }, 'sec');
    s2.fails.forEach(f => s.fails.push(f));
  });
  add('P16', 'paid booking: what each side sees afterwards', async s => {
    const b = await paidBooking(s, 'rosewood-little-dix-bay', 15000); if (!b) return;
    const g = await api('cust', 'GET', '/api/booking?email=' + encodeURIComponent(Q.CUST.email)); const row = (g.j.bookings || []).find(x => x.ref === s.ref); s.ck(row && row.status === 'confirmed' && row.paymentStatus === 'deposit_paid', 'guest list: confirmed, deposit paid', row && [row.status, row.paymentStatus]);
    const a = await api('admin', 'GET', '/api/booking'); const ar = (a.j.bookings || []).find(x => x.ref === s.ref); s.ck(ar && ar.seenByAdmin === false, 'admin list: flagged as new', ar && ar.seenByAdmin);
    s.ck(ar && (ar.stripePaymentIntentId || ar.paymentIntentId || ar.stripe_payment_intent_id || ar.depositPaymentIntentId), 'Stripe payment reference stored on the booking', ar && Object.keys(ar).filter(k => /stripe|intent|pi/i.test(k)));
    let r = await cancel(s); s.ck(r.s === 400, 'guest cannot self-cancel a paid booking', r);
    r = await offer(s, { body: { total_amount: 100 } }); s.ck(r.s === 400, 'no new offer on a paid booking', r.s);
    r = await say(s, 'cust', 'Thank you, see you soon!'); s.ck(r.s === 200, 'chat still open', r.s);
    const c1 = await api('cust', 'GET', '/api/credits/me?guestId=' + Q.CUST.id); s.note('credits after paid booking: ' + JSON.stringify(c1.j).slice(0, 200));
    const fm = await api('cust', 'GET', '/api/founding-member/me?guestId=' + Q.CUST.id); s.note('founding member: ' + fm.s + ' ' + JSON.stringify(fm.j).slice(0, 160));
  });
  window.QA_PAY = L;
})();
'h4 ok ' + window.QA_PAY.length;
