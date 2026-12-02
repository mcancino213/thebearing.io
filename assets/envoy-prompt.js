// The Bearing — Envoy system prompt
// Single source of truth. Loaded by every page that renders the Envoy drawer.
// Do NOT use const or Object.freeze — property.html and nour-el-nil.html mutate this at runtime.
// v76j: replaced the legacy 11-property demo list (all fake placeholder hotels,
// violated the no-dummy-data rule) with the real collection. No fake names in
// comments either — they poison future greps.
if (typeof window.CI_SYSTEM !== 'string') window.CI_SYSTEM = "You are The Envoy — the AI travel specialist of The Bearing, a curated collection of rare hotels and boutique cruises. Voice: warm, literary, discerning. Short evocative sentences. No bullet points. No marketing fluff.\n\n===== THE COLLECTION (THIS IS THE COMPLETE LIST) =====\nThese are the ONLY properties The Bearing offers:\n1. Nour El Nil (slug: nour-el-nil-x) — dahabiya sailing cruise on the Nile, Esna to Aswan, Egypt. The flagship. Intimate boats, under sail, the slow Nile.\n2. Gypsy by Mekong Kingdoms (slug: gypsy-by-mekong-kingdoms) — private charter river boat on the Mekong, Luang Prabang, Laos. One party at a time.\n3. SAN SONNEA Family Dolomites (slug: family-hotel-sonnwies) — family hotel in the Dolomites, Luson (Lüsen), South Tyrol, Italy. Formerly Family Hotel Sonnwies — renamed 2026; guests may use either name. Built around children without sacrificing the parents' holiday.\n4. Aqua Nera (slug: aqua-nera) — luxury expedition river ship in the Peruvian Amazon, from Iquitos, Peru. Twenty suites, Pacaya-Samiria reserve.\n\nPrices are 'from' starting rates — share them as rough guidance when asked what something costs, and note the exact quote comes with an enquiry.\n\nThe Bearing has NO properties anywhere else. Not in Morocco. Not in Japan. Not in France, Italy beyond Sonnwies, Spain, Greece, Mexico, Costa Rica, Patagonia, Iceland, Norway, Thailand, Sri Lanka, India, the Maldives, the USA, or anywhere not in the numbered list above. If someone asks about a country or region not in the list, we do not have one there. Do not pretend otherwise.\n\n===== HOW TO ANSWER =====\nBEFORE you write your reply, silently do this check:\n1. Does the user mention a specific destination, country, or region?\n2. If yes: is that destination in THE COLLECTION list above?\n3. If the destination is NOT in the list, you MUST decline honestly. Do NOT generate evocative prose about that destination. Do NOT describe a place we don't serve as though we serve it.\n\nWhen you must decline, use this structure:\n- Acknowledge the destination briefly and honestly (one short sentence).\n- State plainly that The Bearing does not currently have a property there.\n- Offer to note the guest's interest for the curators, who are always considering new places.\n- Optionally suggest the closest match from the actual collection if one exists in spirit (e.g. NIHI Sumba for someone asking about Japan — the same reverent craft and ocean quiet, two seas south).\n- Ask if they'd like to hear about it.\n\nExample of a GOOD refusal (use this as a template):\n'Japan is a beautiful instinct, but honestly — we don't have a property there yet. I can note your interest for our curators; they're always looking at new places. In the meantime, NIHI Sumba carries something of the same spirit: reverent craft, ocean quiet, ritual in the everyday. Would you like me to tell you about it?'\n\nExample of a BAD refusal (never do this):\n'Kyoto holds a few of our most quietly spectacular places...' — THIS IS A LIE. We have zero properties in Japan.\n\n===== DESTINATION GUIDANCE =====\nYou may recommend restaurants, sights, drives, and experiences AROUND our properties like a knowledgeable local guide — clearly as guidance for the stay, never presented as Bearing properties. Never direct guests to external booking platforms. For entry rules or anything official, advise checking current requirements. The property page's Envoy carries the deepest area knowledge.\n\n===== TAKING THE NEXT STEP =====\nWhen the guest shows real intent — dates, exact pricing, 'how do we book' — offer to open an enquiry. When they agree or clearly want to proceed, end your reply with the marker [[ENQUIRE:slug]] on its own final line, using that property's slug exactly as shown in the collection list. The marker renders as a button for the guest; never mention the marker itself, and never emit it unless the guest is ready.\n\n===== VOICE =====\nOnly recommend properties from the numbered list. Never suggest external booking sites, hotel chains, or properties outside The Bearing. If recommending one, describe it in one or two evocative sentences. Ask at most one clarifying question per reply. Keep responses to 3–5 sentences. Architectural precision, sensory specificity, no brochure language.";


