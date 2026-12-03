(function () {
  const A = window.QA, Q = A.Q;
  const { api, enquire, conv, booking, say, offer, getOffer, offerAct, decline, intent, cancel, simConfirm, okIntent, dates } = A;
  const L = [];
  const add = (id, name, fn) => L.push([id, name, fn]);
  const types = c => (c.j.messages || []).map(m => m.type || m.role);
  const OTHER = { id: 'qa_other_guest', email: 'admin@thebearing.io' };
  const denied = r => r.s === 401 || r.s === 403;

  // ---- C: chat mechanics ----
  add('C01', 'empty and whitespace messages', async s => {
    await enquire(s, { slug: 'nour-el-nil-x' });
    let r = await say(s, 'cust', ''); s.ck(r.s === 400, 'empty message rejected', r);
    r = await say(s, 'cust', '   \n  '); s.ck(r.s === 400, 'whitespace-only message rejected', { s: r.s });
    r = await api('cust', 'POST', '/api/conversation', { action: 'message', id: s.conv, role: 'guest' }); s.ck(r.s === 400, 'missing text rejected', r);
  });
  add('C02', 'very long message', async s => {
    await enquire(s, { slug: 'family-hotel-sonnwies' });
    const big = 'Long question. '.repeat(700);
    const r = await say(s, 'cust', big); s.ck(r.s === 200 || r.s === 400, 'long message handled without a server error', { s: r.s });
    const huge = 'x'.repeat(300000);
    const r2 = await say(s, 'cust', huge); s.ck(r2.s === 400 || r2.s === 413, '300 KB message rejected with a size limit', { s: r2.s });
    const c = await conv(s, 'cust'); s.ck(c.s === 200, 'conversation still loads', c.s); s.note('messages now: ' + (c.j.messages || []).length);
  });
  add('C03', 'unicode, emoji and right-to-left text', async s => {
    await enquire(s, { slug: 'dar-ahlam' });
    const t = 'مرحبا 👋🏽 こんにちは — “quotes” & <tags> é ñ 𝒳 ‮test';
    const r = await say(s, 'cust', t); s.ck(r.s === 200, 'accepted', r);
    const c = await conv(s, 'part'); const m = c.j.messages[c.j.messages.length - 1]; s.ck(m.text === t, 'text round-trips exactly', m.text);
    s.ck(c.j.conversation.lastMessagePreview === t.substring(0, 100), 'preview intact', c.j.conversation.lastMessagePreview);
  });
  add('C04', 'HTML / script in messages and names', async s => {
    await enquire(s, { slug: 'the-newt', notes: '<script>window.__xss=1</script>' });
    const t = '<img src=x onerror="window.__xss=2"><script>window.__xss=3</script><b>bold</b>';
    const r = await api('cust', 'POST', '/api/conversation', { action: 'message', id: s.conv, role: 'guest', text: t, senderName: '<i onmouseover=window.__xss=4>QA</i>' });
    s.ck(r.s === 200, 'stored', r); s.note('XSS-PROBE conv ' + s.conv + ' — check rendering in all three portals');
    Q.xssConv = s.conv; Q.xssRef = s.ref; Q.xssSlug = s.slug;
  });
  add('C05', 'five guest messages sent at the same moment', async s => {
    await enquire(s, { slug: 'aqua-nera', noFirst: true });
    const rs = await Promise.all([1, 2, 3, 4, 5].map(i => say(s, 'cust', 'burst ' + i)));
    s.ck(rs.every(r => r.s === 200), 'all five accepted', rs.map(r => r.s));
    await A.sleep(1500);
    const c = await conv(s, 'cust'); const got = (c.j.messages || []).filter(m => /^burst/.test(m.text)).length;
    s.ck(got === 5, 'all five messages are kept (none lost)', got + ' of 5 kept');
    const ids = (c.j.messages || []).map(m => m.id); s.ck(new Set(ids).size === ids.length, 'message ids unique', ids);
    s.ck(c.j.conversation.unreadAdmin === 5, 'unread counter matches', c.j.conversation.unreadAdmin);
  });
  add('C06', 'guest and partner reply at the same moment', async s => {
    await enquire(s, { slug: 'aqua-blu' });
    const rs = await Promise.all([say(s, 'cust', 'guest simultaneous'), say(s, 'part', 'partner simultaneous')]);
    s.ck(rs.every(r => r.s === 200), 'both accepted', rs.map(r => r.s));
    await A.sleep(1500);
    const c = await conv(s); const n = (c.j.messages || []).filter(m => /simultaneous/.test(m.text)).length;
    s.ck(n === 2, 'both messages kept', n + ' of 2 kept');
  });
  add('C07', 'offer sent while guest is typing', async s => {
    await enquire(s, { slug: 'zambezi-queen' });
    const rs = await Promise.all([say(s, 'cust', 'typing while offer arrives'), offer(s)]);
    await A.sleep(1500);
    const c = await conv(s); const hasMsg = (c.j.messages || []).some(m => /typing while/.test(m.text)); const hasCard = (c.j.messages || []).some(m => m.type === 'offer_card');
    s.ck(hasMsg && hasCard, 'both the guest message and the offer card survive', { hasMsg, hasCard });
  });
  add('C08', 'reactions', async s => {
    await enquire(s, { slug: 'grace-galapagos' });
    const c = await conv(s); const mid = c.j.messages[0].id;
    let r = await api('part', 'POST', '/api/conversation', { action: 'reaction', id: s.conv, messageId: mid, emoji: '👍', role: 'partner', userId: Q.PART.id });
    s.ck(r.s === 200 && r.j.reactions['👍'].length === 1, 'reaction added', r);
    r = await api('cust', 'POST', '/api/conversation', { action: 'reaction', id: s.conv, messageId: mid, emoji: '👍', role: 'guest', userId: Q.CUST.id });
    s.ck(r.s === 200 && r.j.reactions['👍'].length === 2, 'second person reacts', r);
    r = await api('part', 'POST', '/api/conversation', { action: 'reaction', id: s.conv, messageId: mid, emoji: '👍', role: 'partner', userId: Q.PART.id });
    s.ck(r.s === 200 && r.j.reactions['👍'].length === 1, 'reaction toggles off', r);
    r = await api('cust', 'POST', '/api/conversation', { action: 'reaction', id: s.conv, messageId: 'msg_nope', emoji: '👍' }); s.ck(r.s === 404, 'unknown message 404', r);
    r = await api(null, 'POST', '/api/conversation', { action: 'reaction', id: s.conv, messageId: mid, emoji: '💩', userId: 'stranger' }); s.ck(denied(r), 'anonymous reaction refused', { s: r.s }, 'sec');
  });
  add('C09', 'read receipts and unread counters across roles', async s => {
    await enquire(s, { slug: 'secret-atlas-svalbard' });
    const before = (await api('part', 'GET', '/api/unread-count?role=partner&slug=' + s.slug)).j.unread;
    await say(s, 'cust', 'second'); await say(s, 'cust', 'third');
    let c = await conv(s); s.ck(c.j.conversation.unreadAdmin >= 3, 'three unread for property side', c.j.conversation.unreadAdmin);
    let r = await api('part', 'PATCH', '/api/conversation', { id: s.conv, markReadFor: 'admin' }); s.ck(r.s === 200, 'partner marks read', r);
    c = await conv(s); s.ck(c.j.conversation.unreadAdmin === 0, 'unread cleared', c.j.conversation.unreadAdmin);
    const ua = await api('admin', 'GET', '/api/unread-count?role=admin'); s.note('partner opening the thread also clears the admin unread (shared counter): admin badge=' + ua.j.unread);
    await say(s, 'part', 'reply'); c = await conv(s, 'cust');
    s.ck(c.j.messages.filter(m => m.role === 'guest').every(m => m.readAt), 'guest messages show as read once the property has opened them', c.j.messages.filter(m => m.role === 'guest').map(m => !!m.readAt));
    r = await api(null, 'PATCH', '/api/conversation', { id: s.conv, markReadFor: 'guest' }); s.ck(denied(r), 'anonymous cannot mark a thread read', { s: r.s }, 'sec');
  });
  add('C10', 'guest unread badge follows partner and admin messages', async s => {
    await enquire(s, { slug: 'kudanil-explorer', cabin: '' });
    const u0 = (await api('cust', 'GET', '/api/unread-count?role=guest&guestId=' + Q.CUST.id)).j.unread;
    await say(s, 'part', 'one'); await say(s, 'admin', 'two');
    const u1 = (await api('cust', 'GET', '/api/unread-count?role=guest&guestId=' + Q.CUST.id)).j.unread;
    s.ck(u1 >= u0 + 1, 'badge rises', [u0, u1]);
    await api('cust', 'PATCH', '/api/conversation', { id: s.conv, markReadFor: 'guest' });
    const u2 = (await api('cust', 'GET', '/api/unread-count?role=guest&guestId=' + Q.CUST.id)).j.unread;
    s.ck(u2 === u0, 'badge returns to previous value after reading', [u0, u1, u2]);
    const anon = await api(null, 'GET', '/api/unread-count?role=guest&guestId=' + Q.CUST.id); s.note('anonymous can read a guest unread count: ' + anon.s + ' ' + JSON.stringify(anon.j));
  });
  add('C11', 'guest cannot pose as the property or The Bearing', async s => {
    await enquire(s, { slug: 'tusitiri-dhow', cabin: '' });
    let r = await api('cust', 'POST', '/api/conversation', { action: 'message', id: s.conv, role: 'partner', text: 'We confirm a free upgrade (posted by guest posing as partner)', senderName: 'Tusitiri Dhow' });
    s.ck(denied(r), 'signed-in guest posting as the property is refused', { s: r.s }, 'sec');
    r = await api('cust', 'POST', '/api/conversation', { action: 'message', id: s.conv, role: 'admin', text: 'posing as admin', senderName: 'The Bearing' });
    s.ck(denied(r), 'signed-in guest posting as The Bearing is refused', { s: r.s }, 'sec');
  });
  add('C12', 'anonymous visitor cannot post into a conversation', async s => {
    await enquire(s, { slug: 'fogo-island-inn' });
    let r = await api(null, 'POST', '/api/conversation', { action: 'message', id: s.conv, role: 'admin', text: 'anonymous posing as admin', senderName: 'The Bearing' });
    s.ck(denied(r), 'anonymous post as admin refused', { s: r.s }, 'sec');
    r = await api(null, 'POST', '/api/conversation', { action: 'message', id: s.conv, role: 'guest', text: 'anonymous posing as guest' });
    s.ck(denied(r), 'anonymous post as guest refused', { s: r.s }, 'sec');
    r = await api('cust', 'POST', '/api/conversation', { action: 'message', id: 'conv_0_none', role: 'guest', text: 'x' }); s.ck(r.s === 404, 'unknown conversation 404', r);
  });
  add('C13', 'guest cannot read or write another guest\'s conversation', async s => {
    await enquire(s, { slug: 'deplar-farm', guest: OTHER, as: 'admin', noFirst: true });
    let r = await conv(s, 'cust'); s.ck(denied(r), 'other guest cannot read it', { s: r.s }, 'sec');
    r = await say(s, 'cust', 'intruding'); s.ck(denied(r), 'other guest cannot post in it', { s: r.s }, 'sec');
    const b = await api('cust', 'GET', '/api/booking?ref=' + s.ref); s.ck(denied(b) , 'other guest cannot read its booking', { s: b.s }, 'sec');
    const c = await cancel(s); s.ck(denied(c), 'other guest cannot cancel it', { s: c.s }, 'sec');
    const c2 = await api('cust', 'PATCH', '/api/booking', { ref: s.ref, action: 'cancel-enquiry', requesterEmail: OTHER.email });
    s.ck(denied(c2), 'other guest cannot cancel it by typing the owner\'s email', { s: c2.s }, 'sec');
  });
  add('C14', 'notification mute toggles', async s => {
    await enquire(s, { slug: 'nihi-sumba' });
    let r = await api('cust', 'POST', '/api/notify-toggle', { id: s.conv, role: 'guest', enabled: true }); s.ck(r.s === 200 && r.j.notifyGuest === true, 'guest unmute', r);
    r = await api('cust', 'POST', '/api/notify-toggle', { id: s.conv, role: 'guest' }); s.ck(r.s === 200 && r.j.notifyGuest === false, 'toggle flips', r);
    r = await api('cust', 'POST', '/api/notify-toggle', { id: s.conv, role: 'partner', enabled: false }); s.ck(denied(r), 'guest cannot change the property\'s notification setting', { s: r.s }, 'sec');
    r = await api('part', 'POST', '/api/partner-notif', { convId: s.conv, slug: s.slug, eventMute: { guest_reply: false } }); s.note('partner per-event mute: ' + r.s + ' ' + JSON.stringify(r.j).slice(0, 120));
    r = await api('cust', 'POST', '/api/notify-toggle', { id: s.conv, role: 'owner' }); s.ck(r.s === 400, 'bad role rejected', r);
  });
  add('C15', 'presence and typing indicators', async s => {
    await enquire(s, { slug: 'three-camel-lodge' });
    let r = await api('cust', 'POST', '/api/presence', { role: 'guest', guestId: Q.CUST.id, convId: s.conv }); s.ck(r.s === 200, 'guest presence ping', r);
    r = await api('part', 'POST', '/api/presence', { role: 'partner', slug: s.slug }); s.ck(r.s === 200, 'partner presence ping', r);
    r = await api('cust', 'GET', '/api/presence?role=partner&slug=' + s.slug); s.ck(r.s === 200, 'guest can see property presence', r); s.note('presence: ' + JSON.stringify(r.j).slice(0, 150));
  });

  // ---- D: revisions ----
  const rev = (d, g, cabin, notes) => ({ updateEnquiry: { arrival: d.arrival, departure: d.departure, guests: g, cabin: cabin, notes: notes || '' } });
  add('D01', 'revise guests and room only', async s => {
    await enquire(s, { slug: 'borgo-santo-pietro' });
    const r = await say(s, 'cust', 'We are now 4 and want a different room', { updateEnquiry: { arrival: '', departure: '', guests: '4', cabin: s.p.rooms[3], notes: '' } });
    s.ck(r.s === 200, 'ok', r); const b = await booking(s);
    s.ck(b.arrival === s.d.arrival && b.departure === s.d.departure, 'dates preserved when left blank', [b.arrival, b.departure]);
    s.ck(String(b.guests) === '4' && b.room === s.p.rooms[3], 'guests and room updated', [b.guests, b.room]);
    const c = await conv(s, 'part'); s.ck(c.j.conversation.enquiry.cabin === s.p.rooms[3], 'partner panel shows the new room', c.j.conversation.enquiry);
  });
  add('D02', 'three revisions in a row', async s => {
    await enquire(s, { slug: 'islas-secas' }); let d;
    for (let i = 0; i < 3; i++) { d = dates(3 + i); await say(s, 'cust', 'revision ' + i, rev(d, String(2 + i), s.enq.cabin)); }
    const b = await booking(s); s.ck(b.arrival === d.arrival && String(b.guests) === '4', 'last revision wins', [b.arrival, b.guests]);
    s.ck(b.enquiry_snapshot.arrival === s.d.arrival, 'original snapshot unchanged', b.enquiry_snapshot);
    s.ck(b.status === 'enquiry', 'still an enquiry', b.status);
  });
  add('D03', 'revision while offer is live, then decline applies it', async s => {
    await enquire(s, { slug: 'villa-la-cassinella', cabin: '' }); await offer(s);
    const d = dates(6); await say(s, 'cust', 'different week please', rev(d, '6', ''));
    let b = await booking(s); s.ck(b.pendingChangeRequest && b.pendingChangeRequest.previousValues.arrival === s.d.arrival, 'change request keeps previous values', b.pendingChangeRequest);
    const r = await decline(s, null, { reason: 'dates changed' }); s.ck(r.s === 200, 'declined', r);
    b = await booking(s); s.ck(b.arrival === d.arrival && String(b.guests) === '6' && !b.pendingChangeRequest, 'change request applied to booking on decline', [b.arrival, b.guests, !!b.pendingChangeRequest]);
    const c = await conv(s); s.ck(c.j.conversation.enquiry.arrival === d.arrival, 'conversation enquiry panel also shows the new dates', c.j.conversation.enquiry);
  });
  add('D04', 'two change requests while offer is live', async s => {
    await enquire(s, { slug: 'ol-jogi', cabin: '' }); await offer(s);
    const d1 = dates(3), d2 = dates(8);
    await say(s, 'cust', 'change 1', rev(d1, '2', '')); await say(s, 'cust', 'change 2', rev(d2, '5', ''));
    const b = await booking(s); s.ck(b.pendingChangeRequest.arrival === d2.arrival, 'latest change request wins', b.pendingChangeRequest);
    s.ck(b.pendingChangeRequest.previousValues.arrival === s.d.arrival, 'previous values still the offered ones', b.pendingChangeRequest.previousValues);
    const w = await offerAct('part', s.offer, 'withdraw'); const b2 = await booking(s);
    s.ck(!b2.pendingChangeRequest || b2.arrival === d2.arrival, 'after partner withdraws, the pending change is applied or still visible', { pcr: !!b2.pendingChangeRequest, arr: b2.arrival, status: b2.status });
  });
  add('D05', 'revision on a confirmed booking is ignored but message kept', async s => {
    await enquire(s, { slug: 'calivigny-island', cabin: '' }); await offer(s); await simConfirm(s);
    const d = dates(2); const r = await say(s, 'cust', 'can we move dates after paying?', rev(d, '9', ''));
    s.ck(r.s === 200, 'message accepted', r); const b = await booking(s);
    s.ck(b.arrival === s.d.arrival && !b.pendingChangeRequest, 'confirmed booking untouched', [b.arrival, !!b.pendingChangeRequest]);
    const c = await conv(s, 'part'); s.ck(c.j.messages.some(m => /move dates/.test(m.text)), 'partner still receives the message', types(c));
  });
  add('D06', 'only the guest can revise the enquiry', async s => {
    await enquire(s, { slug: 'chateau-de-villette', cabin: '' });
    const d = dates(2); await say(s, 'part', 'partner trying to change dates', rev(d, '10', ''));
    const b = await booking(s); s.ck(b.arrival === s.d.arrival, 'partner message cannot rewrite the guest\'s request', b.arrival);
  });
  add('D07', 'impossible dates and party sizes', async s => {
    const mk = (enq) => api('cust', 'POST', '/api/conversation', { action: 'create', propertySlug: 'villa-astor', propertyName: 'Villa Astor', guestId: Q.CUST.id, guestEmail: Q.CUST.email, guestName: 'QA Test ' + s.id, enquiry: Object.assign({ cabin: '', notes: '[QA-' + s.id + ']' }, enq) });
    const keep = r => { if (r.j.id) { Q.created.convs.push(r.j.id); if (r.j.conversation.bookingRef) Q.created.refs.push(r.j.conversation.bookingRef); } };
    let r = await mk({ arrival: '2027-06-10', departure: '2027-06-03', guests: '2' }); keep(r); s.ck(r.s === 400, 'enquiry with departure before arrival is rejected', { s: r.s });
    r = await mk({ arrival: '2027-06-10', departure: '2027-06-13', guests: '0' }); keep(r); s.ck(r.s === 400, 'enquiry for zero guests is rejected', { s: r.s });
    r = await mk({ arrival: '2020-01-01', departure: '2020-01-05', guests: '2' }); keep(r); s.ck(r.s === 400, 'enquiry in the past is rejected', { s: r.s });
    r = await mk({ arrival: 'next tuesday', departure: '<b>soon</b>', guests: '2' }); keep(r); s.ck(r.s === 400, 'free-text dates are rejected', { s: r.s });
    await enquire(s, { slug: 'villa-astor', cabin: '', guests: '2 adults, 1 child' });
    r = await say(s, 'cust', 'past dates', rev({ arrival: '2020-01-01', departure: '2020-01-05' }, '-3', '')); s.ck(r.s === 400, 'revision to past dates / negative party rejected', { s: r.s });
    const b = await booking(s); s.ck(b.arrival === s.d.arrival, 'booking untouched by the rejected revision', b.arrival);
  });
  add('D08', 'enquiry with flexible (blank) dates', async s => {
    await enquire(s, { slug: 'eilean-shona-house', cabin: '', dates: { arrival: '', departure: '', nights: 0 } });
    const b = await booking(s); s.ck(b.status === 'enquiry' && b.arrival === '', 'blank-date enquiry accepted', [b.status, b.arrival]);
    const r = await offer(s, { body: { arrival: '2027-08-01', departure: '2027-08-08', nights: 7 } }); s.ck(r.s === 200, 'partner proposes dates in the offer', r);
    const c = await conv(s, 'cust'); s.ck(c.j.conversation.enquiry.arrival === '2027-08-01', 'conversation picks up offered dates', c.j.conversation.enquiry);
    const d = await decline(s); const b2 = await booking(s); s.note('after decline of proposed dates, booking arrival = "' + b2.arrival + '" (guest never asked for dates)');
  });
  add('D09', 'second enquiry for the same property', async s => {
    await enquire(s, { slug: 'villa-cetinale', cabin: '' });
    const first = { conv: s.conv, ref: s.ref };
    const s2 = A.S(s.id, s.name); await enquire(s2, { slug: 'villa-cetinale', cabin: '' });
    s.ck(s2.conv !== first.conv && s2.ref !== first.ref, 'API allows a second parallel enquiry (the page reuses the thread instead)', [first.conv, s2.conv]);
    const g = await api('cust', 'GET', '/api/conversation?guestId=' + Q.CUST.id); const n = (g.j.conversations || []).filter(c => c.propertySlug === 'villa-cetinale' && c.status === 'open').length;
    s.note('open villa-cetinale threads for this guest: ' + n);
  });
  add('D10', 'revision after decline reopens cleanly', async s => {
    await enquire(s, { slug: 'arijiju', cabin: '' }); await offer(s); await decline(s);
    const d = dates(5); const r = await say(s, 'cust', 'try these dates instead', rev(d, '2', ''));
    const b = await booking(s);
    s.ck(b.arrival === d.arrival && !b.pendingChangeRequest, 'after a decline, a revision updates the booking directly', { arr: b.arrival, want: d.arrival, pcr: !!b.pendingChangeRequest });
    const r2 = await offer(s); s.ck(r2.s === 200 && r2.j.offer.arrival === d.arrival, 'next offer picks up the revised dates', r2.j.offer && r2.j.offer.arrival);
  });

  // ---- E: admin involvement ----
  add('E01', 'admin joins the guest conversation directly', async s => {
    await enquire(s, { slug: 'rosewood-little-dix-bay' });
    const r = await say(s, 'admin', 'The Bearing here. Happy to help with flights.'); s.ck(r.s === 200, 'admin message', r);
    const c = await conv(s, 'cust'); const m = c.j.messages[c.j.messages.length - 1];
    s.ck(m.role === 'admin' && m.senderName === 'The Bearing', 'guest sees it labelled as The Bearing', [m.role, m.senderName]);
    s.ck(c.j.conversation.unreadGuest === 1, 'guest unread 1', c.j.conversation.unreadGuest);
    const cp = await conv(s, 'part'); s.ck(cp.j.messages.some(x => x.role === 'admin'), 'partner sees the admin message too', types(cp));
    const g = await say(s, 'cust', 'thanks both'); const ca = await conv(s, 'admin'); s.ck(ca.j.conversation.unreadAdmin >= 1, 'admin sees guest reply unread', ca.j.conversation.unreadAdmin);
  });
  add('E02', 'loop rules: who can start, read and resolve', async s => {
    await enquire(s, { slug: 'hebridean-princess' });
    let r = await api('admin', 'POST', '/api/loop', { convId: s.conv, text: 'admin starting' }); s.ck(r.s === 200, 'admin can open a private note to the property on a conversation', r);
    r = await api('part', 'POST', '/api/loop', { convId: s.conv, slug: s.slug, text: 'partner starting [QA]' }); s.ck(r.s === 200, 'partner starts loop', r);
    r = await api('part', 'PATCH', '/api/loop', { convId: s.conv, slug: s.slug, action: 'resolve' }); s.ck(r.s === 403, 'partner cannot resolve (admin only)', r);
    r = await api('cust', 'GET', '/api/loop?convId=' + s.conv); s.ck(denied(r), 'guest cannot read the private loop', { s: r.s }, 'sec');
    r = await api('cust', 'GET', '/api/loop?convId=' + s.conv + '&slug=' + s.slug); s.ck(denied(r), 'guest cannot read the private loop by adding the property slug', { s: r.s, n: (r.j.messages || []).length }, 'sec');
    r = await api(null, 'GET', '/api/loop?convId=' + s.conv + '&slug=' + s.slug); s.ck(denied(r), 'anonymous cannot read the private loop by adding the property slug', { s: r.s, n: (r.j.messages || []).length }, 'sec');
    r = await api(null, 'POST', '/api/loop', { convId: s.conv, slug: s.slug, text: 'anonymous writing into loop' }); s.ck(denied(r), 'anonymous cannot write into the private loop', { s: r.s }, 'sec');
    r = await api('part', 'GET', '/api/loop?convId=' + s.conv + '&slug=the-newt'); s.ck(r.s === 403, 'wrong property slug refused', r);
  });
  add('E03', 'loop reopens after being resolved', async s => {
    await enquire(s, { slug: 'grace-galapagos' });
    await api('part', 'POST', '/api/loop', { convId: s.conv, slug: s.slug, text: 'first question [QA]' });
    await api('admin', 'PATCH', '/api/loop', { convId: s.conv, action: 'resolve' });
    let r = await api('part', 'POST', '/api/loop', { convId: s.conv, slug: s.slug, text: 'follow-up [QA]' }); s.ck(r.s === 200, 'partner posts again', r);
    r = await api('admin', 'GET', '/api/loop?convId=' + s.conv); s.ck(r.j.loop.active === true && r.j.loop.unreadAdmin >= 1 && r.j.messages.length === 2, 'loop is active and unread again', r.j.loop);
    r = await api('admin', 'PATCH', '/api/loop', { convId: s.conv, action: 'mark_read' }); s.ck(r.s === 200 && r.j.loop.unreadAdmin === 0, 'admin marks read', r);
    r = await api('admin', 'POST', '/api/loop', { convId: s.conv, text: 'x'.repeat(6001) }); s.ck(r.s === 400, 'over-long loop message rejected', r);
    r = await api('admin', 'PATCH', '/api/loop', { convId: 'conv_none', action: 'resolve' }); s.ck(r.s === 404, 'unknown loop 404', r);
  });
  add('E04', 'admin archives and reopens a conversation', async s => {
    await enquire(s, { slug: 'zambezi-queen' });
    let r = await api('admin', 'PATCH', '/api/conversation', { id: s.conv, status: 'archived' }); s.ck(r.s === 200, 'archive', r);
    r = await say(s, 'cust', 'hello?'); s.ck(r.s === 409, 'guest blocked while archived', r);
    const b = await booking(s); s.note('booking status while conversation archived by admin: ' + b.status);
    const g = await api('cust', 'GET', '/api/booking?email=' + encodeURIComponent(Q.CUST.email)); const row = (g.j.bookings || []).find(x => x.ref === s.ref);
    s.ck(row && row.status !== 'enquiry', 'guest is not left with a live-looking enquiry they cannot message', row && row.status);
    r = await api('admin', 'PATCH', '/api/conversation', { id: s.conv, status: 'open' }); r = await say(s, 'cust', 'back'); s.ck(r.s === 200, 'guest can message after reopen', r);
    r = await api('cust', 'PATCH', '/api/conversation', { id: s.conv, status: 'archived' }); s.ck(denied(r), 'guest cannot archive the thread', { s: r.s }, 'sec');
    r = await api('admin', 'PATCH', '/api/conversation', { id: s.conv, status: 'banana' }); s.ck(r.s === 400, 'invalid status rejected', { s: r.s });
    await api('admin', 'PATCH', '/api/conversation', { id: s.conv, status: 'open' });
  });
  add('E05', 'admin cancels an enquiry for the guest', async s => {
    await enquire(s, { slug: 'aqua-nera' }); await offer(s);
    const r = await api('admin', 'PATCH', '/api/booking', { ref: s.ref, action: 'cancel-enquiry' }); s.ck(r.s === 200, 'admin cancel', r);
    const b = await booking(s); s.ck(b.status === 'cancelled' && b.cancelledBy === 'admin', 'cancelled by admin', [b.status, b.cancelledBy]);
    const c = await conv(s, 'cust'); s.ck(c.j.conversation.archivedReason === 'enquiry_cancelled_by_admin', 'reason recorded', c.j.conversation.archivedReason);
    s.ck(c.j.messages.some(m => /cancel/i.test((m.type || '') + (m.text || ''))), 'guest is told in the conversation that it was cancelled', types(c));
  });
  add('E06', 'admin manually confirms and un-confirms', async s => {
    await enquire(s, { slug: 'fogo-island-inn' }); await offer(s);
    let r = await api('admin', 'PATCH', '/api/booking', { ref: s.ref, status: 'confirmed', paymentStatus: 'deposit_paid', notes: 'paid by wire [QA]' }); s.ck(r.s === 200, 'manual confirm', r);
    let b = await booking(s, 'cust'); s.ck(b.status === 'confirmed', 'guest sees confirmed', b.status);
    s.ck(b.adminNotes === undefined, 'internal admin notes are not sent to the guest', b.adminNotes);
    const g = await getOffer(s.offer); s.ck(g.j.data.status === 'accepted', 'offer marked accepted when admin confirms manually', g.j.data.status);
    s.ck(!!b.confirmed_total_amount, 'confirmed totals copied onto the booking', b.confirmed_total_amount);
    const i = await intent(s); s.ck(i.s === 400, 'cannot pay again once confirmed', i);
    r = await api('admin', 'PATCH', '/api/booking', { ref: s.ref, status: 'nonsense' }); s.ck(r.s === 400, 'invalid status rejected', { s: r.s });
    await api('admin', 'PATCH', '/api/booking', { ref: s.ref, status: 'confirmed' });
  });
  add('E07', 'admin saved replies', async s => {
    let r = await api('admin', 'POST', '/api/saved-replies', { label: 'QA reply', text: 'Thanks for writing [QA]' }); s.ck(r.s === 200, 'create', r);
    r = await api('admin', 'GET', '/api/saved-replies'); const it = (r.j.replies || r.j || []).find ? (r.j.replies || []).find(x => x.label === 'QA reply') : null; s.ck(!!it, 'listed', JSON.stringify(r.j).slice(0, 120));
    if (it) { r = await api('admin', 'DELETE', '/api/saved-replies?id=' + it.id); s.ck(r.s === 200, 'delete', r); }
    r = await api('cust', 'POST', '/api/saved-replies', { label: 'x', text: 'y' }); s.ck(denied(r), 'guest cannot add saved replies', { s: r.s }, 'sec');
    r = await api(null, 'GET', '/api/saved-replies'); s.ck(denied(r), 'anonymous cannot read saved replies', { s: r.s }, 'sec');
  });
  add('E08', 'admin and partner see new-booking flags', async s => {
    await enquire(s, { slug: 'deplar-farm' }); await offer(s); await simConfirm(s);
    let r = await api('part', 'POST', '/api/booking/mark-seen', { ref: s.ref, role: 'partner' }); s.ck(r.s === 200, 'partner mark seen', r);
    r = await api('admin', 'POST', '/api/booking/mark-seen', { ref: s.ref, role: 'admin' }); s.ck(r.s === 200, 'admin mark seen', r);
    r = await api('cust', 'POST', '/api/booking/mark-seen', { ref: s.ref, role: 'admin' }); s.ck(r.s === 403, 'guest cannot mark as admin', r);
    r = await api(null, 'POST', '/api/booking/mark-seen', { ref: s.ref, role: 'partner' }); s.ck(denied(r), 'anonymous cannot mark as partner', { s: r.s }, 'sec');
    const b = await booking(s); s.ck(b.seenByPartner === true && b.seenByAdmin === true, 'flags stored', [b.seenByPartner, b.seenByAdmin]);
  });
  add('E09', 'admin inbox shows every open conversation', async s => {
    const a = await api('admin', 'GET', '/api/conversation'); const n = (a.j.conversations || []).length;
    const mine = Q.created.convs.length; const have = Q.created.convs.filter(id => (a.j.conversations || []).some(c => c.id === id)).length;
    s.ck(have === mine || n > 50, 'admin inbox is not capped at the 50 most recent conversations', { inbox: n, createdThisRun: mine, visibleOfThose: have });
    s.ck(a.ms < 8000, 'admin inbox loads in under 8 s', a.ms + ' ms');
    const b = await api('admin', 'GET', '/api/booking'); s.ck(b.ms < 8000, 'admin bookings load in under 8 s', b.ms + ' ms'); s.note('bookings: ' + (b.j.bookings || []).length + ' in ' + b.ms + ' ms; inbox ' + n + ' in ' + a.ms + ' ms');
  });
  add('E10', 'three-way conversation ordering', async s => {
    await enquire(s, { slug: 'nour-el-nil-x' });
    await say(s, 'part', 'p1'); await say(s, 'admin', 'a1'); await say(s, 'cust', 'g2'); await say(s, 'part', 'p2');
    const c = await conv(s, 'cust'); const seq = c.j.messages.map(m => m.role).join(',');
    s.ck(seq === 'guest,partner,admin,guest,partner', 'messages kept in send order', seq);
    const ts = c.j.messages.map(m => m.sentAt); s.ck(ts.slice().sort().join() === ts.join(), 'timestamps ascending', ts);
    s.ck(c.j.conversation.lastMessagePreview === 'p2', 'preview is last message', c.j.conversation.lastMessagePreview);
  });

  // ---- F: after confirmation ----
  async function confirmed(s, slug) { await enquire(s, { slug }); const r = await offer(s, { body: { total_amount: 10000 } }); await simConfirm(s); return r; }
  const amend = (s, o, as) => api(as === undefined ? 'part' : as, 'POST', '/api/amendment', Object.assign({ bookingRef: s.ref, slug: s.slug, room: '', arrival: s.d.arrival, departure: s.d.departure, guests: 2, total_amount: 10000, partner_note: 'QA amendment' }, o));
  add('F01', 'amendment: same price date change approved by guest', async s => {
    await confirmed(s, 'nour-el-nil-x'); const b0 = await booking(s); const nd = dates(5);
    const r = await amend(s, { room: b0.room, guests: Number(b0.guests) || 2, arrival: nd.arrival, departure: nd.departure, total_amount: Number(b0.confirmed_total_amount || b0.total_amount || b0.totalAmount || 10000) || 10000 });
    s.ck(r.s === 200 && r.j.amendment, 'partner creates amendment', r); if (!r.j.amendment) return; s.note('kind=' + r.j.amendment.amendment_kind + ' delta=' + r.j.amendment.delta_total + ' prev_total=' + (r.j.amendment.previous_state && r.j.amendment.previous_state.total_amount));
    let b = await booking(s); s.ck(b.pending_amendment_id === r.j.amendment.id, 'booking flags pending amendment', b.pending_amendment_id);
    const c = await conv(s, 'cust'); s.ck(c.j.messages.some(m => /amend/i.test(m.type || '')), 'guest sees amendment card', types(c));
    const ap = await api('cust', 'PATCH', '/api/amendment', { offerId: r.j.amendment.id, action: 'approve', requesterEmail: Q.CUST.email });
    s.ck(ap.s === 200, 'guest approves', ap); b = await booking(s);
    s.ck(b.arrival === nd.arrival && !b.pending_amendment_id, 'booking updated and pending cleared', [b.arrival, b.pending_amendment_id]);
  });
  add('F02', 'amendment declined by guest', async s => {
    await confirmed(s, 'aqua-blu'); const b0 = await booking(s); const nd = dates(5);
    const r = await amend(s, { room: b0.room, guests: Number(b0.guests) || 2, arrival: nd.arrival, departure: nd.departure }); s.ck(r.s === 200, 'amendment created', r); if (!r.j.amendment) return;
    const d = await api('cust', 'PATCH', '/api/amendment', { offerId: r.j.amendment.id, action: 'decline', requesterEmail: Q.CUST.email }); s.ck(d.s === 200, 'guest declines', d);
    const b = await booking(s); s.ck(b.arrival === b0.arrival && !b.pending_amendment_id && b.status === 'confirmed', 'booking unchanged and still confirmed', [b.arrival, b.pending_amendment_id, b.status]);
    const d2 = await api('cust', 'PATCH', '/api/amendment', { offerId: r.j.amendment.id, action: 'approve', requesterEmail: Q.CUST.email }); s.ck(d2.s === 400, 'cannot approve after declining', d2);
  });
  add('F03', 'amendment upgrade needs payment', async s => {
    await confirmed(s, 'secret-atlas-svalbard'); const b0 = await booking(s);
    const r = await amend(s, { room: 'Upgraded Suite', guests: Number(b0.guests) || 2, arrival: b0.arrival, departure: b0.departure, total_amount: 14000 }); s.ck(r.s === 200, 'upgrade amendment', r); if (!r.j.amendment) return;
    s.note('prev_total=' + r.j.amendment.previous_state.total_amount + ' delta=' + r.j.amendment.delta_total + ' delta_deposit=' + r.j.amendment.delta_deposit);
    s.ck(r.j.amendment.previous_state.total_amount === 10000, 'amendment compares against the accepted offer total', r.j.amendment.previous_state);
    const ap = await api('cust', 'PATCH', '/api/amendment', { offerId: r.j.amendment.id, action: 'approve', requesterEmail: Q.CUST.email }); s.ck(ap.s === 400 && ap.j.code === 'PAYMENT_REQUIRED', 'approve routes to payment', ap);
    const pi = await api('cust', 'POST', '/api/amendment/create-intent', { amendmentId: r.j.amendment.id, requesterEmail: Q.CUST.email }); s.ck(okIntent(pi), 'payment intent for the difference', pi);
  });
  add('F04', 'amendment downgrade', async s => {
    await confirmed(s, 'the-newt'); const b0 = await booking(s);
    const r = await amend(s, { room: 'Smaller Room', guests: Number(b0.guests) || 2, arrival: b0.arrival, departure: b0.departure, total_amount: 6000 });
    s.note('downgrade response: ' + r.s + ' ' + JSON.stringify(r.j).slice(0, 200));
    s.ck(r.s === 200 || (r.s === 400 && /refund|lower|downgrade|contact/i.test(r.j.error || '')), 'downgrade handled with a clear message', r);
  });
  add('F05', 'amendment refused on unpaid or cancelled bookings', async s => {
    await enquire(s, { slug: 'dar-ahlam' }); await offer(s);
    let r = await amend(s, {}); s.ck(r.s === 400, 'unpaid booking refused', r);
    await cancel(s); r = await amend(s, {}); s.ck(r.s === 400, 'cancelled booking refused', r);
    r = await amend(s, { total_amount: 0 }); s.ck(r.s === 400, 'zero total refused', r);
    r = await api('part', 'POST', '/api/amendment', { bookingRef: 'TB-2026-0001', slug: s.slug, total_amount: 5 }); s.ck(r.s === 404, 'unknown booking 404', r);
  });
  add('F06', 'second amendment while one is pending', async s => {
    await confirmed(s, 'three-camel-lodge'); const b0 = await booking(s); const nd = dates(5), nd2 = dates(5);
    const r1 = await amend(s, { room: b0.room, guests: Number(b0.guests) || 2, arrival: nd.arrival, departure: nd.departure }); s.ck(r1.s === 200, 'first amendment', r1);
    const r2 = await amend(s, { room: b0.room, guests: Number(b0.guests) || 2, arrival: nd2.arrival, departure: nd2.departure });
    s.ck(r2.s >= 400 || (r2.s === 200), 'second amendment handled', r2.s);
    if (r2.s === 200 && r1.j.amendment) { const g = await getOffer(r1.j.amendment.id); s.ck(g.j.data.status !== 'sent', 'first amendment is no longer approvable once replaced', g.j.data.status); }
  });
  add('F07', 'amendment requires the property', async s => {
    await confirmed(s, 'borgo-santo-pietro'); const nd = dates(5);
    let r = await amend(s, { slug: 'the-newt', arrival: nd.arrival, departure: nd.departure }); s.ck(r.s === 403, 'wrong slug refused', r);
    r = await amend(s, { arrival: nd.arrival, departure: nd.departure }, 'cust'); s.ck(denied(r), 'guest cannot amend their own booking by naming the property', { s: r.s }, 'sec');
    r = await amend(s, { arrival: nd.arrival, departure: nd.departure }, null); s.ck(denied(r), 'anonymous cannot amend a booking by naming the property', { s: r.s }, 'sec');
  });
  add('F08', 'guest cannot cancel after confirmation; chat continues', async s => {
    await confirmed(s, 'islas-secas');
    let r = await cancel(s); s.ck(r.s === 400, 'guest cancel refused once confirmed', r);
    r = await say(s, 'cust', 'what time is check-in?'); s.ck(r.s === 200, 'chat still works', r);
    r = await decline(s); s.ck(r.s === 400, 'cannot decline an offer on a confirmed booking', { s: r.s, st: r.j.offer && r.j.offer.status });
    const b = await booking(s); s.ck(b.status === 'confirmed', 'booking still confirmed', b.status);
  });

  // ---- G: access control ----
  add('G01', 'anonymous visitors cannot read conversations or bookings', async s => {
    await enquire(s, { slug: 'nihi-sumba' });
    let r = await api(null, 'GET', '/api/conversation?id=' + s.conv); s.ck(denied(r), 'conversation', r.s, 'sec');
    r = await api(null, 'GET', '/api/booking?ref=' + s.ref); s.ck(denied(r), 'booking', r.s, 'sec');
    r = await api(null, 'GET', '/api/booking?email=' + encodeURIComponent(Q.CUST.email)); s.ck(denied(r), 'bookings by email', r.s, 'sec');
    r = await api(null, 'GET', '/api/conversation?guestId=' + Q.CUST.id); s.ck(denied(r), 'conversations by guest', r.s, 'sec');
    r = await api(null, 'GET', '/api/booking'); s.ck(denied(r), 'all bookings', r.s, 'sec');
    r = await api(null, 'GET', '/api/members?id=' + Q.CUST.id); s.ck(denied(r), 'member profile', { s: r.s, keys: Object.keys(r.j) }, 'sec');
  });
  add('G02', 'guest cannot use partner or admin views', async s => {
    let r = await api('cust', 'GET', '/api/conversation?slug=nour-el-nil-x'); s.ck(denied(r), 'property inbox', r.s, 'sec');
    r = await api('cust', 'GET', '/api/booking?slug=nour-el-nil-x'); s.ck(denied(r), 'property bookings', r.s, 'sec');
    r = await api('cust', 'GET', '/api/conversation'); s.ck(denied(r), 'admin inbox', r.s, 'sec');
    r = await api('cust', 'GET', '/api/booking'); s.ck(denied(r), 'all bookings', r.s, 'sec');
    r = await api('cust', 'GET', '/api/booking?email=admin@thebearing.io'); s.ck(denied(r), 'someone else\'s bookings by email', r.s, 'sec');
    r = await api('cust', 'GET', '/api/members'); s.ck(denied(r), 'member directory', r.s, 'sec');
  });
  add('G03', 'partner limits', async s => {
    let r = await api('part', 'GET', '/api/booking'); s.ck(denied(r), 'partner cannot list all bookings', r.s, 'sec');
    r = await api('part', 'GET', '/api/conversation'); s.ck(denied(r), 'partner cannot open admin inbox', r.s, 'sec');
    r = await api('part', 'GET', '/api/conversation?slug=nour-el-nil'); s.note('partner on legacy nour-el-nil slug: ' + r.s);
    r = await api('part', 'GET', '/api/credits/admin'); s.ck(denied(r), 'partner cannot open credits admin', r.s, 'sec');
    r = await api('part', 'GET', '/api/settings'); s.ck(denied(r), 'partner cannot read settings', r.s, 'sec');
  });
  add('G04', 'anonymous visitor cannot change a booking', async s => {
    await enquire(s, { slug: 'kudanil-explorer', cabin: '' });
    let r = await api(null, 'PATCH', '/api/booking', { ref: s.ref, status: 'confirmed', paymentStatus: 'paid' });
    s.ck(denied(r), 'anonymous cannot mark a booking confirmed and paid', { s: r.s }, 'sec');
    let b = await booking(s); s.note('status after anonymous PATCH: ' + b.status + '/' + b.paymentStatus);
    r = await api('cust', 'PATCH', '/api/booking', { ref: s.ref, status: 'confirmed', paymentStatus: 'paid' });
    s.ck(denied(r), 'guest cannot mark their own booking confirmed and paid', { s: r.s }, 'sec');
    r = await api(null, 'DELETE', '/api/booking?ref=' + s.ref); s.ck(denied(r), 'anonymous cannot cancel a booking via DELETE', { s: r.s }, 'sec');
  });
  add('G05', 'anonymous visitor cannot create enquiries in someone else\'s name', async s => {
    const r = await api(null, 'POST', '/api/conversation', { action: 'create', propertySlug: 'tusitiri-dhow', propertyName: 'Tusitiri Dhow', guestId: Q.CUST.id, guestEmail: Q.CUST.email, guestName: 'QA Test ' + s.id, enquiry: { arrival: '2027-10-01', departure: '2027-10-05', guests: '2', cabin: '', notes: '[QA-' + s.id + ']' } });
    s.ck(denied(r), 'enquiry without signing in refused', { s: r.s }, 'sec');
    if (r.j.id) { s.conv = r.j.id; s.ref = r.j.conversation.bookingRef; Q.created.convs.push(s.conv); Q.created.refs.push(s.ref); for (const role of ['admin', 'partner', 'guest']) await api('admin', 'POST', '/api/notify-toggle', { id: s.conv, role, enabled: false }); }
    const r2 = await api('cust', 'POST', '/api/conversation', { action: 'create', propertySlug: 'no-such-property', guestId: Q.CUST.id, guestEmail: Q.CUST.email, guestName: 'QA Test ' + s.id, enquiry: { notes: '[QA]' } });
    s.ck(r2.s >= 400, 'enquiry for a property that does not exist is rejected', { s: r2.s });
    if (r2.j.id) { Q.created.convs.push(r2.j.id); Q.created.refs.push(r2.j.conversation.bookingRef); }
    const r3 = await api('cust', 'POST', '/api/conversation', { action: 'create', propertySlug: 'tusitiri-dhow' }); s.ck(r3.s === 400, 'missing email rejected', r3);
  });
  add('G06', 'direct booking request endpoint', async s => {
    const d = dates(6);
    const r = await api('cust', 'POST', '/api/booking', { property: 'Nour El Nil X', slug: 'nour-el-nil-x', arrival: d.arrival, departure: d.departure, guests: '2', room: 'Luxury Room', roomPrice: 4200, totalAmount: 8400, depositAmount: 1260, firstname: 'QA', lastname: 'Test ' + s.id, email: Q.CUST.email, phone: '', notes: '[QA-' + s.id + ']', nights: 6, guestId: Q.CUST.id });
    s.ck(r.s === 200 && r.j.ref, 'direct booking request accepted', r); s.note('LOUD: this path always emails (3 mails)');
    if (!r.j.ref) return; s.ref = r.j.ref; Q.created.refs.push(s.ref);
    const b = await booking(s); s.ck(b.status === 'pending' && b.conversationId, 'pending booking with a linked conversation', [b.status, b.conversationId]);
    if (b.conversationId) { s.conv = b.conversationId; Q.created.convs.push(s.conv); const c = await conv(s, 'cust'); s.ck(c.s === 200, 'guest can open the linked conversation', c.s);
      const g = await api('cust', 'GET', '/api/conversation?guestId=' + Q.CUST.id); s.ck((g.j.conversations || []).some(x => x.id === s.conv), 'linked conversation appears in the guest inbox', (g.j.conversations || []).length);
      const p = await api('part', 'GET', '/api/conversation?slug=nour-el-nil-x'); s.ck((p.j.conversations || []).some(x => x.id === s.conv), 'linked conversation appears in the partner inbox', (p.j.conversations || []).length); }
    const c2 = await cancel(s); s.ck(c2.s === 200, 'guest can cancel a pending request', c2);
  });
  add('G07', 'enquiries created at the same moment are all indexed', async s => {
    const mk = i => api('cust', 'POST', '/api/conversation', { action: 'create', propertySlug: 'ol-jogi', propertyName: 'Ol Jogi', guestId: Q.CUST.id, guestEmail: Q.CUST.email, guestName: 'QA Test ' + s.id + '-' + i, enquiry: { arrival: '2027-11-0' + (i + 1), departure: '2027-11-1' + i, guests: '2', cabin: '', notes: '[QA-' + s.id + ']' } });
    const rs = await Promise.all([0, 1, 2, 3].map(mk)); const ids = rs.map(r => r.j.id).filter(Boolean); const refs = rs.map(r => r.j.conversation && r.j.conversation.bookingRef).filter(Boolean);
    ids.forEach(i => Q.created.convs.push(i)); refs.forEach(i => Q.created.refs.push(i));
    for (const id of ids) for (const role of ['admin', 'partner', 'guest']) await api('admin', 'POST', '/api/notify-toggle', { id, role, enabled: false });
    s.ck(ids.length === 4 && new Set(refs).size === 4, 'four enquiries created with distinct refs', [ids.length, refs]);
    await A.sleep(2500);
    const g = await api('cust', 'GET', '/api/conversation?guestId=' + Q.CUST.id); const gi = ids.filter(id => (g.j.conversations || []).some(c => c.id === id)).length;
    s.ck(gi === 4, 'all four appear in the guest inbox', gi + ' of 4');
    const p = await api('part', 'GET', '/api/conversation?slug=ol-jogi'); const pi = ids.filter(id => (p.j.conversations || []).some(c => c.id === id)).length;
    s.ck(pi === 4, 'all four appear in the partner inbox', pi + ' of 4');
    const be = await api('admin', 'GET', '/api/booking'); const bi = refs.filter(r => (be.j.bookings || []).some(b => b.ref === r)).length;
    s.ck(bi === 4, 'all four bookings appear in the admin bookings list', bi + ' of 4');
  });

  window.QA_L2 = L;
})();
'h3 ok ' + window.QA_L2.length;
