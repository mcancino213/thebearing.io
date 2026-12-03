(function () {
  const A = window.QA, Q = A.Q;
  const { api, enquire, conv, booking, say, offer, getOffer, offerAct, decline, intent, cancel, simConfirm, okIntent, dates } = A;
  const L = [];
  const add = (id, name, fn) => L.push([id, name, fn]);
  const lastMsg = c => (c.j.messages || [])[(c.j.messages || []).length - 1] || {};
  const types = c => (c.j.messages || []).map(m => m.type || m.role);

  async function lists(s) {
    const g = await api('cust', 'GET', '/api/conversation?guestId=' + encodeURIComponent(Q.CUST.id));
    s.ck(g.s === 200 && (g.j.conversations || []).some(c => c.id === s.conv), 'guest conversation list contains the new enquiry', { s: g.s, n: (g.j.conversations || []).length });
    const p = await api('part', 'GET', '/api/conversation?slug=' + s.slug);
    s.ck(p.s === 200 && (p.j.conversations || []).some(c => c.id === s.conv), 'partner conversation list contains the new enquiry', { s: p.s, n: (p.j.conversations || []).length });
    const a = await api('admin', 'GET', '/api/conversation');
    s.ck(a.s === 200 && (a.j.conversations || []).some(c => c.id === s.conv), 'admin conversation list contains the new enquiry', { s: a.s, n: (a.j.conversations || []).length });
    const be = await api('cust', 'GET', '/api/booking?email=' + encodeURIComponent(Q.CUST.email));
    s.ck(be.s === 200 && (be.j.bookings || []).some(b => b.ref === s.ref), 'guest bookings list contains the enquiry', { s: be.s, n: (be.j.bookings || []).length });
    const bs = await api('part', 'GET', '/api/booking?slug=' + s.slug);
    s.ck(bs.s === 200 && (bs.j.bookings || []).some(b => b.ref === s.ref), 'partner bookings list contains the enquiry', { s: bs.s, n: (bs.j.bookings || []).length });
    const ba = await api('admin', 'GET', '/api/booking');
    s.ck(ba.s === 200 && (ba.j.bookings || []).some(b => b.ref === s.ref), 'admin bookings list contains the enquiry', { s: ba.s, n: (ba.j.bookings || []).length });
  }
  async function baseChecks(s) {
    const b = await booking(s, 'cust');
    s.ck(b && b.status === 'enquiry', 'booking starts in status enquiry', b && b.status);
    s.ck(b && b.conversationId === s.conv, 'booking links back to conversation', b && b.conversationId);
    s.ck(b && b.slug === s.slug, 'booking carries property slug', b && b.slug);
    s.ck(b && b.arrival === s.d.arrival && b.departure === s.d.departure, 'booking carries requested dates', b && [b.arrival, b.departure]);
    s.ck(b && String(b.room || '') === String(s.enq.cabin || ''), 'booking carries requested room', b && b.room);
    const c = await conv(s, 'cust');
    s.ck(c.s === 200, 'guest can open own conversation', c.s);
    s.ck((c.j.messages || []).length >= 1 && c.j.messages[0].role === 'guest', 'first message is the guest enquiry', types(c));
    const cp = await conv(s, 'part');
    s.ck(cp.s === 200, 'partner can open the conversation', cp.s);
  }

  const flows = [
    async function chat(s, o) {
      await enquire(s, o); await baseChecks(s); await lists(s);
      let r = await say(s, 'part', 'Thank you for your enquiry. Those dates are available.');
      s.ck(r.s === 200, 'partner reply accepted', r);
      let c = await conv(s, 'cust');
      s.ck(lastMsg(c).role === 'partner', 'guest sees partner reply last', types(c));
      s.ck(c.j.conversation.unreadGuest >= 1, 'guest unread count rises on partner reply', c.j.conversation.unreadGuest);
      const ug = await api('cust', 'GET', '/api/unread-count?role=guest&guestId=' + encodeURIComponent(Q.CUST.id));
      s.ck(ug.s === 200 && ug.j.unread >= 1, 'guest unread badge endpoint reflects reply', ug.j);
      r = await api('cust', 'PATCH', '/api/conversation', { id: s.conv, markReadFor: 'guest' });
      c = await conv(s, 'cust'); s.ck(c.j.conversation.unreadGuest === 0, 'mark-read clears guest unread', c.j.conversation.unreadGuest);
      r = await say(s, 'cust', 'Wonderful. Is breakfast included?');
      s.ck(r.s === 200, 'guest reply accepted', r);
      c = await conv(s, 'part'); s.ck(c.j.conversation.unreadAdmin >= 1, 'partner/admin unread rises on guest reply', c.j.conversation.unreadAdmin);
      const up = await api('part', 'GET', '/api/unread-count?role=partner&slug=' + s.slug);
      s.ck(up.s === 200 && up.j.unread >= 1, 'partner unread badge endpoint reflects guest reply', up.j);
      s.ck((c.j.messages || []).length === 3 + (o && o.loud ? 0 : 0), 'conversation holds exactly the 3 messages sent', types(c));
    },
    async function accept(s, o) {
      await enquire(s, o); await baseChecks(s);
      const nd = dates(7);
      let r = await say(s, 'cust', 'Could we change to ' + nd.arrival + '?', { updateEnquiry: { arrival: nd.arrival, departure: nd.departure, guests: '3', cabin: s.enq.cabin, notes: s.enq.notes } });
      s.ck(r.s === 200, 'guest revision message accepted', r);
      let b = await booking(s);
      s.ck(b.arrival === nd.arrival && b.departure === nd.departure && String(b.guests) === '3', 'revision before any offer updates the booking', [b.arrival, b.departure, b.guests]);
      const c0 = await conv(s); s.ck(c0.j.conversation.enquiry.arrival === nd.arrival, 'revision updates conversation enquiry panel', c0.j.conversation.enquiry);
      s.ck(b.enquiry_snapshot && b.enquiry_snapshot.arrival === s.d.arrival, 'original request snapshot preserved', b.enquiry_snapshot);
      r = await offer(s, { body: { total_amount: 8400 } });
      s.ck(r.s === 200 && r.j.offer && r.j.offer.status === 'sent', 'partner offer created and sent', r);
      b = await booking(s);
      s.ck(b.status === 'offer_sent' && b.active_offer_id === s.offer, 'booking moves to offer_sent with active offer', [b.status, b.active_offer_id]);
      const pct = s.p.c; s.ck(r.j.offer && Math.abs(r.j.offer.deposit_amount - 8400 * pct / 100) < 0.01, 'deposit equals commission % of total', r.j.offer && r.j.offer.deposit_amount);
      const c = await conv(s, 'cust');
      s.ck((c.j.messages || []).filter(m => m.type === 'offer_card' && m.offerId === s.offer).length === 1, 'exactly one offer card appears in the guest conversation', types(c));
      const go = await getOffer(s.offer, 'cust'); s.ck(go.s === 200 && go.j.data && go.j.data.status === 'sent', 'guest can open the offer', go);
      const i = await intent(s);
      s.ck(okIntent(i), 'guest accept: payment intent created', i);
      if (i.s === 200) { s.note('intent keys: ' + Object.keys(i.j).join(',')); const amt = i.j.amount || i.j.depositCents || i.j.amountCents; if (amt !== undefined) s.ck(Math.abs(amt - Math.round(8400 * pct)) < 2, 'payment amount equals deposit', amt); }
      b = await booking(s); s.ck(b.status === 'offer_sent', 'booking still offer_sent until payment completes', b.status);
    },
    async function declineReoffer(s, o) {
      await enquire(s, o);
      let r = await offer(s, { body: { total_amount: 12000 } });
      s.ck(r.s === 200, 'offer 1 sent', r); const o1 = s.offer;
      r = await decline(s); s.ck(r.s === 200 && r.j.offer && r.j.offer.status === 'declined', 'guest declines offer', r);
      let b = await booking(s);
      s.ck(b.status === 'enquiry' && !b.active_offer_id, 'decline reopens booking as enquiry', [b.status, b.active_offer_id]);
      s.ck(b.lastDeclinedOfferId === o1, 'booking remembers declined offer', b.lastDeclinedOfferId);
      let c = await conv(s, 'part');
      s.ck((c.j.messages || []).some(m => m.type === 'offer_declined'), 'partner sees a declined notice in the conversation', types(c));
      s.ck(c.j.conversation.unreadAdmin >= 1, 'decline raises partner unread', c.j.conversation.unreadAdmin);
      r = await offer(s, { body: { total_amount: 9900 } });
      s.ck(r.s === 200 && r.j.offer.status === 'sent', 'offer 2 sent after decline', r);
      b = await booking(s); s.ck(b.status === 'offer_sent' && b.active_offer_id === s.offer, 'booking points at offer 2', [b.status, b.active_offer_id]);
      const i1 = await intent(s, o1); s.ck(i1.s >= 400, 'declined offer 1 can no longer be paid', i1);
      const i2 = await intent(s); s.ck(okIntent(i2), 'offer 2 can be accepted', i2);
    },
    async function changeSupersedeCancel(s, o) {
      await enquire(s, o);
      let r = await offer(s); s.ck(r.s === 200, 'offer 1 sent', r); const o1 = s.offer;
      const nd = dates(4);
      r = await say(s, 'cust', 'We now need different dates.', { updateEnquiry: { arrival: nd.arrival, departure: nd.departure, guests: '4', cabin: s.enq.cabin, notes: 'changed' } });
      s.ck(r.s === 200, 'change request message accepted', r);
      let b = await booking(s);
      s.ck(b.pendingChangeRequest && b.pendingChangeRequest.arrival === nd.arrival, 'change request stored on booking for the partner', b.pendingChangeRequest);
      s.ck(b.arrival === s.d.arrival, 'booking dates untouched while an offer is live', b.arrival);
      const bp = await booking(s, 'part'); s.ck(bp && bp.pendingChangeRequest, 'partner can see the change request', bp && Object.keys(bp));
      r = await offer(s, { body: { supersedes: o1, arrival: nd.arrival, departure: nd.departure, nights: 4, guests: 4, total_amount: 7000 } });
      s.ck(r.s === 200, 'superseding offer sent', r);
      const g1 = await getOffer(o1); s.ck(g1.j.data && g1.j.data.status === 'superseded', 'old offer marked superseded', g1.j.data && g1.j.data.status);
      b = await booking(s);
      s.ck(b.active_offer_id === s.offer && b.arrival === nd.arrival, 'booking follows the new offer', [b.active_offer_id, b.arrival]);
      s.ck(!b.pendingChangeRequest, 'change request cleared once a new offer answers it', b.pendingChangeRequest);
      const c = await conv(s, 'cust'); s.ck((c.j.messages || []).filter(m => m.type === 'offer_card').length === 2, 'guest sees both offer cards', types(c));
      const iOld = await intent(s, o1); s.ck(iOld.s >= 400, 'superseded offer cannot be paid', iOld);
      r = await decline(s); s.ck(r.s === 200, 'guest declines offer 2', r);
      r = await cancel(s); s.ck(r.s === 200 && r.j.status === 'cancelled', 'guest cancels the enquiry', r);
      b = await booking(s); s.ck(b.status === 'cancelled' && b.cancelledBy === 'guest', 'booking cancelled by guest', [b.status, b.cancelledBy]);
      const c2 = await conv(s, 'cust'); s.ck(c2.j.conversation.status === 'archived', 'conversation archived on cancel', c2.j.conversation.status);
    },
    async function loopAdmin(s, o) {
      await enquire(s, o);
      let r = await api('part', 'POST', '/api/loop', { convId: s.conv, slug: s.slug, text: 'Can The Bearing advise on a discount for this guest? [QA]' });
      s.ck(r.s === 200, 'partner loops in The Bearing', r);
      let lp = await api('admin', 'GET', '/api/loop?convId=' + s.conv);
      s.ck(lp.s === 200 && (lp.j.messages || []).length === 1 && lp.j.loop && lp.j.loop.active, 'admin sees the loop request', lp);
      const al = await api('admin', 'GET', '/api/conversation');
      const row = (al.j.conversations || []).find(c => c.id === s.conv);
      s.ck(row && row.loopSummary && row.loopSummary.active && row.loopSummary.unreadAdmin >= 1, 'admin inbox flags the loop as unread', row && row.loopSummary);
      const ua = await api('admin', 'GET', '/api/unread-count?role=admin'); s.ck(ua.j.loopUnread >= 1, 'admin badge counts the loop', ua.j);
      r = await api('admin', 'POST', '/api/loop', { convId: s.conv, text: 'Yes, 5% is fine. [QA]' });
      s.ck(r.s === 200, 'admin replies in the loop', r);
      lp = await api('part', 'GET', '/api/loop?convId=' + s.conv + '&slug=' + s.slug);
      s.ck(lp.s === 200 && (lp.j.messages || []).length === 2 && lp.j.loop.unreadPartner >= 1, 'partner sees admin reply as unread', lp.j.loop);
      r = await api('part', 'PATCH', '/api/loop', { convId: s.conv, slug: s.slug, action: 'mark_read' });
      s.ck(r.s === 200 && r.j.loop.unreadPartner === 0, 'partner marks loop read', r);
      r = await say(s, 'admin', 'Hello from The Bearing. We are helping the property with your request.');
      s.ck(r.s === 200, 'admin posts in the guest conversation', r);
      const c = await conv(s, 'cust');
      s.ck(lastMsg(c).role === 'admin', 'guest sees the admin message', types(c));
      s.ck(!(c.j.messages || []).some(m => /discount|5% is fine/.test(m.text || '')), 'private loop notes never appear in the guest conversation', types(c));
      s.ck(!c.j.conversation.loopSummary, 'guest conversation payload carries no loop data', c.j.conversation.loopSummary);
      r = await api('admin', 'PATCH', '/api/loop', { convId: s.conv, action: 'resolve' });
      s.ck(r.s === 200 && r.j.loop.active === false, 'admin resolves the loop', r);
      r = await offer(s, { body: { total_amount: 7980 } }); s.ck(r.s === 200, 'offer sent after loop', r);
      const i = await intent(s); s.ck(okIntent(i), 'guest accepts after loop', i);
    },
    async function cancelEarly(s, o) {
      await enquire(s, o);
      let r = await cancel(s); s.ck(r.s === 200, 'guest cancels a fresh enquiry', r);
      let b = await booking(s); s.ck(b.status === 'cancelled', 'booking cancelled', b.status);
      r = await say(s, 'cust', 'Actually, one more question'); s.ck(r.s === 409, 'messages blocked on a cancelled (archived) conversation', r);
      r = await say(s, 'part', 'Sorry to see you go'); s.ck(r.s === 409, 'partner also blocked on archived conversation', r);
      r = await offer(s); s.ck(r.s >= 400, 'partner cannot send an offer on a cancelled booking', { s: r.s, st: r.j.offer && r.j.offer.status });
      b = await booking(s); s.ck(b.status === 'cancelled', 'cancelled booking stays cancelled', b.status);
      r = await cancel(s); s.ck(r.s === 400, 'cancelling twice is rejected cleanly', r);
      const g = await api('cust', 'GET', '/api/booking?email=' + encodeURIComponent(Q.CUST.email));
      const row = (g.j.bookings || []).find(x => x.ref === s.ref); s.ck(row && row.status === 'cancelled', 'guest list shows it as cancelled', row && row.status);
    }
  ];
  const flowNames = ['enquire and chat', 'revise, offer, accept', 'offer declined then re-offer accepted', 'change request, superseding offer, decline, cancel', 'partner loops in admin, then offer accepted', 'guest cancels early'];
  A.PROPS.forEach((p, i) => {
    const f = i % 6; const id = 'A' + String(i + 1).padStart(2, '0');
    add(id, p.n + ': ' + flowNames[f], s => flows[f](s, { slug: p.s, loud: false, guests: String(1 + (i % 5)), cabin: p.rooms.length ? p.rooms[i % p.rooms.length] : '' }));
  });

  // ---- B: offer mechanics ----
  add('B01', 'draft offer stays private until sent', async s => {
    await enquire(s, { slug: 'aqua-nera' });
    const r = await offer(s, { body: { sendImmediately: false } }); s.ck(r.s === 200 && r.j.offer.status === 'draft', 'draft created', r);
    const b = await booking(s); s.ck(b.status === 'enquiry' && !b.active_offer_id, 'draft does not change booking state', [b.status, b.active_offer_id]);
    const c = await conv(s, 'cust'); s.ck(!(c.j.messages || []).some(m => m.type === 'offer_card'), 'no offer card for a draft', types(c));
    const g = await getOffer(s.offer, 'cust'); s.ck(g.s === 403 || !(g.j.data), 'guest cannot read a draft offer', { s: g.s, st: g.j.data && g.j.data.status });
    const i = await intent(s); s.ck(i.s >= 400, 'draft cannot be paid', i);
  });
  add('B02', 'editing a draft recalculates the deposit', async s => {
    await enquire(s, { slug: 'grace-galapagos' });
    await offer(s, { body: { sendImmediately: false, total_amount: 10000 } });
    const r = await offerAct('part', s.offer, 'edit-draft', { total_amount: 15000, room: 'Changed Room', inclusions: ['A', '', '  B  '] });
    s.ck(r.s === 200 && r.j.offer.total_amount === 15000, 'draft edited', r);
    s.ck(r.j.offer && r.j.offer.deposit_amount === 15000 * s.p.c / 100, 'deposit recalculated', r.j.offer && r.j.offer.deposit_amount);
    s.ck(r.j.offer && r.j.offer.inclusions.length === 2 && r.j.offer.inclusions[1] === 'B', 'blank inclusions dropped and trimmed', r.j.offer && r.j.offer.inclusions);
    const r2 = await offerAct('part', s.offer, 'edit-draft', { total_amount: '12000' });
    s.ck(r2.s >= 400 || (r2.j.offer && r2.j.offer.deposit_amount === 12000 * s.p.c / 100), 'string total either rejected or deposit kept in sync', r2.j.offer && [r2.j.offer.total_amount, r2.j.offer.deposit_amount]);
    const r3 = await offerAct('part', s.offer, 'edit-draft', { total_amount: -5 });
    s.ck(r3.s >= 400, 'negative total rejected when editing a draft', r3.j.offer && [r3.j.offer.total_amount, r3.j.offer.deposit_amount]);
  });
  add('B03', 'sending a draft posts one card; second send rejected', async s => {
    await enquire(s, { slug: 'zambezi-queen' });
    await offer(s, { body: { sendImmediately: false } });
    let r = await offerAct('part', s.offer, 'send'); s.ck(r.s === 200 && r.j.offer.status === 'sent', 'draft sent', r);
    r = await offerAct('part', s.offer, 'send'); s.ck(r.s === 400, 'second send rejected', r);
    const c = await conv(s, 'cust'); s.ck((c.j.messages || []).filter(m => m.type === 'offer_card').length === 1, 'one offer card only', types(c));
    const b = await booking(s); s.ck(b.status === 'offer_sent', 'booking offer_sent', b.status);
  });
  add('B04', 'partner withdraws a sent offer', async s => {
    await enquire(s, { slug: 'aqua-blu' }); await offer(s);
    const r = await offerAct('part', s.offer, 'withdraw'); s.ck(r.s === 200 && r.j.offer.status === 'withdrawn', 'offer withdrawn', r);
    const b = await booking(s);
    s.ck(!b.active_offer_id, 'booking has no active offer after withdraw', b.active_offer_id);
    s.ck(b.status === 'enquiry', 'booking returns to enquiry after withdraw', b.status);
    const i = await intent(s); s.ck(i.s >= 400, 'withdrawn offer cannot be paid', i);
    const c = await conv(s, 'cust');
    s.ck((c.j.messages || []).some(m => /withdr/i.test((m.noticeTitle || '') + (m.text || ''))), 'guest is told in the conversation that the offer was withdrawn', types(c));
    const r2 = await offer(s); s.ck(r2.s === 200, 'new offer possible after withdraw', r2);
    const u = await say(s, 'cust', 'new dates please', { updateEnquiry: { arrival: '2027-09-01', departure: '2027-09-05', guests: '2', cabin: '', notes: '' } }); s.ck(u.s === 200, 'guest can still message', u);
  });
  add('B05', 'second offer without superseding leaves two live offers', async s => {
    await enquire(s, { slug: 'secret-atlas-svalbard' });
    await offer(s, { body: { total_amount: 5000 } }); const o1 = s.offer;
    const r = await offer(s, { body: { total_amount: 9000 } }); s.ck(r.s === 200, 'second offer sent', r);
    const g1 = await getOffer(o1); s.ck(g1.j.data.status !== 'sent', 'first offer no longer live once a second is sent', g1.j.data.status);
    const i1 = await intent(s, o1); s.ck(i1.s >= 400, 'guest cannot pay the older, cheaper offer', { s: i1.s });
    const b = await booking(s); s.ck(b.active_offer_id === s.offer, 'booking points to newest offer', b.active_offer_id);
  });
  add('B06', 'expired offers', async s => {
    await enquire(s, { slug: 'fogo-island-inn' });
    const past = new Date(Date.now() - 86400000).toISOString();
    const r = await offer(s, { body: { valid_until: past } });
    s.ck(r.s >= 400, 'offer with an expiry in the past is rejected at creation', { s: r.s, vu: r.j.offer && r.j.offer.valid_until });
    if (r.s === 200) { const i = await intent(s); s.ck(i.s === 400 && /expired/.test(i.j.error || ''), 'expired offer cannot be paid', i);
      const b = await booking(s); s.note('booking status with expired active offer: ' + b.status);
      const d = await decline(s); s.ck(d.s === 200, 'guest can still decline an expired offer', d); }
  });
  add('B07', 'invalid offer totals rejected', async s => {
    await enquire(s, { slug: 'deplar-farm' });
    for (const v of [0, -100, 'abc', null]) { const r = await offer(s, { body: { total_amount: v } }); s.ck(r.s === 400, 'total ' + JSON.stringify(v) + ' rejected', r); }
    const r = await offer(s, { body: { total_amount: 1e12 } }); s.ck(r.s >= 400, 'absurd total (1 trillion) rejected', { s: r.s });
    const r2 = await offer(s, { body: { total_amount: 0.5, supersedes: s.offer } }); s.ck(r2.s >= 400, 'total below Stripe minimum deposit rejected at creation', { s: r2.s, dep: r2.j.offer && r2.j.offer.deposit_amount });
  });
  add('B08', 'offer must match the booking property', async s => {
    await enquire(s, { slug: 'nihi-sumba' });
    const r = await offer(s, { body: { propertySlug: 'the-newt', propertyName: 'The Newt' } });
    s.ck(r.s >= 400, 'offer for a different property than the booking is rejected', { s: r.s });
    const r2 = await api('part', 'POST', '/api/offer', { bookingId: 'TB-2026-0000', propertySlug: s.slug, total_amount: 100 }); s.ck(r2.s === 404, 'offer on unknown booking 404', r2);
    const r3 = await api('part', 'POST', '/api/offer', { bookingId: s.ref, propertySlug: 'no-such-place', total_amount: 100 }); s.ck(r3.s === 404, 'offer on unknown property 404', r3);
  });
  add('B09', 'no new offer on a confirmed booking', async s => {
    await enquire(s, { slug: 'three-camel-lodge' }); await offer(s); await simConfirm(s);
    const r = await offer(s, { body: { total_amount: 100 } });
    s.ck(r.s >= 400, 'new offer on a confirmed, paid booking is rejected', { s: r.s });
    const b = await booking(s); s.ck(b.status === 'confirmed', 'confirmed booking keeps its status', b.status);
  });
  add('B10', 'decline needs the right guest', async s => {
    await enquire(s, { slug: 'dar-ahlam' }); await offer(s);
    let r = await decline(s, null, { email: 'admin@thebearing.io', as: 'cust' }); s.ck(r.s === 403, 'decline with someone else\'s email refused', r);
    r = await decline(s, null, { as: null }); s.ck(r.s === 401 || r.s === 403, 'decline without signing in refused', { s: r.s }, 'sec');
    r = await decline(s, null, { as: 'part' }); s.ck(r.s === 401 || r.s === 403, 'partner cannot decline on the guest\'s behalf', { s: r.s }, 'sec');
    r = await decline(s); s.ck(r.s === 200 || r.s === 400, 'guest decline', r);
    r = await decline(s); s.ck(r.s === 400, 'declining twice rejected', r);
  });
  add('B11', 'decline reason handling', async s => {
    await enquire(s, { slug: 'borgo-santo-pietro' }); await offer(s);
    const reason = '<img src=x onerror=alert(1)> ' + 'x'.repeat(700);
    const r = await decline(s, null, { reason }); s.ck(r.s === 200 && r.j.offer.declined_reason.length === 500, 'long reason truncated to 500', r.j.offer && r.j.offer.declined_reason.length);
    const c = await conv(s, 'part'); const m = (c.j.messages || []).find(x => x.type === 'offer_declined'); s.note('declined msg text starts: ' + (m && m.text.slice(0, 70)));
    const r2 = await decline(s, null, { reason: '' }); s.ck(r2.s === 400, 'already declined', r2);
  });
  add('B12', 'accept needs the right guest', async s => {
    await enquire(s, { slug: 'the-newt' }); await offer(s);
    let r = await intent(s, null, { email: 'admin@thebearing.io' }); s.ck(r.s === 403, 'pay with wrong email refused', r);
    r = await intent(s, null, { as: null }); s.ck(r.s === 401 || r.s === 403, 'pay without signing in refused', { s: r.s }, 'sec');
    r = await intent(s); s.ck(okIntent(r), 'guest accept ok', r); const k1 = r.j.paymentIntentId || r.j.id || r.j.clientSecret;
    r = await intent(s); s.ck(okIntent(r), 'accepting twice does not error', r); const k2 = r.j.paymentIntentId || r.j.id || r.j.clientSecret;
    s.ck(String(k1).slice(0, 27) === String(k2).slice(0, 27), 'second accept reuses the same payment intent (no duplicates)', [String(k1).slice(0, 12), String(k2).slice(0, 12)]);
    const d = await decline(s); s.note('decline after starting payment: ' + d.s);
  });
  add('B13', 'deposit rounding', async s => {
    await enquire(s, { slug: 'islas-secas' });
    const r = await offer(s, { body: { total_amount: 3333.33 } });
    s.ck(r.s === 200 && r.j.offer.deposit_amount === Math.round(3333.33 * s.p.c) / 100, 'deposit rounds to cents', r.j.offer && r.j.offer.deposit_amount);
    await enquireless();
    async function enquireless() { const r2 = await offer(s, { body: { total_amount: 19999.99, supersedes: s.offer } }); s.ck(r2.s === 200 && Number.isInteger(Math.round(r2.j.offer.deposit_amount * 100)), 'second rounding ok', r2.j.offer && r2.j.offer.deposit_amount); }
    const i = await intent(s); s.ck(okIntent(i), 'intent on rounded deposit', i);
  });
  add('B14', '15% vs 20% commission deposits', async s => {
    await enquire(s, { slug: 'gypsy-by-mekong-kingdoms' });
    const r = await offer(s, { body: { total_amount: 10000 } }); s.ck(r.j.offer && r.j.offer.deposit_amount === 1500, '15% property deposit', r.j.offer && r.j.offer.deposit_amount);
    const s2 = A.S(s.id, s.name); await enquire(s2, { slug: 'villa-astor' });
    const r2 = await offer(s2, { body: { total_amount: 10000 } }); s.ck(r2.j.offer && r2.j.offer.deposit_amount === 2000, '20% property deposit', r2.j.offer && r2.j.offer.deposit_amount);
    s2.fails.forEach(f => s.fails.push(f));
  });
  add('B15', 'offer creation requires a partner or admin', async s => {
    await enquire(s, { slug: 'villa-cetinale' });
    let r = await offer(s, { as: null, body: { total_amount: 1 } }); s.ck(r.s === 401 || r.s === 403, 'anonymous visitor cannot create an offer', { s: r.s }, 'sec');
    r = await offer(s, { as: 'cust', body: { total_amount: 1 } }); s.ck(r.s === 401 || r.s === 403, 'guest cannot write their own offer at their own price', { s: r.s }, 'sec');
    const b = await booking(s); s.note('booking after: ' + b.status + ' active=' + b.active_offer_id);
  });
  add('B16', 'offer send/withdraw require a partner or admin', async s => {
    await enquire(s, { slug: 'eilean-shona-house' }); await offer(s, { body: { sendImmediately: false } });
    let r = await offerAct('cust', s.offer, 'send'); s.ck(r.s === 401 || r.s === 403, 'guest cannot send a draft offer', { s: r.s }, 'sec');
    if (r.s !== 200) await offerAct('part', s.offer, 'send');
    r = await offerAct(null, s.offer, 'withdraw'); s.ck(r.s === 401 || r.s === 403, 'anonymous visitor cannot withdraw an offer', { s: r.s }, 'sec');
  });
  add('B17', 'offer for exclusive-use villa (no room)', async s => {
    await enquire(s, { slug: 'fleming-villa-goldeneye', cabin: '', guests: '8' });
    const r = await offer(s, { body: { room: '', guests: 8, pricing_mode: 'per_night', nightly_rate: 9500, total_amount: 47500 } });
    s.ck(r.s === 200 && r.j.offer.pricing_mode === 'per_night', 'per-night offer for a villa', r);
    const c = await conv(s, 'cust'); const card = (c.j.messages || []).find(m => m.type === 'offer_card'); s.ck(card && card.offerSummary.total_amount === 47500 && card.offerSummary.guests === 8, 'offer card carries totals and party', card && card.offerSummary);
    const i = await intent(s); s.ck(okIntent(i), 'villa offer accepted', i);
  });
  add('B18', 'offer changes room and dates vs request', async s => {
    await enquire(s, { slug: 'hebridean-princess' });
    const nd = dates(7);
    const r = await offer(s, { body: { arrival: nd.arrival, departure: nd.departure, nights: 7, room: 'Isle of Arran', total_amount: 14000 } });
    s.ck(r.s === 200, 'offer with alternative dates and cabin', r);
    const b = await booking(s); s.ck(b.arrival === nd.arrival && b.room === 'Isle of Arran', 'booking shows offered dates/cabin', [b.arrival, b.room]);
    s.ck(b.enquiry_snapshot && b.enquiry_snapshot.arrival === s.d.arrival && b.enquiry_snapshot.cabin === s.enq.cabin, 'what the guest originally asked for is kept', b.enquiry_snapshot);
    s.ck(r.j.offer.enquiry_cabin === s.enq.cabin, 'offer records the originally requested cabin', r.j.offer.enquiry_cabin);
    const d = await decline(s); const b2 = await booking(s);
    s.ck(b2.arrival === s.d.arrival, 'after declining, booking returns to the guest\'s requested dates', [b2.arrival, s.d.arrival]);
  });
  add('B19', 'offers listed per booking', async s => {
    await enquire(s, { slug: 'rosewood-little-dix-bay' });
    await offer(s, { body: { sendImmediately: false } }); await offer(s); await offer(s, { body: { supersedes: s.offer } });
    const a = await api('admin', 'GET', '/api/offer?bookingId=' + s.ref); s.ck(a.s === 200 && a.j.offers.length === 3, 'admin sees all 3 offers', a.j.offers && a.j.offers.map(o => o.status));
    const g = await api('cust', 'GET', '/api/offer?bookingId=' + s.ref); s.ck(g.s === 200, 'guest can list offers', g.s);
    s.ck(g.s !== 200 || !(g.j.offers || []).some(o => o.status === 'draft'), 'guest listing hides drafts', (g.j.offers || []).map(o => o.status));
    const n = await api(null, 'GET', '/api/offer?bookingId=' + s.ref); s.ck(n.s === 403, 'anonymous cannot list offers', n.s);
  });
  add('B20', 'guest cancels while an offer is live', async s => {
    await enquire(s, { slug: 'ani-anguilla' }); await offer(s);
    const r = await cancel(s); s.ck(r.s === 200, 'cancel at offer stage', r);
    const g = await getOffer(s.offer); s.ck(g.j.data.status === 'withdrawn', 'live offer withdrawn by the cancel', g.j.data.status);
    const i = await intent(s); s.ck(i.s >= 400, 'cannot pay after cancelling', i);
    const c = await conv(s, 'part'); s.ck(c.j.conversation.status === 'archived', 'partner sees conversation archived', c.j.conversation.status);
    s.ck((c.j.messages || []).some(m => /cancel/i.test((m.type || '') + (m.text || ''))), 'partner is told in the conversation that the guest cancelled', types(c));
  });

  window.QA_L1 = L;
})();
'h2 ok ' + window.QA_L1.length;