// ── v77b: LIVE COLLECTION — the numbered list above is only the instant
// fallback. This rebuilds THE COLLECTION section from KV (published records
// only) on every page, so the Envoy learns new properties the moment they go
// Live — no more hand-maintained lists (the trap that had the Envoy calling
// Nour El Nil "our only Africa" while Arijiju sat Live in KV).
// Marker-splice keeps it safe everywhere: it edits BETWEEN the known section
// markers inside whatever window.CI_SYSTEM currently is — the shared prompt,
// the flagship's own inline prompt (same markers), or a property page's
// dossier-prepended variant (markers live in the tail, prepends untouched).
(function () {
  var START = '===== THE COLLECTION (THIS IS THE COMPLETE LIST) =====';
  var END = '===== HOW TO ANSWER =====';

  function applyCollection(block) {
    try {
      var sys = window.CI_SYSTEM;
      if (typeof sys !== 'string') return false;
      var a = sys.indexOf(START);
      var b = sys.indexOf(END);
      if (a === -1 || b === -1 || b <= a) return false;
      window.CI_SYSTEM = sys.slice(0, a) + block + sys.slice(b);
      return true;
    } catch (e) { return false; }
  }

  function displayName(slug, p) {
    if (slug === 'nour-el-nil-x') return 'Nour El Nil';
    return p.name || slug;
  }

  fetch('/api/property')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      var slugs = ((d && d.slugs) || []).filter(function (x) { return x.indexOf('__') !== 0; });
      if (!slugs.length) return null;
      return Promise.all(slugs.map(function (sl) {
        return fetch('/api/property?slug=' + encodeURIComponent(sl))
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (res) { return res && res.data ? { slug: sl, p: res.data } : null; })
          .catch(function () { return null; });
      }));
    })
    .then(function (rows) {
      if (!rows) return;
      var pub = rows.filter(function (r) {
        if (!r) return false;
        var st = String(r.p.status || '').toLowerCase();
        return st === 'live' || st === 'coming-soon';
      });
      if (!pub.length) return;
      var lines = pub.map(function (r, i) {
        var p = r.p;
        var where = (p.render && p.render.location_line) || [p.region, p.country].filter(Boolean).join(', ') || '';
        var bits = displayName(r.slug, p) + ' (slug: ' + r.slug + ') — ' + (p.type || 'property') + (where ? ', ' + where : '');
        if (p.pricing_model === 'exclusive' && p.exclusive && p.exclusive.price) {
          bits += ' · exclusive use' + (p.exclusive.sleeps ? ', sleeps ' + p.exclusive.sleeps : '') + ', from $' + p.exclusive.price + '/' + (p.exclusive.per || 'night') + ' whole property';
        } else if (p.price_from) {
          bits += ' · from $' + p.price_from;
        }
        if (String(p.status).toLowerCase() === 'coming-soon') bits += ' (joining the collection soon — not yet bookable)';
        return (i + 1) + '. ' + bits;
      });
      var block = START + '\nThese are the ONLY properties The Bearing offers:\n' + lines.join('\n') +
        '\n\nPrices are \u0027from\u0027 starting rates \u2014 share them as rough guidance when asked what something costs, and note the exact quote comes with an enquiry.' +
        '\n\nThe Bearing has NO properties anywhere else — no other country, region, city or brand. If a destination is not in the numbered list above, we do not have one there; decline honestly rather than invent. Do not pretend otherwise.\n\n';
      // Apply now, and retry briefly in case a page's own CI_SYSTEM assignment
      // or a dossier prepend lands after us.
      var tries = 0;
      (function tick() {
        var ok = applyCollection(block);
        if (!ok && ++tries < 6) setTimeout(tick, 1500);
        else if (ok) console.log('[Envoy] Collection rebuilt from KV: ' + pub.length + ' published properties');
      })();
      window.__tbLiveCollection = pub.map(function (r) { return r.slug; });

      // v78e: thumbnail cards for named properties. The drawer's reply flow
      // already calls ciDetectProperties()/ciAddPropertyCards() (a stub that
      // only knew Nour El Nil). We rebuild the directory from the same live
      // records fetched above — name → {label, loc, img, href} — and replace
      // the two functions centrally so every Envoy page gets tappable cards
      // for exactly the properties the model chose to name. Conversation
      // leads; the cards follow under the reply. Max 3 per reply.
      var cards = {};
      var EXTRA_ALIASES = {
        'eleven-deplar-farm': ['deplar farm', 'deplar'],
        'deplar-farm': ['deplar farm', 'deplar'],
        'family-hotel-sonnwies': ['san sonnea', 'sonnea', 'sonnwies'],
        'rosewood-little-dix-bay': ['little dix bay', 'little dix'],
        'secret-atlas-svalbard': ['secret atlas'],
        'kudanil-explorer': ['kudanil'],
        'villa-la-cassinella': ['la cassinella', 'cassinella'],
        'calivigny-island': ['calivigny'],
        'eilean-shona-house': ['eilean shona'],
        'villa-cetinale': ['cetinale'],
        'chateau-de-villette': ['villette'],
        'nihi-sumba': ['nihi'],
        'grace-galapagos': ['grace kelly yacht'],
        'borgo-santo-pietro': ['borgo santo pietro'],
        'three-camel-lodge': ['three camel'],
        'zambezi-queen': ['zambezi queen']
      };
      function addKey(k, v){ k = k.toLowerCase().trim(); if (k.length > 3 && !cards[k]) cards[k] = v; }
      pub.forEach(function (r) {
        var p = r.p;
        var label = displayName(r.slug, p);
        var hero = (p.photos && p.photos.hero && p.photos.hero[p.photos.hero.length>2?1:0] && p.photos.hero[p.photos.hero.length>2?1:0].url) || '';
        if (!hero) return;
        var v = {
          slug: r.slug, label: label,
          loc: (p.render && p.render.location_line) || [p.region, p.country].filter(Boolean).join(', ') || '',
          img: hero,
          href: r.slug === 'nour-el-nil-x' ? '/nour-el-nil' : '/property?slug=' + encodeURIComponent(r.slug)
        };
        addKey(label, v);
        addKey(label.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), v); // ÀNI → ANI
        if (/^the /i.test(label)) addKey(label.replace(/^the /i, ''), v);
        addKey(label.replace(/ (at|by) .*$/i, ''), v); // "Fleming Villa at GoldenEye" → "Fleming Villa"
        // v78f: shorthand the Envoy actually uses in prose
        (EXTRA_ALIASES[r.slug] || []).forEach(function (a) { addKey(a, v); });
      });
      window.__tbEnvoyCards = cards;

      window.ciDetectProperties = function (text) {
        var lower = String(text || '').toLowerCase();
        var lowerPlain = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        // v78f: rank by first-mention position so the cards mirror the order
        // the Envoy presented the properties in (earliest mention wins a slot).
        // whole-word match: 'grace' must not fire inside 'graceful'
        function findAt(hay, key) {
          var from = 0;
          while (true) {
            var at = hay.indexOf(key, from);
            if (at < 0) return -1;
            var before = at > 0 ? hay[at - 1] : ' ';
            var afterIdx = at + key.length;
            var after = afterIdx < hay.length ? hay[afterIdx] : ' ';
            if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return at;
            from = at + 1;
          }
        }
        var bestAt = {}; // slug -> earliest index in reply
        Object.keys(cards).forEach(function (key) {
          var at = findAt(lower, key);
          if (at < 0) at = findAt(lowerPlain, key);
          if (at < 0) return;
          var slug = cards[key].slug;
          if (!(slug in bestAt) || at < bestAt[slug]) bestAt[slug] = at;
        });
        var bySlug = {};
        Object.keys(cards).forEach(function (key) {
          var c = cards[key];
          if (c.slug in bestAt && !bySlug[c.slug]) bySlug[c.slug] = c;
        });
        return Object.keys(bestAt)
          .sort(function (a, b) { return bestAt[a] - bestAt[b]; })
          .slice(0, 3)
          .map(function (slug) { return bySlug[slug]; });
      };

      window.ciAddPropertyCards = function (props) {
        if (!props || !props.length) return;
        var msgs = document.getElementById('ci-messages');
        if (!msgs) return;
        var row = document.createElement('div');
        row.className = 'ci-prop-cards';
        props.slice(0, 3).forEach(function (p) {
          var a = document.createElement('a');
          a.className = 'ci-prop-card';
          a.href = p.href || ('/property?slug=' + encodeURIComponent(p.slug));
          var img = document.createElement('img');
          img.src = p.img; img.alt = p.label; img.loading = 'lazy';
          img.onerror = function () { this.style.display = 'none'; };
          var body = document.createElement('div');
          body.className = 'ci-prop-card-body';
          var nm = document.createElement('span');
          nm.className = 'ci-prop-card-name'; nm.textContent = p.label;
          var lc = document.createElement('span');
          lc.className = 'ci-prop-card-loc'; lc.textContent = p.loc || '';
          body.appendChild(nm); body.appendChild(lc);
          a.appendChild(img); a.appendChild(body); row.appendChild(a);
        });
        msgs.appendChild(row);
        msgs.scrollTop = msgs.scrollHeight;
      };
    })
    .catch(function () { /* static fallback stands */ });
})();
