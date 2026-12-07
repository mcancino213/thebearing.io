import { ARTICLES as A1 } from './articles.js';
import { ARTICLES2 as A2 } from './articles2.js';
import { googleRating, tripadvisorRating, keyInfo } from './ratings.js';
const ARTICLES = A1.concat(A2);
// TheBearing.io — SEO + AI-engine layer (v81a).
//
// Handles, ahead of the main Worker router:
//   /sitemap.xml, /robots.txt (appended rules), /llms.txt, /llms-full.txt
//   /property[.html]?slug=…    → server-rendered head (title, meta, canonical, OG, JSON-LD)
//                                 + crawlable fact/FAQ block (removed client-side after render)
//   /journal-article[.html]?slug=… → same for editorial articles
//   /hotels /cruises /villas /journal / (home) → permanent crawlable collection index + JSON-LD
//   /guides, /guides/<slug>    → data-driven destination / category / theme guides
//   /faq                       → FAQ page with FAQPage JSON-LD
//
// Everything is generated from the live KV records (verified facts only — nothing here
// invents travel facts). Pure string templating, no HTMLRewriter, so it can be unit-tested in node.

export const SITE = 'https://thebearing.io';
const ORG_NAME = 'The Bearing';
const NAUTICAL = /cruise|river|yacht|dahabiya|dhow|boat|ship|sail|barge/i;

// ── small helpers ────────────────────────────────────────────────────────────
export function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function S(v) { return (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : ''; }
function stripTags(s) { return String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); }
function clip(s, n) {
  s = stripTags(s);
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.—–-]+$/, '') + '…';
}
function slugify(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
function ld(obj) {
  return '<script type="application/ld+json">' + JSON.stringify(obj).replace(/</g, '\\u003c') + '</script>';
}
function money(n) {
  const v = parseFloat(String(n).replace(/[^0-9.]/g, ''));
  return isFinite(v) && v > 0 ? '$' + Math.round(v).toLocaleString('en-US') : '';
}
function isoDate(d) {
  const t = Date.parse(d);
  return isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '';
}

// ── data ─────────────────────────────────────────────────────────────────────
let _mem = { t: 0, props: null, journal: null };
const MEM_TTL = 60 * 1000;

export async function loadProps(env) {
  if (_mem.props && Date.now() - _mem.t < MEM_TTL) return _mem.props;
  const raw = await env.DOSSIERS.get('__property_index');
  let slugs = [];
  try { slugs = JSON.parse(raw || '[]'); } catch (e) { slugs = []; }
  slugs = slugs.filter(function (s) { return typeof s === 'string' && s && !s.startsWith('__'); });
  const rows = await Promise.all(slugs.map(async function (s) {
    try {
      const r = await env.DOSSIERS.get(s + ':property');
      if (!r) return null;
      const p = JSON.parse(r);
      // v81ag: the KV key is authoritative. Some records carry a stale internal slug (gypsy-by-mekong-kingdoms had
      // gypsy-mekong-kingdoms, zambezi-queen had zambezi-queen-by-mantis, nour-el-nil-x had singita-grumeti), which put
      // dead URLs in the sitemap. recSlug keeps the old value so articles that reference it still match.
      if (p.slug && p.slug !== s) p.recSlug = p.slug;
      p.slug = s;
      return p;
    } catch (e) { return null; }
  }));
  const props = rows.filter(function (p) {
    if (!p) return false;
    const st = String(p.status || '').toLowerCase();
    return st === 'live';
  });
  _mem.props = props; _mem.t = Date.now();
  return props;
}

export async function loadJournal(env, full) {
  if (_mem.journal && Date.now() - _mem.t < MEM_TTL && (!full || _mem.journal.full)) return _mem.journal.items;
  const raw = await env.DOSSIERS.get('__journal_index');
  let slugs = [];
  try { slugs = JSON.parse(raw || '[]'); } catch (e) { slugs = []; }
  slugs = slugs.filter(function (s) { return typeof s === 'string' && s && !s.startsWith('__'); });
  const rows = await Promise.all(slugs.map(async function (s) {
    try {
      const r = await env.DOSSIERS.get('journal:' + s);
      if (!r) return null;
      const a = JSON.parse(r);
      a.slug = a.slug || s;
      return a;
    } catch (e) { return null; }
  }));
  const items = rows.filter(function (a) { return a && a.status === 'published'; });
  _mem.journal = { items: items, full: true };
  return items;
}

function category(p) {
  if (NAUTICAL.test(String(p.type || ''))) return 'cruises';
  if (p.pricing_model === 'exclusive') return 'villas';
  return 'hotels';
}
const CAT = {
  hotels: { path: '/hotels', label: 'Hotels', noun: 'hotel' },
  cruises: { path: '/cruises', label: 'Cruises', noun: 'cruise' },
  villas: { path: '/villas', label: 'Villas', noun: 'villa' }
};
function propPath(p) { return p.slug === 'nour-el-nil-x' ? '/nour-el-nil' : '/property?slug=' + encodeURIComponent(p.slug); }
function propUrl(p) { return SITE + propPath(p); }
function propName(p) { return p.slug === 'nour-el-nil-x' ? 'Nour El Nil' : S(p.name) || p.slug; }
function propLoc(p) { return S(p.render && p.render.location_line) || [S(p.region), S(p.country)].filter(Boolean).join(', '); }
function heroUrl(p) {
  try {
    const h = p.photos && p.photos.hero;
    if (h && h.length) { const x = h[0]; return S(typeof x === 'string' ? x : x.url); }
  } catch (e) { /* ignore */ }
  return '';
}
function propDesc(p) {
  return clip(S(p.seo && p.seo.meta_description) || S(p.hook) || S(p.verdict) || S(p.overview && p.overview.p1), 158);
}
function propTitle(p) {
  const t = S(p.seo && p.seo.meta_title);
  if (t) return t.replace(/\s*[·|—-]\s*TheBearing$/i, '') + ' | The Bearing';
  return propName(p) + ' — ' + (S(p.type) || 'Rare stay') + (propLoc(p) ? ' in ' + propLoc(p) : '') + ' | The Bearing';
}
function fromPrice(p) {
  const ex = p.exclusive || {};
  if (p.pricing_model === 'exclusive' && money(ex.price)) {
    return { amount: money(ex.price), text: 'from ' + money(ex.price) + ' per ' + (S(ex.per) || 'night') + ' for exclusive use of the whole property' + (S(ex.min_nights) ? ', ' + S(ex.min_nights) + '-night minimum' : '') };
  }
  const n = money(p.price_from);
  if (n) return { amount: n, text: 'rooms from ' + n + ' per night' };
  return null;
}
function paras(p) {
  const o = p.overview || {};
  return [o.p1, o.p2, o.p3, o.body].map(S).filter(Boolean).map(stripTags);
}
function lines(arr) { return (Array.isArray(arr) ? arr : []).map(function (x) { return typeof x === 'string' ? x.trim() : S(x && (x.title || x.name || x.text)); }).filter(Boolean); }

// FAQ items drawn only from the record
const KNOW_Q = {
  'visa & entry': function (n) { return 'Do I need a visa to visit ' + n + '?'; },
  'currency': function (n) { return 'What currency is used at ' + n + '?'; },
  'tipping': function (n) { return 'How much should I tip at ' + n + '?'; },
  'health': function (n) { return 'Are there health considerations for visiting ' + n + '?'; },
  'what to pack': function (n) { return 'What should I pack for ' + n + '?'; },
  'connectivity': function (n) { return 'Is there Wi-Fi or mobile signal at ' + n + '?'; },
  'language': function (n) { return 'What language is spoken around ' + n + '?'; },
  'dress code': function (n) { return 'Is there a dress code at ' + n + '?'; }
};
export function propFaq(p) {
  const n = propName(p);
  const out = [];
  const d = p.details || {};
  const loc = propLoc(p);
  out.push([
    'Where is ' + n + '?',
    n + ' is a ' + (S(p.type) || 'rare stay').toLowerCase() + (loc ? ' in ' + loc : '') + '.' + (S(p.airport) ? ' The nearest major airport is ' + S(p.airport) + '.' : '')
  ]);
  if (S(d.getting_there)) out.push(['How do I get to ' + n + '?', stripTags(d.getting_there)]);
  const incl = lines(p.inclusions);
  if (incl.length) out.push(['What is included at ' + n + '?', incl.join('; ') + '.']);
  const fp = fromPrice(p);
  if (fp) out.push(['How much does ' + n + ' cost?', n + ' is ' + fp.text + '. These are starting rates; the exact quote comes with your enquiry. The Bearing adds no fees on top of the property’s own rate.']);
  if (S(d.season)) out.push(['When is the best time to visit ' + n + '?', stripTags(d.season)]);
  const cx = S(p.cancellation);
  if (cx && !/see enquiry/i.test(cx)) out.push(['What is the cancellation policy at ' + n + '?', stripTags(cx)]);
  const ex = p.exclusive || {};
  if (p.pricing_model === 'exclusive' && (S(ex.sleeps) || S(ex.bedrooms))) {
    out.push(['How many people does ' + n + ' sleep?', n + ' is booked for exclusive use' + (S(ex.sleeps) ? ' and sleeps ' + S(ex.sleeps) : '') + (S(ex.bedrooms) ? ' across ' + S(ex.bedrooms) + ' bedrooms' : '') + '.' + (S(ex.staff) ? ' Staff: ' + stripTags(ex.staff) + '.' : '')]);
  } else if (S(d.total_rooms) || S(d.max_guests)) {
    out.push(['How big is ' + n + '?', n + ' has ' + (S(d.total_rooms) ? S(d.total_rooms) + ' rooms/cabins' : 'a small number of rooms') + (S(d.max_guests) ? ' and hosts up to ' + S(d.max_guests) + ' guests' : '') + '.']);
  }
  (Array.isArray(p.know) ? p.know : []).forEach(function (k) {
    const label = S(k && k.label), text = S(k && k.text);
    if (!label || !text) return;
    const f = KNOW_Q[label.toLowerCase()];
    out.push([f ? f(n) : 'What should I know about ' + label.toLowerCase() + ' at ' + n + '?', stripTags(text)]);
  });
  out.push(['How do I book ' + n + ' through The Bearing?', 'Send an enquiry from the ' + n + ' page. The Bearing confirms availability with the property and a deposit secures the booking. The Bearing adds no booking fee on top of the property\u2019s own rate.']);
  return out;
}

function faqLd(items) {
  return {
    '@type': 'FAQPage',
    mainEntity: items.map(function (qa) { return { '@type': 'Question', name: qa[0], acceptedAnswer: { '@type': 'Answer', text: qa[1] } }; })
  };
}

function orgLd() {
  return {
    '@type': 'Organization', '@id': SITE + '/#org', name: ORG_NAME, url: SITE + '/',
    logo: SITE + '/apple-touch-icon.png',
    description: 'The Bearing is a curated collection of rare hotels, private villas and small-ship cruises — every property hand-selected, every stay arranged privately, with no extra fees.',
    slogan: 'Pointing you to the extraordinary.'
  };
}
function siteLd() {
  return { '@type': 'WebSite', '@id': SITE + '/#website', url: SITE + '/', name: ORG_NAME, publisher: { '@id': SITE + '/#org' }, inLanguage: 'en' };
}
function crumbLd(items) {
  return { '@type': 'BreadcrumbList', itemListElement: items.map(function (it, i) { return { '@type': 'ListItem', position: i + 1, name: it[0], item: it[1] }; }) };
}

// ── head injection ───────────────────────────────────────────────────────────
function headTags(o) {
  const t = [];
  t.push('<meta name="description" id="page-desc" content="' + esc(o.desc) + '">'); // id kept: property.html updates it client-side
  t.push('<link rel="canonical" href="' + esc(o.url) + '">');
  t.push('<meta name="robots" content="' + (o.noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1') + '">');
  t.push('<meta property="og:site_name" content="The Bearing">');
  t.push('<meta property="og:type" content="' + (o.ogType || 'website') + '">');
  t.push('<meta property="og:title" content="' + esc(o.title) + '">');
  t.push('<meta property="og:description" content="' + esc(o.desc) + '">');
  t.push('<meta property="og:url" content="' + esc(o.url) + '">');
  if (o.image) t.push('<meta property="og:image" content="' + esc(o.image) + '">');
  t.push('<meta name="twitter:card" content="' + (o.image ? 'summary_large_image' : 'summary') + '">');
  t.push('<meta name="twitter:title" content="' + esc(o.title) + '">');
  t.push('<meta name="twitter:description" content="' + esc(o.desc) + '">');
  if (o.image) t.push('<meta name="twitter:image" content="' + esc(o.image) + '">');
  if (o.graph) t.push(ld({ '@context': 'https://schema.org', '@graph': o.graph }));
  return '\n' + t.join('\n') + '\n';
}

export function applyHead(html, o) {
  let h = html;
  // drop any existing description / canonical / robots / og so we never duplicate
  h = h.replace(/<meta\s+name="description"[^>]*>\s*/gi, '')
       .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
       .replace(/<meta\s+name="robots"[^>]*>\s*/gi, '')
       .replace(/<meta\s+property="og:[^"]*"[^>]*>\s*/gi, '')
       .replace(/<meta\s+name="twitter:[^"]*"[^>]*>\s*/gi, '');
  if (o.graph) h = h.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/gi, '');
  if (o.title) {
    if (/<title>[\s\S]*?<\/title>/i.test(h)) h = h.replace(/<title>[\s\S]*?<\/title>/i, '<title>' + esc(o.title) + '</title>');
    else h = h.replace('</head>', '<title>' + esc(o.title) + '</title></head>');
  }
  return h.replace('</head>', headTags(o) + '</head>');
}
function appendBody(html, block) {
  const i = html.lastIndexOf('</body>');
  return i === -1 ? html + block : html.slice(0, i) + block + html.slice(i);
}

const FB_STYLE = '<style>.ssr-block{max-width:900px;margin:0 auto;padding:40px 20px 24px;font:15px/1.65 system-ui,sans-serif;color:#1e1810}.ssr-block h1,.ssr-block h2,.ssr-block h3{font-family:Georgia,serif;font-weight:400;line-height:1.2;margin:1.4em 0 .5em}.ssr-block h1{font-size:2rem;margin-top:0}.ssr-block h2{font-size:1.4rem}.ssr-block h3{font-size:1.05rem}.ssr-block a{color:#8c4422}.ssr-block ul{padding-left:1.2em}.ssr-block dt{font-weight:600;margin-top:.8em}.ssr-block dd{margin:0}</style>';

function ul(items) { return items.length ? '<ul>' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : ''; }

function propBlock(p, all) {
  const n = propName(p), d = p.details || {};
  const fp = fromPrice(p);
  const h = [];
  h.push('<div class="ssr-block" id="ssr-fallback">' + FB_STYLE);
  h.push('<h1>' + esc(n) + '</h1>');
  const lead = S(p.hook) || S(p.tagline);
  if (lead) h.push('<p><strong>' + esc(lead) + '</strong></p>');
  h.push('<p>' + esc((S(p.type) || 'Rare stay') + (propLoc(p) ? ' · ' + propLoc(p) : '')) + (fp ? ' · ' + esc(fp.text) : '') + '</p>');
  paras(p).forEach(function (t) { h.push('<p>' + esc(t) + '</p>'); });
  if (S(p.verdict)) h.push('<h2>The Bearing verdict</h2><p>' + esc(stripTags(p.verdict)) + '</p>');
  const incl = lines(p.inclusions);
  if (incl.length) h.push('<h2>What is included</h2>' + ul(incl));
  const rooms = (Array.isArray(p.rooms) ? p.rooms : []).filter(function (r) { return r && S(r.name); });
  if (rooms.length) {
    h.push('<h2>' + (NAUTICAL.test(S(p.type)) ? 'Cabins' : 'Rooms') + '</h2>');
    h.push(ul(rooms.map(function (r) {
      return S(r.name) + (money(r.price) ? ' — from ' + money(r.price) + ' per ' + (S(r.per) || 'night') : '') + (S(r.beds) ? ' · ' + S(r.beds) : '') + (S(r.size) ? ' · ' + S(r.size) + ' ' + (S(r.size_unit) || 'sqm') : '') + (S(r.description) ? '. ' + stripTags(r.description) : '');
    })));
  }
  const ex = Array.isArray(p.experiences) ? p.experiences : [];
  if (ex.length) { h.push('<h2>Experiences</h2><dl>' + ex.filter(function (e) { return e && S(e.title); }).map(function (e) { return '<dt>' + esc(e.title) + '</dt><dd>' + esc(stripTags(e.description)) + '</dd>'; }).join('') + '</dl>'); }
  const it = p.itinerary && Array.isArray(p.itinerary.days) ? p.itinerary.days : [];
  if (it.length) {
    h.push('<h2>' + esc(S(p.itinerary.headline) || 'Itinerary') + (S(p.itinerary.duration) ? ' (' + esc(S(p.itinerary.duration)) + ')' : '') + '</h2><dl>' + it.map(function (dd) { return '<dt>' + esc([S(dd.label), S(dd.title)].filter(Boolean).join(' — ')) + '</dt><dd>' + esc(stripTags(dd.desc)) + '</dd>'; }).join('') + '</dl>');
  }
  const facts = [];
  if (S(d.getting_there)) facts.push(['Getting there', d.getting_there]);
  if (S(d.season)) facts.push(['Best season', d.season]);
  if (S(d.year)) facts.push(['Built / restored', d.year]);
  if (S(d.awards)) facts.push(['Recognition', d.awards]);
  if (facts.length) h.push('<h2>At a glance</h2><dl>' + facts.map(function (f) { return '<dt>' + esc(f[0]) + '</dt><dd>' + esc(stripTags(f[1])) + '</dd>'; }).join('') + '</dl>');
  h.push('<h2>Frequently asked questions about ' + esc(n) + '</h2><dl>' + propFaq(p).map(function (qa) { return '<dt>' + esc(qa[0]) + '</dt><dd>' + esc(qa[1]) + '</dd>'; }).join('') + '</dl>');
  try {
    const rel = [];
    ARTICLES.filter(function (a) { return a.props && (a.props.indexOf(p.slug) >= 0 || (p.recSlug && a.props.indexOf(p.recSlug) >= 0)); }).forEach(function (a) {
      rel.push('<li><a href="/travel/' + a.slug + '">' + esc(a.title) + '</a></li>');
    });
    (all || []).filter(function (o) { return o.slug !== p.slug && S(o.country) && S(o.country) === S(p.country); }).slice(0, 4).forEach(function (o) {
      rel.push('<li><a href="' + propPath(o) + '">' + esc(propName(o)) + '</a> \u2014 ' + esc(S(o.type) || 'rare stay') + (propLoc(o) ? ', ' + esc(propLoc(o)) : '') + '</li>');
    });
    if (rel.length) h.push('<h2>Plan your trip to ' + esc(n) + '</h2><ul>' + rel.join('') + '</ul>');
  } catch (e) { /* related links are optional */ }
  h.push('<p><a href="/">The Bearing</a> · <a href="' + CAT[category(p)].path + '">All ' + CAT[category(p)].label.toLowerCase() + '</a> · <a href="/guides">Travel guides</a></p>');
  h.push('</div>');
  return h.join('\n');
}

function propGraph(p, all) {
  const cat = category(p), url = propUrl(p), n = propName(p), fp = fromPrice(p);
  const loc = propLoc(p);
  const images = [];
  try { (p.photos.hero || []).slice(0, 6).forEach(function (x) { const u = S(typeof x === 'string' ? x : x.url); if (u) images.push(u); }); } catch (e) { /* ignore */ }
  const entity = {
    '@type': cat === 'cruises' ? ['Product', 'TouristTrip'] : (cat === 'villas' ? ['LodgingBusiness', 'House'] : ['Hotel']),
    '@id': url + '#entity', name: n, url: url, description: propDesc(p), image: images.length ? images : undefined
  };
  if (cat !== 'cruises') {
    entity.address = { '@type': 'PostalAddress', addressRegion: S(p.region) || undefined, addressCountry: S(p.country) || undefined };
    if (fp) entity.priceRange = fp.text.replace(/^from /, 'From ').replace(/^rooms from /, 'From ');
  } else {
    entity.touristType = 'Luxury and expedition travellers';
    if (fp) { entity.offers = { '@type': 'Offer', priceCurrency: 'USD', price: String(parseFloat(String(p.price_from || (p.exclusive && p.exclusive.price)).replace(/[^0-9.]/g, '')) || ''), url: url, priceSpecification: { '@type': 'UnitPriceSpecification', priceCurrency: 'USD', unitText: 'night', price: String(parseFloat(String(p.price_from || (p.exclusive && p.exclusive.price)).replace(/[^0-9.]/g, '')) || '') } }; }
    if (S(p.region) || S(p.country)) entity.itinerary = { '@type': 'Place', name: loc };
  }
  if (p.coords && isFinite(parseFloat(p.coords.lat)) && isFinite(parseFloat(p.coords.lng))) {
    entity.geo = { '@type': 'GeoCoordinates', latitude: parseFloat(p.coords.lat), longitude: parseFloat(p.coords.lng) };
  }
  const am = lines(p.inclusions).slice(0, 12);
  if (am.length && cat !== 'cruises') entity.amenityFeature = am.map(function (a) { return { '@type': 'LocationFeatureSpecification', name: a, value: true }; });
  if (S(p.contact && p.contact.website)) entity.sameAs = [S(p.contact.website)];
  entity.provider = { '@id': SITE + '/#org' };
  const page = { '@type': 'WebPage', '@id': url + '#webpage', url: url, name: propTitle(p), description: propDesc(p), isPartOf: { '@id': SITE + '/#website' }, about: { '@id': url + '#entity' }, primaryImageOfPage: images[0] ? { '@type': 'ImageObject', url: images[0] } : undefined, dateModified: isoDate(p.updated_at) || undefined, breadcrumb: { '@id': url + '#crumbs' } };
  const crumbs = crumbLd([['Home', SITE + '/'], [CAT[cat].label, SITE + CAT[cat].path], [n, url]]);
  crumbs['@id'] = url + '#crumbs';
  return [orgLd(), siteLd(), page, entity, crumbs, faqLd(propFaq(p))];
}

// ── collection / index blocks ────────────────────────────────────────────────
function cardLi(p) {
  const fp = fromPrice(p);
  return '<li><a href="' + esc(propPath(p)) + '"><strong>' + esc(propName(p)) + '</strong></a> — ' + esc(S(p.type)) + (propLoc(p) ? ', ' + esc(propLoc(p)) : '') + '. ' + esc(clip(S(p.hook) || S(p.verdict), 190)) + (fp ? ' <em>(' + esc(fp.text) + ')</em>' : '') + '</li>';
}
function indexBlock(heading, intro, props, extra) {
  return '<section class="ssr-block" id="ssr-index">' + FB_STYLE + '<h2>' + esc(heading) + '</h2>' + (intro ? '<p>' + esc(intro) + '</p>' : '') + '<ul>' + props.map(cardLi).join('') + '</ul>' + (extra || '') + '</section>';
}
function itemListLd(url, name, props) {
  return { '@type': 'ItemList', '@id': url + '#list', name: name, numberOfItems: props.length, itemListElement: props.map(function (p, i) { return { '@type': 'ListItem', position: i + 1, url: propUrl(p), name: propName(p) }; }) };
}

// ── guides ───────────────────────────────────────────────────────────────────
function priceRange(props) {
  const v = props.map(function (p) { return p.pricing_model === 'exclusive' ? null : parseFloat(String(p.price_from).replace(/[^0-9.]/g, '')); }).filter(function (x) { return isFinite(x) && x > 0; });
  if (!v.length) return '';
  const lo = Math.min.apply(null, v), hi = Math.max.apply(null, v);
  return lo === hi ? money(lo) : money(lo) + ' to ' + money(hi);
}
function hasTag(p, re) { return (Array.isArray(p.tags) ? p.tags : []).concat(Array.isArray(p.details && p.details.tags) ? p.details.tags : []).some(function (t) { return re.test(String(t)); }); }
const THEMES = [
  { slug: 'river-cruises', title: 'Best boutique river cruises: Nile, Mekong, Amazon and Zambezi', test: function (p) { return /river|dahabiya|houseboat|barge/i.test(S(p.type)); }, intro: 'Small boats on great rivers — the Nile, the Mekong, the Amazon, the Zambezi. Every vessel in this guide carries a few dozen guests at most.' },
  { slug: 'expedition-yachts', title: 'Best expedition yachts and small-ship voyages', test: function (p) { return /expedition|yacht|dhow|coastal cruise/i.test(S(p.type)); }, intro: 'Remote coastlines reached by sea: Indonesia, the Galapagos, Svalbard, the Hebrides, the Lamu archipelago.' },
  { slug: 'private-islands', title: 'Best private island stays and island estates', test: function (p) { return /island/i.test(S(p.type)) || /\bisland\b/i.test(propName(p)) || /island/i.test(S(p.tag)); }, intro: 'Entire islands and island resorts — from the Scottish West Highlands to the Caribbean and the Pacific coast of Panama.' },
  { slug: 'safari-and-wildlife', title: 'Best safari and wildlife stays', test: function (p) { return /safari|conservancy/i.test(S(p.type) + ' ' + S(p.tag) + ' ' + S(p.hook)) || hasTag(p, /wildlife|safari/i); }, intro: 'Stays where the wildlife is the point — private conservancies, river safaris and expedition voyages.' },
  { slug: 'historic-villas-and-chateaux', title: 'Best historic villas, chateaux and country houses', test: function (p) { return /historic|ch[âa]teau|villa|estate|house|farm/i.test(S(p.type)); }, intro: 'Houses with a story — Astor’s Sorrento clifftop, a Palladian villa near Siena, a Val d’Oise chateau, Highland and Georgian country estates.' },
  { slug: 'best-caribbean-stays', title: 'Best luxury stays in the Caribbean', test: function (p) { return /^(rosewood-little-dix-bay|fleming-villa-goldeneye|ani-anguilla|calivigny-island)$/.test(S(p.slug)); }, intro: 'Four very different Caribbean stays: a Virgin Gorda resort, Ian Fleming\u2019s Jamaican estate, an Anguilla private resort and a private island off Grenada.' },
  { slug: 'best-remote-retreats', title: 'Best remote retreats: lodges and islands far from anywhere', test: function (p) { return /^(fogo-island-inn|deplar-farm|three-camel-lodge|dar-ahlam|islas-secas|eilean-shona-house|nihi-sumba)$/.test(S(p.slug)); }, intro: 'Stays that take real effort to reach, from a Newfoundland island and an Icelandic valley to the Gobi, a Moroccan oasis and a private Panamanian archipelago.' },
  { slug: 'best-stays-in-africa', title: 'Best luxury stays in Africa', test: function (p) { return /kenya|tanzania|botswana|namibia|egypt|morocco/i.test(S(p.country)); }, intro: 'Safari estates in Laikipia and the Serengeti, a Chobe river cruise, a Nile dahabiya and a Moroccan kasbah.' },
  { slug: 'family-friendly', title: 'Best family-friendly luxury stays', test: function (p) { return hasTag(p, /family/i) || /family/i.test(S(p.slug) + ' ' + S(p.name)); }, intro: 'Properties set up for travelling with children — without giving up the standard.' }
];
async function guideModel(env) {
  const props = await loadProps(env);
  const byCountry = {};
  props.forEach(function (p) { const c = S(p.country); if (c) (byCountry[c] = byCountry[c] || []).push(p); });
  const countries = Object.keys(byCountry).sort().map(function (c) { return { slug: slugify(c), name: c, props: byCountry[c] }; });
  const cats = ['cruises', 'hotels', 'villas'].map(function (k) { return { slug: k === 'cruises' ? 'luxury-cruises' : (k === 'hotels' ? 'rare-hotels' : 'private-villas'), key: k, title: k === 'cruises' ? 'Luxury cruises and small ships' : (k === 'hotels' ? 'Rare hotels and lodges' : 'Private villas and exclusive-use estates'), props: props.filter(function (p) { return category(p) === k; }) }; }).filter(function (c) { return c.props.length; });
  const themes = THEMES.map(function (t) { return { slug: t.slug, title: t.title, intro: t.intro, props: props.filter(t.test) }; }).filter(function (t) { return t.props.length >= 2; });
  return { props: props, countries: countries, cats: cats, themes: themes };
}
function guideShell(h1, intro, bodyHtml) {
  return '<div class="ssr-block guide" id="guide-body">' + FB_STYLE + '<style>.guide{font-family:Geist,system-ui,sans-serif;padding:0}.guide h1,.guide h2,.guide h3{font-family:\'Instrument Serif\',Georgia,serif}.guide h1{font-size:2.3rem}.guide li{margin-bottom:.6em}</style>' + '<h1>' + esc(h1) + '</h1>' + (intro ? '<p>' + esc(intro) + '</p>' : '') + bodyHtml + '</div>';
}
function guideCards(props) {
  return '<ul>' + props.map(function (p) {
    const d = p.details || {};
    return '<li style="margin-bottom:1em"><a href="' + esc(propPath(p)) + '"><strong>' + esc(propName(p)) + '</strong></a> — ' + esc(S(p.type)) + ', ' + esc(propLoc(p)) + '.<br>' + esc(clip(S(p.hook) || S(p.verdict), 240)) + (fromPrice(p) ? '<br><em>' + esc(fromPrice(p).text.replace(/^./, function (c) { return c.toUpperCase(); })) + '</em>' : '') + (S(d.season) ? '<br>Best time: ' + esc(clip(d.season, 140)) : '') + '</li>';
  }).join('') + '</ul>';
}
function listFaq(topic, props) {
  const names = props.map(propName);
  const items = [
    ['What are the best ' + topic + ' on The Bearing?', 'The Bearing currently lists ' + props.length + ': ' + names.join(', ') + '. Each is hand-selected and bookable with no extra fees.']
  ];
  const pr = priceRange(props);
  if (pr) items.push(['How much do ' + topic + ' cost?', 'Starting rates for the room-based properties in this guide run from ' + pr + ' per night. Exclusive-use villas are priced per night for the whole property — see each listing. These are “from” rates; your exact quote comes with an enquiry.']);
  items.push(['How do I book ' + topic + ' through The Bearing?', 'Open the property page and send an enquiry. The Bearing confirms availability with the property and a deposit secures the booking. The Bearing adds no booking fee on top of the property\u2019s own rate.']);
  return items;
}
function faqHtml(items) { return '<h2>Frequently asked questions</h2><dl>' + items.map(function (qa) { return '<dt>' + esc(qa[0]) + '</dt><dd>' + esc(qa[1]) + '</dd>'; }).join('') + '</dl>'; }

const SPECIAL = [
  { slug: 'best-time-to-go', title: 'Best time to go: season guide for every property' },
  { slug: 'starting-rates', title: 'Starting rates: what a rare stay costs' }
];
function table(head, rows) {
  return '<table style="width:100%;border-collapse:collapse;font-size:.92em"><thead><tr>' + head.map(function (h) { return '<th style="text-align:left;padding:8px 10px;border-bottom:2px solid #ddd">' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td style="padding:8px 10px;border-bottom:1px solid #eee;vertical-align:top">' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
}
function essentials(props) {
  const seen = {}, out = [];
  props.forEach(function (p) {
    (Array.isArray(p.know) ? p.know : []).forEach(function (k) {
      const l = S(k && k.label);
      if ((l === 'Visa & entry' || l === 'Currency') && S(k.text) && !seen[l]) { seen[l] = 1; out.push([l, stripTags(k.text), propName(p)]); }
    });
  });
  return out;
}
async function renderGuide(env, slug) {
  const m = await guideModel(env);
  const url = SITE + '/guides' + (slug ? '/' + slug : '');
  if (!slug) {
    const body = '<h2>By destination</h2><ul>' + m.countries.map(function (c) { return '<li><a href="/guides/' + c.slug + '">Luxury stays in ' + esc(c.name) + '</a> — ' + c.props.length + ' ' + (c.props.length === 1 ? 'property' : 'properties') + ': ' + esc(c.props.map(propName).join(', ')) + '</li>'; }).join('') + '</ul>' +
      '<h2>By kind of trip</h2><ul>' + m.cats.map(function (c) { return '<li><a href="/guides/' + c.slug + '">' + esc(c.title) + '</a> — ' + c.props.length + '</li>'; }).join('') + '</ul>' +
      '<h2>Quick references</h2><ul>' + SPECIAL.map(function (x) { return '<li><a href="/guides/' + x.slug + '">' + esc(x.title) + '</a></li>'; }).join('') + '</ul>' +
      '<h2>By theme</h2><ul>' + m.themes.map(function (t) { return '<li><a href="/guides/' + t.slug + '">' + esc(t.title) + '</a> — ' + t.props.length + '</li>'; }).join('') + '</ul>' +
      '<p><a href="/faq">Frequently asked questions</a> · <a href="/how-we-choose">How we choose</a> · <a href="/journal">The Journal</a></p>';
    const intro = 'The Bearing is a curated collection of ' + m.props.length + ' rare hotels, private villas and small-ship cruises across ' + m.countries.length + ' countries. Every property is hand-selected, and every booking is arranged with no extra fees. Start with a destination, a kind of trip or a theme.';
    return { title: 'Luxury Travel Guides: Rare Hotels, Villas & Cruises | The Bearing', desc: clip(intro, 158), url: url, body: guideShell('Luxury travel guides', intro, body), graph: [orgLd(), siteLd(), { '@type': 'CollectionPage', '@id': url + '#webpage', url: url, name: 'Luxury travel guides', isPartOf: { '@id': SITE + '/#website' } }, crumbLd([['Home', SITE + '/'], ['Guides', url]])] };
  }
  if (slug === 'best-time-to-go') {
    const rows = m.props.filter(function (p) { return S(p.details && p.details.season); }).sort(function (a, b) { return (S(a.country) + propName(a)).localeCompare(S(b.country) + propName(b)); });
    const intro = 'The best season for each of the ' + rows.length + ' properties on The Bearing, taken from our property notes \u2014 from Nile sailing to Komodo diving windows and Highland summers.';
    const body = table(['Property', 'Where', 'Best season'], rows.map(function (p) { return ['<a href="' + esc(propPath(p)) + '">' + esc(propName(p)) + '</a>', esc(propLoc(p)), esc(stripTags(p.details.season))]; }));
    const faq = [['When is the best time to go?', 'It depends on the property. ' + rows.slice(0, 6).map(function (p) { return propName(p) + ': ' + clip(p.details.season, 90); }).join(' \u00b7 ') + '. The full table is on this page.']];
    return { title: 'Best Time to Go: Season Guide for Rare Stays | The Bearing', desc: clip(intro, 158), url: url, body: guideShell('Best time to go', intro, body + faqHtml(faq) + '<p><a href="/guides">All guides</a></p>'), graph: [orgLd(), siteLd(), { '@type': 'WebPage', '@id': url + '#webpage', url: url, name: 'Best time to go', isPartOf: { '@id': SITE + '/#website' } }, crumbLd([['Home', SITE + '/'], ['Guides', SITE + '/guides'], ['Best time to go', url]]), faqLd(faq)] };
  }
  if (slug === 'starting-rates') {
    const priced = m.props.map(function (p) { return { p: p, fp: fromPrice(p), n: parseFloat(String((p.pricing_model === 'exclusive' && p.exclusive && p.exclusive.price) || p.price_from).replace(/[^0-9.]/g, '')) }; }).filter(function (x) { return x.fp && isFinite(x.n); });
    const rooms = priced.filter(function (x) { return x.p.pricing_model !== 'exclusive'; }).sort(function (a, b) { return a.n - b.n; });
    const whole = priced.filter(function (x) { return x.p.pricing_model === 'exclusive'; }).sort(function (a, b) { return a.n - b.n; });
    const intro = 'Starting rates for every property on The Bearing, in US dollars. Room-based stays are per night for a room or cabin; exclusive-use villas are per night for the whole property. These are \u201cfrom\u201d rates \u2014 the exact quote comes with your enquiry, and The Bearing adds no fees.';
    const row = function (x) { return ['<a href="' + esc(propPath(x.p)) + '">' + esc(propName(x.p)) + '</a>', esc(S(x.p.type)), esc(propLoc(x.p)), esc(x.fp.text.replace(/^./, function (c) { return c.toUpperCase(); }))]; };
    const body = '<h2>Rooms and cabins (per night)</h2>' + table(['Property', 'Type', 'Where', 'Starting rate'], rooms.map(row)) + '<h2>Exclusive-use villas and estates (whole property)</h2>' + table(['Property', 'Type', 'Where', 'Starting rate'], whole.map(row));
    const faq = [['How much does a luxury stay on The Bearing cost?', rooms.length ? 'Room-based stays start at ' + money(rooms[0].n) + ' per night (' + propName(rooms[0].p) + ') and run up to ' + money(rooms[rooms.length - 1].n) + ' per night (' + propName(rooms[rooms.length - 1].p) + ')' + (whole.length ? '; exclusive-use villas start at ' + money(whole[0].n) + ' per night for the whole property' : '') + '. These are starting rates; your exact quote comes with an enquiry.' : 'See the table on this page.']];
    return { title: 'Starting Rates: What a Rare Hotel, Villa or Cruise Costs | The Bearing', desc: clip(intro, 158), url: url, body: guideShell('Starting rates', intro, body + faqHtml(faq) + '<p><a href="/guides">All guides</a></p>'), graph: [orgLd(), siteLd(), { '@type': 'WebPage', '@id': url + '#webpage', url: url, name: 'Starting rates', isPartOf: { '@id': SITE + '/#website' } }, crumbLd([['Home', SITE + '/'], ['Guides', SITE + '/guides'], ['Starting rates', url]]), faqLd(faq)] };
  }
  const hit = m.countries.find(function (c) { return c.slug === slug; });
  const cat = m.cats.find(function (c) { return c.slug === slug; });
  const th = m.themes.find(function (t) { return t.slug === slug; });
  let name, props, intro, topic, title;
  if (hit) {
    name = 'Luxury stays in ' + hit.name; props = hit.props; topic = 'luxury stays in ' + hit.name;
    intro = 'The Bearing lists ' + props.length + ' hand-selected ' + (props.length === 1 ? 'property' : 'properties') + ' in ' + hit.name + ': ' + props.map(propName).join(', ') + '. Each has been hand-selected by our team and is bookable with no extra fees.';
    title = name + ': ' + props.length + ' Rare ' + (props.length === 1 ? 'Stay' : 'Stays') + ' | The Bearing';
  } else if (cat) {
    name = cat.title; props = cat.props; topic = cat.title.toLowerCase();
    intro = 'The Bearing currently lists ' + props.length + ' in this category: ' + props.map(propName).join(', ') + '.';
    title = name + ' | The Bearing';
  } else if (th) {
    name = th.title; props = th.props; topic = th.title.toLowerCase();
    intro = th.intro + ' ' + props.length + ' on The Bearing: ' + props.map(propName).join(', ') + '.';
    title = name + ' | The Bearing';
  } else return null;
  const faq = listFaq(topic, props);
  const ess = hit ? essentials(props) : [];
  const essHtml = ess.length ? '<h2>Travel essentials for ' + esc(hit.name) + '</h2><dl>' + ess.map(function (e) { return '<dt>' + esc(e[0]) + '</dt><dd>' + esc(e[1]) + '</dd>'; }).join('') + '</dl>' : '';
  const body = guideCards(props) + essHtml + faqHtml(faq) + '<p><a href="/guides">All guides</a> · <a href="/how-we-choose">How we choose</a> · <a href="/the-envoy">Ask The Envoy</a></p>';
  return { title: title, desc: clip(intro, 158), url: url, body: guideShell(name, intro, body), graph: [orgLd(), siteLd(), { '@type': 'CollectionPage', '@id': url + '#webpage', url: url, name: name, description: clip(intro, 300), isPartOf: { '@id': SITE + '/#website' } }, itemListLd(url, name, props), crumbLd([['Home', SITE + '/'], ['Guides', SITE + '/guides'], [name, url]]), faqLd(faq)] };
}

// ── FAQ page (about The Bearing itself — facts taken from site copy / code) ──
function siteFaq(count) {
  return [
    ['What is The Bearing?', 'The Bearing is a curated collection of rare hotels, private villas and small-ship cruises. We list ' + count + ' properties today, each hand-selected by our team, and every property comes with a private experience arranged through us.'],
    ['How does The Bearing choose what to list?', 'Six tests: it is genuinely hard to find; it is small by design; the people make it; it offers something private arranged for our guests; it costs you nothing extra; and we would go back. Large impersonal chains and properties that pay us a listing fee are not listed.'],
    ['Does booking through The Bearing cost extra?', 'No. The Bearing earns a commission from the property. The Bearing adds no fee on top of the property\u2019s own rate.'],
    ['How do I book?', 'Open any property page and send an enquiry. The Bearing confirms availability with the property, and a deposit paid online secures the booking. Rates shown are “from” rates; the exact quote comes with the enquiry.'],
    ['What is The Envoy?', 'The Envoy is The Bearing’s AI travel concierge. It answers questions about every property from our own notes and records, can check current public information such as entry requirements, and can pass your question to the property through an enquiry.'],
    ['What are Reserve Credits?', 'Reserve Credits give you 10% of every eligible Bearing booking back as credit toward a cruise. Credits are used in $1,000 steps, and at $4,000 your cabin on the Nile aboard Nour El Nil is on us. Bookings of Nour El Nil itself do not earn credits, and credits expire 24 months after your last earn.'],
    ['What is a Founding Member?', 'The first 1,000 guests to book through The Bearing earn Founding Member status permanently, with a numbered membership. There is no fee or subscription; status is earned when you pay the deposit on your first booking.'],
    ['What is the cancellation policy?', 'Cancellation terms are set by each property and shown in the property’s details and in your enquiry before you pay a deposit.'],
    ['Which destinations does The Bearing cover?', 'See our destination guides: /guides']
  ];
}
async function renderFaq(env) {
  const props = await loadProps(env);
  const items = siteFaq(props.length);
  const url = SITE + '/faq';
  const body = '<dl>' + items.map(function (qa) { return '<dt>' + esc(qa[0]) + '</dt><dd>' + esc(qa[1]).replace('/guides', '<a href="/guides">/guides</a>') + '</dd>'; }).join('') + '</dl><p><a href="/how-we-choose">How we choose</a> · <a href="/about">About</a> · <a href="/guides">Travel guides</a></p>';
  return { title: 'FAQ: Booking, Fees, Reserve Credits & The Envoy | The Bearing', desc: 'How The Bearing works: how we choose properties, why booking costs no extra, how enquiries and deposits work, Reserve Credits and Founding Member status.', url: url, body: guideShell('Frequently asked questions', 'Straight answers about how The Bearing works.', body), graph: [orgLd(), siteLd(), { '@type': 'WebPage', '@id': url + '#webpage', url: url, name: 'Frequently asked questions', isPartOf: { '@id': SITE + '/#website' } }, crumbLd([['Home', SITE + '/'], ['FAQ', url]]), faqLd(items.map(function (qa) { return [qa[0], qa[1].replace('/guides', SITE + '/guides')]; }))] };
}

// ── journal ──────────────────────────────────────────────────────────────────
function bodyParas(body) {
  return String(body || '').split(/\n{2,}/).map(function (t) { return stripTags(t.replace(/^\s*(>|#{1,6})\s*/, '')); }).filter(Boolean);
}
function articleBlock(a) {
  return '<article class="ssr-block" id="ssr-fallback">' + FB_STYLE + '<h1>' + esc(a.title) + '</h1>' + (S(a.kicker) ? '<p><em>' + esc(a.kicker) + '</em></p>' : '') + bodyParas(a.body).map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') + '<p><a href="/journal">More from The Journal</a></p></article>';
}
function articleGraph(a, props) {
  const url = SITE + '/journal-article?slug=' + encodeURIComponent(a.slug);
  const p = props.find(function (x) { return x.slug === a.property_slug; });
  const art = { '@type': 'Article', '@id': url + '#article', headline: S(a.title), description: clip(S(a.excerpt) || S(a.body), 200), image: S(a.hero) || undefined, datePublished: isoDate(a.date) || undefined, dateModified: isoDate(a.date) || undefined, author: { '@type': 'Organization', name: S(a.author) || ORG_NAME }, publisher: { '@id': SITE + '/#org' }, mainEntityOfPage: url, articleSection: S(a.category) || undefined };
  if (p) art.about = { '@type': 'Thing', name: propName(p), url: propUrl(p) };
  return [orgLd(), siteLd(), art, crumbLd([['Home', SITE + '/'], ['Journal', SITE + '/journal'], [S(a.title), url]])];
}


// ── travel articles (when to go / how to get there) ─────────────────────────
// Official destination / tourism-board sites (editorial outbound links on travel guides).
const OFFICIAL = {
  'fogo-island': [['Newfoundland and Labrador Tourism', 'https://www.newfoundlandlabrador.com/']],
  'svalbard': [['Visit Svalbard', 'https://en.visitsvalbard.com/']],
  'galapagos': [['Galápagos National Park Directorate', 'https://galapagos.gob.ec/']],
  'lamu': [['Magical Kenya (Kenya Tourism Board)', 'https://magicalkenya.com/']],
  'laikipia': [['Magical Kenya (Kenya Tourism Board)', 'https://magicalkenya.com/']],
  'sumba': [['Wonderful Indonesia', 'https://indonesia.travel/']],
  'raja-ampat': [['Wonderful Indonesia', 'https://indonesia.travel/']],
  'virgin-gorda': [['BVI Tourist Board', 'https://www.bvitourism.com/']],
  'italy': [['Italia.it (Italian Ministry of Tourism)', 'https://www.italia.it/en']],
  'serengeti': [['Tanzania Tourism Board', 'https://www.tanzaniatourism.go.tz/']],
  'chobe': [['Botswana Tourism Organisation', 'https://botswanatourism.co.bw/']],
  'mekong': [['Vietnam National Authority of Tourism', 'https://vietnam.travel/']],
  'peruvian-amazon': [['PromPerú, official Peru tourism', 'https://www.peru.travel/en']],
  'iceland': [['Visit Iceland', 'https://www.visiticeland.com/']],
  'morocco': [['Visit Morocco (Moroccan National Tourist Office)', 'https://www.visitmorocco.com/en']],
  'panama': [['Visit Panama (Panama Tourism Authority)', 'https://www.visitpanama.com/']],
  'scotland': [['VisitScotland', 'https://www.visitscotland.com/']],
  'england': [['Visit Somerset', 'https://www.visitsomerset.co.uk/']],
  'france': [['France.fr, official French tourism site', 'https://www.france.fr/en']],
  'jamaica': [['Visit Jamaica (Jamaica Tourist Board)', 'https://www.visitjamaica.com/']],
  'anguilla': [['Anguilla Tourist Board', 'https://www.ivisitanguilla.com/']],
  'grenada': [['Pure Grenada (Grenada Tourism Authority)', 'https://www.puregrenada.com/']]
};
function officialHtml(slug) {
  const k = Object.keys(OFFICIAL).find(function (x) { return slug.indexOf(x) === 0; });
  if (!k) return '';
  return '<h2>Official sources</h2><p>For current entry rules and visitor information, check the destination\u2019s own tourism site:</p><ul>' + OFFICIAL[k].map(function (l) { return '<li><a href="' + l[1] + '" rel="noopener" target="_blank">' + esc(l[0]) + '</a></li>'; }).join('') + '</ul>';
}
function articleHtml(a, props) {
  const body = a.body.map(function (b) { return typeof b === 'string' ? '<p>' + esc(b) + '</p>' : '<h2>' + esc(b.h) + '</h2>'; }).join('');
  const rel = a.props.map(function (sl) { return props.find(function (p) { return p.slug === sl || p.recSlug === sl; }); }).filter(Boolean);
  const relHtml = rel.length ? '<h2>The stay</h2>' + guideCards(rel) : '';
  return body + officialHtml(a.slug) + relHtml + '<p><a href="/travel">More travel guides</a> · <a href="/guides">Browse by destination</a></p>';
}
function renderTravel(props, slug) {
  if (!slug) {
    const body = '<ul>' + ARTICLES.map(function (a) { return '<li style="margin-bottom:1em"><a href="/travel/' + esc(a.slug) + '"><strong>' + esc(a.title) + '</strong></a><br>' + esc(a.dek) + '</li>'; }).join('') + '</ul>';
    const url = SITE + '/travel';
    return { title: 'Travel Guides: When to Go and How to Get There | The Bearing', desc: 'Practical guides to reaching and timing some of the world\u2019s most remote stays, from the Nile and the Galápagos to Svalbard, Sumba and the Gobi.', url: url, body: guideShell('When to go and how to get there', 'Plain, practical guides to the harder-to-reach places on The Bearing.', body), graph: [orgLd(), siteLd(), crumbLd([['Home', SITE + '/'], ['Travel guides', url]])] };
  }
  const a = ARTICLES.find(function (x) { return x.slug === slug; });
  if (!a) return null;
  const url = SITE + '/travel/' + a.slug;
  const art = { '@type': 'Article', '@id': url + '#article', headline: a.title, description: a.dek, datePublished: a.updated, dateModified: a.updated, author: { '@type': 'Organization', name: ORG_NAME }, publisher: { '@id': SITE + '/#org' }, mainEntityOfPage: url, about: { '@type': 'Place', name: a.place } };
  return { title: a.title + ' | The Bearing', desc: clip(a.dek + ' ' + a.body.filter(function (b) { return typeof b === 'string'; })[0], 158), url: url, body: guideShell(a.title, a.dek, articleHtml(a, props)), graph: [orgLd(), siteLd(), art, crumbLd([['Home', SITE + '/'], ['Travel guides', SITE + '/travel'], [a.title, url]])] };
}

// ── sitemap / llms / robots ─────────────────────────────────────────────────
const STATIC_PAGES = [
  ['/', 1.0, 'daily'], ['/hotels', 0.9, 'weekly'], ['/cruises', 0.9, 'weekly'], ['/villas', 0.9, 'weekly'], ['/search', 0.6, 'monthly'],
  ['/journal', 0.8, 'weekly'], ['/guides', 0.8, 'weekly'], ['/faq', 0.7, 'monthly'], ['/how-we-choose', 0.7, 'monthly'], ['/about', 0.6, 'monthly'],
  ['/the-envoy', 0.6, 'monthly'], ['/founding-member', 0.6, 'monthly']
];
async function sitemapXml(env) {
  const m = await guideModel(env);
  const arts = await loadJournal(env, true);
  const u = [];
  const add = function (loc, pri, freq, mod, img) { u.push('<url><loc>' + esc(loc) + '</loc>' + (mod ? '<lastmod>' + mod + '</lastmod>' : '') + '<changefreq>' + freq + '</changefreq><priority>' + pri.toFixed(1) + '</priority>' + (img ? '<image:image><image:loc>' + esc(img) + '</image:loc></image:image>' : '') + '</url>'); };
  STATIC_PAGES.forEach(function (s) { add(SITE + s[0], s[1], s[2]); });
  m.props.forEach(function (p) { add(propUrl(p), 0.8, 'weekly', isoDate(p.updated_at), heroUrl(p)); });
  m.countries.forEach(function (c) { add(SITE + '/guides/' + c.slug, 0.6, 'weekly'); });
  m.cats.forEach(function (c) { add(SITE + '/guides/' + c.slug, 0.6, 'weekly'); });
  m.themes.forEach(function (t) { add(SITE + '/guides/' + t.slug, 0.6, 'weekly'); });
  SPECIAL.forEach(function (x) { add(SITE + '/guides/' + x.slug, 0.7, 'weekly'); });
  add(SITE + '/travel', 0.7, 'weekly');
  ARTICLES.forEach(function (a) { add(SITE + '/travel/' + a.slug, 0.7, 'monthly', a.updated); });
  arts.forEach(function (a) { add(SITE + '/journal-article?slug=' + encodeURIComponent(a.slug), 0.6, 'monthly', isoDate(a.date), S(a.hero)); });
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' + u.join('\n') + '\n</urlset>\n';
}
function robotsTxt() {
  const dis = ['/api/', '/admin-', '/pp-', '/my-account', '/settings', '/preferences', '/saved', '/bookings', '/conversations', '/seed-'];
  return 'User-agent: *\nAllow: /\n' + dis.map(function (d) { return 'Disallow: ' + d; }).join('\n') + '\n\n# AI search / retrieval crawlers are welcome\n' +
    ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'Claude-User', 'Claude-SearchBot', 'Applebot', 'DuckAssistBot', 'MistralAI-User'].map(function (b) { return 'User-agent: ' + b + '\nAllow: /\n' + dis.map(function (d) { return 'Disallow: ' + d; }).join('\n') + '\n'; }).join('\n') +
    '\nSitemap: ' + SITE + '/sitemap.xml\n';
}
async function llmsTxt(env) {
  const m = await guideModel(env);
  const arts = await loadJournal(env, true);
  const L = [];
  L.push('# The Bearing');
  L.push('');
  L.push('> The Bearing (thebearing.io) is a curated collection of ' + m.props.length + ' rare hotels, private villas and small-ship cruises in ' + m.countries.length + ' countries. Every property is hand-selected; every booking is arranged privately with no booking fees (The Bearing earns a commission from the property and adds nothing to its rate). Bookings start with an enquiry; a deposit confirms the trip. Its AI concierge, The Envoy, answers questions about each property.');
  L.push('');
  L.push('Key facts: rates shown are "from" starting rates in USD; exclusive-use villas are priced per night for the whole property; Reserve Credits return 10% of eligible bookings toward a free cabin on the Nile cruise Nour El Nil at $4,000.');
  [['cruises', 'Cruises and small ships'], ['hotels', 'Hotels and lodges'], ['villas', 'Villas and exclusive-use estates']].forEach(function (c) {
    const ps = m.props.filter(function (p) { return category(p) === c[0]; });
    if (!ps.length) return;
    L.push(''); L.push('## ' + c[1]); L.push('');
    ps.forEach(function (p) { L.push('- [' + propName(p) + '](' + propUrl(p) + '): ' + (S(p.type) ? S(p.type) + ', ' : '') + propLoc(p) + '. ' + clip(S(p.hook) || S(p.verdict), 200) + (fromPrice(p) ? ' (' + fromPrice(p).text + ')' : '')); });
  });
  L.push(''); L.push('## Guides'); L.push('');
  m.countries.forEach(function (c) { L.push('- [Luxury stays in ' + c.name + '](' + SITE + '/guides/' + c.slug + '): ' + c.props.map(propName).join(', ')); });
  m.cats.concat(m.themes).forEach(function (c) { L.push('- [' + c.title + '](' + SITE + '/guides/' + c.slug + '): ' + c.props.length + ' properties'); });
  SPECIAL.forEach(function (x) { L.push('- [' + x.title + '](' + SITE + '/guides/' + x.slug + ')'); });
  ARTICLES.forEach(function (a) { L.push('- [' + a.title + '](' + SITE + '/travel/' + a.slug + '): ' + a.dek); });
  if (arts.length) {
    L.push(''); L.push('## The Journal'); L.push('');
    arts.forEach(function (a) { L.push('- [' + S(a.title) + '](' + SITE + '/journal-article?slug=' + encodeURIComponent(a.slug) + '): ' + clip(S(a.excerpt) || S(a.body), 160)); });
  }
  L.push(''); L.push('## About'); L.push('');
  L.push('- [FAQ](' + SITE + '/faq): how booking, fees, Reserve Credits and The Envoy work');
  L.push('- [How we choose](' + SITE + '/how-we-choose): the six tests every property must pass');
  L.push('- [About](' + SITE + '/about): our story');
  L.push('- [Full text of every listing](' + SITE + '/llms-full.txt): complete property facts, FAQs and journal articles in one file');
  return L.join('\n') + '\n';
}
async function llmsFull(env) {
  const m = await guideModel(env);
  const arts = await loadJournal(env, true);
  const L = [];
  L.push('# The Bearing — full content'); L.push('');
  L.push('Curated rare hotels, private villas and small-ship cruises. Source: ' + SITE + '. Rates are "from" starting rates in USD. Index: ' + SITE + '/llms.txt'); L.push('');
  m.props.forEach(function (p) {
    const d = p.details || {};
    L.push('## ' + propName(p)); L.push('');
    L.push('URL: ' + propUrl(p));
    L.push('Type: ' + S(p.type) + ' | Location: ' + propLoc(p) + (S(p.airport) ? ' | Airport: ' + S(p.airport) : ''));
    if (fromPrice(p)) L.push('Price: ' + fromPrice(p).text);
    if (S(p.hook)) { L.push(''); L.push(stripTags(p.hook)); }
    paras(p).forEach(function (t) { L.push(''); L.push(t); });
    if (S(p.verdict)) { L.push(''); L.push('The Bearing verdict: ' + stripTags(p.verdict)); }
    const incl = lines(p.inclusions); if (incl.length) { L.push(''); L.push('Included: ' + incl.join('; ') + '.'); }
    (Array.isArray(p.rooms) ? p.rooms : []).filter(function (r) { return r && S(r.name); }).forEach(function (r) { L.push('- Room/cabin: ' + S(r.name) + (money(r.price) ? ', from ' + money(r.price) + ' per ' + (S(r.per) || 'night') : '') + (S(r.beds) ? ', ' + S(r.beds) : '') + (S(r.description) ? '. ' + stripTags(r.description) : '')); });
    (Array.isArray(p.experiences) ? p.experiences : []).filter(function (e) { return e && S(e.title); }).forEach(function (e) { L.push('- Experience: ' + S(e.title) + '. ' + stripTags(e.description)); });
    if (S(d.getting_there)) L.push('Getting there: ' + stripTags(d.getting_there));
    if (S(d.season)) L.push('Best season: ' + stripTags(d.season));
    L.push(''); L.push('Q&A:');
    propFaq(p).forEach(function (qa) { L.push('- Q: ' + qa[0]); L.push('  A: ' + qa[1]); });
    L.push('');
  });
  ARTICLES.forEach(function (a) { L.push('## Travel guide: ' + a.title); L.push(''); L.push('URL: ' + SITE + '/travel/' + a.slug); L.push(''); L.push(a.body.map(function (b) { return typeof b === 'string' ? b : '### ' + b.h; }).join('\n\n')); L.push(''); });
  arts.forEach(function (a) { L.push('## Journal: ' + S(a.title)); L.push(''); L.push('URL: ' + SITE + '/journal-article?slug=' + encodeURIComponent(a.slug)); L.push(''); L.push(bodyParas(a.body).join('\n\n')); L.push(''); });
  L.push('## FAQ'); L.push('');
  siteFaq(m.props.length).forEach(function (qa) { L.push('- Q: ' + qa[0]); L.push('  A: ' + qa[1]); });
  return L.join('\n') + '\n';
}

// ── router ───────────────────────────────────────────────────────────────────
async function fetchAsset(env, request, path) {
  let r = await env.ASSETS.fetch(new Request(new URL(path, request.url).toString(), { method: 'GET', headers: request.headers, redirect: 'manual' }));
  let hops = 0;
  while (r.status >= 300 && r.status < 400 && r.headers.get('location') && hops++ < 3) {
    r = await env.ASSETS.fetch(new Request(new URL(r.headers.get('location'), request.url).toString(), { method: 'GET', headers: request.headers, redirect: 'manual' }));
  }
  return r;
}
// v81ag: unknown slug -> real 404 + noindex (the page shell still renders its own "not found" message)
async function notFoundPage(env, request, assetPath) {
  const res = await fetchAsset(env, request, assetPath);
  if (!res.ok) return null;
  let html = await res.text();
  html = applyHead(html, { title: 'Page not found | The Bearing', desc: 'This page could not be found.', url: request.url, noindex: true, graph: null });
  return htmlResp(html, 404, request);
}
function htmlResp(html, status, request) {
  return new Response(request.method === 'HEAD' ? null : html, { status: status || 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' } });
}
function textResp(body, type, request) {
  return new Response(request.method === 'HEAD' ? null : body, { headers: { 'content-type': type, 'cache-control': 'public, max-age=3600' } });
}

const LISTING = { '/hotels': 'hotels', '/hotels.html': 'hotels', '/cruises': 'cruises', '/cruises.html': 'cruises', '/villas': 'villas', '/villas.html': 'villas' };

export async function handleSeo(request, env, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  if (!env || !env.DOSSIERS || !env.ASSETS) return null;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (path === '/collections' || path === '/collections.html') return Response.redirect(SITE + '/guides', 301);
    if (path === '/api/site-stats') {
      const ps = await loadProps(env);
      const cs = {}; ps.forEach(function (p) { if (S(p.country)) cs[p.country] = 1; });
      return new Response(JSON.stringify({ total: ps.length, hotels: ps.filter(function (p) { return category(p) === 'hotels'; }).length, cruises: ps.filter(function (p) { return category(p) === 'cruises'; }).length, villas: ps.filter(function (p) { return category(p) === 'villas'; }).length, countries: Object.keys(cs).length }), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' } });
    }
    if (path === '/api/ratings') {
      const slug = url.searchParams.get('slug') || '';
      const hdr = { 'content-type': 'application/json', 'cache-control': 'no-store' };
      const raw = slug ? await env.DOSSIERS.get(slug + ':property') : null;
      if (!raw) return new Response('{"error":"not found"}', { status: 404, headers: hdr });
      let p; try { p = JSON.parse(raw); } catch (e) { return new Response('{"error":"bad record"}', { status: 500, headers: hdr }); }
      if (String(p.status || '').toLowerCase() !== 'live') return new Response('{"error":"not found"}', { status: 404, headers: hdr });
      p.slug = p.slug || slug;
      let out;
      const diag = !!url.searchParams.get('diag');
      const gr = await googleRating(env, slug, p).catch(function (e) { return { configured: true, error: String(e && e.message || e) }; });
      const tr = await tripadvisorRating(env, slug, p, diag).catch(function (e) { return { configured: true, error: String(e && e.message || e) }; });
      out = Object.assign({}, gr, { tripadvisor: tr.tripadvisor || null });
      if (diag) { out.ta = tr; if (gr.error) out.key = keyInfo(env); }
      return new Response(JSON.stringify(out), { headers: hdr });
    }
    if (path === '/robots.txt') return textResp(robotsTxt(), 'text/plain; charset=utf-8', request);
    if (path === '/sitemap.xml') return textResp(await sitemapXml(env), 'application/xml; charset=utf-8', request);
    if (path === '/llms.txt') return textResp(await llmsTxt(env), 'text/plain; charset=utf-8', request);
    if (path === '/llms-full.txt') return textResp(await llmsFull(env), 'text/plain; charset=utf-8', request);

    // guides + faq are fully generated pages inside the shared template (guide.html)
    if (path === '/travel' || path.indexOf('/travel/') === 0 || path === '/guides' || path.indexOf('/guides/') === 0 || path === '/faq') {
      const isT = path === '/travel' || path.indexOf('/travel/') === 0;
      const g = isT ? renderTravel(await loadProps(env), path === '/travel' ? '' : path.slice(8)) : (path === '/faq' ? await renderFaq(env) : await renderGuide(env, path === '/guides' ? '' : path.slice(8)));
      if (!g) return null;
      const tpl = await fetchAsset(env, request, '/guide');
      if (!tpl.ok) return null;
      let html = await tpl.text();
      html = applyHead(html, { title: g.title, desc: g.desc, url: g.url, graph: g.graph });
      html = html.replace('<div class="prose-wrap" id="guide-root"></div>', '<div class="prose-wrap" id="guide-root">' + g.body + '</div>');
      return htmlResp(html, 200, request);
    }

    if (path === '/property' || path === '/property.html') {
      const slug = url.searchParams.get('slug') || '';
      if (!slug) return await notFoundPage(env, request, '/property');
      const raw = await env.DOSSIERS.get(slug + ':property');
      if (!raw) {
        // v81ag: an old/stale slug 301s to the real page; anything else is a real 404 (was a 200 soft-404)
        const hit = (await loadProps(env)).find(function (q) { return q.recSlug === slug; });
        if (hit) return new Response(null, { status: 301, headers: { location: propPath(hit) } });
        return await notFoundPage(env, request, '/property');
      }
      let p; try { p = JSON.parse(raw); } catch (e) { return null; }
      p.slug = p.slug || slug;
      const live = String(p.status || '').toLowerCase() === 'live';
      const res = await fetchAsset(env, request, '/property');
      if (!res.ok) return null;
      let html = await res.text();
      const pu = propUrl(p);
      html = applyHead(html, { title: propTitle(p), desc: propDesc(p), url: pu, image: heroUrl(p), ogType: 'website', noindex: !live, graph: live ? propGraph(p) : null });
      html = appendBody(html, propBlock(p, await loadProps(env)));
      return htmlResp(html, 200, request);
    }

    if (path === '/journal-article' || path === '/journal-article.html') {
      const slug = url.searchParams.get('slug') || '';
      if (!slug) return await notFoundPage(env, request, '/journal-article');
      const raw = await env.DOSSIERS.get('journal:' + slug);
      if (!raw) return await notFoundPage(env, request, '/journal-article');
      let a; try { a = JSON.parse(raw); } catch (e) { return null; }
      if (a.status !== 'published') return null;
      a.slug = a.slug || slug;
      const props = await loadProps(env);
      const res = await fetchAsset(env, request, '/journal-article');
      if (!res.ok) return null;
      let html = await res.text();
      html = applyHead(html, { title: S(a.title) + ' | The Journal · The Bearing', desc: clip(S(a.excerpt) || S(a.body), 158), url: SITE + '/journal-article?slug=' + encodeURIComponent(slug), image: S(a.hero), ogType: 'article', graph: articleGraph(a, props) });
      html = appendBody(html, articleBlock(a));
      return htmlResp(html, 200, request);
    }

    if (LISTING[path]) {
      const key = LISTING[path];
      const props = (await loadProps(env)).filter(function (p) { return category(p) === key; });
      const res = await fetchAsset(env, request, '/' + key);
      if (!res.ok) return null;
      let html = await res.text();
      const u = SITE + CAT[key].path;
      const desc = 'Every ' + CAT[key].noun + ' on The Bearing, hand-selected: ' + props.map(propName).join(', ') + '.';
      const title = (key === 'cruises' ? 'Luxury Boutique Cruises & Small Ships' : key === 'hotels' ? 'Rare Hotels, Lodges & Country Estates' : 'Private Villas & Exclusive-Use Estates') + ' | The Bearing';
      html = applyHead(html, { title: title, desc: clip(desc, 158), url: u, image: props[0] ? heroUrl(props[0]) : '', graph: [orgLd(), siteLd(), { '@type': 'CollectionPage', '@id': u + '#webpage', url: u, name: CAT[key].label + ' — The Bearing', isPartOf: { '@id': SITE + '/#website' } }, itemListLd(u, CAT[key].label, props), crumbLd([['Home', SITE + '/'], [CAT[key].label, u]])] });
      html = appendBody(html, indexBlock('All ' + CAT[key].label.toLowerCase() + ' on The Bearing', 'Every property below is hand-selected and bookable with no extra fees.', props, '<p><a href="/guides">Browse travel guides</a> · <a href="/faq">FAQ</a></p>'));
      return htmlResp(html, 200, request);
    }

    if (path === '/' || path === '/index.html') {
      const props = await loadProps(env);
      const res = await fetchAsset(env, request, '/');
      if (!res.ok) return null;
      let html = await res.text();
      const desc = 'The Bearing is a curated collection of ' + props.length + ' rare hotels, private villas and small-ship cruises — every property hand-selected, every stay arranged privately, no extra fees.';
      html = applyHead(html, { title: 'The Bearing — Rare Hotels, Private Villas & Boutique Cruises', desc: desc, url: SITE + '/', image: props[0] ? heroUrl(props[0]) : '', graph: [orgLd(), siteLd(), { '@type': 'WebPage', '@id': SITE + '/#webpage', url: SITE + '/', name: 'The Bearing', isPartOf: { '@id': SITE + '/#website' } }, itemListLd(SITE + '/', 'The Bearing collection', props)] });
      html = appendBody(html, indexBlock('The collection', desc, props, '<p><a href="/guides">Travel guides</a> · <a href="/faq">FAQ</a> · <a href="/how-we-choose">How we choose</a> · <a href="/journal">The Journal</a></p>'));
      return htmlResp(html, 200, request);
    }

    if (path === '/journal' || path === '/journal.html') {
      const arts = await loadJournal(env, true);
      const res = await fetchAsset(env, request, '/journal');
      if (!res.ok) return null;
      let html = await res.text();
      const u = SITE + '/journal';
      html = applyHead(html, { title: 'The Journal — Stories from Rare Places | The Bearing', desc: 'Editorial stories from The Bearing: the Nile before dawn, Lake Como without a road, Iceland’s hidden valley and other rare places.', url: u, graph: [orgLd(), siteLd(), { '@type': 'CollectionPage', '@id': u + '#webpage', url: u, name: 'The Journal', isPartOf: { '@id': SITE + '/#website' } }, crumbLd([['Home', SITE + '/'], ['Journal', u]])] });
      html = appendBody(html, '<section class="ssr-block" id="ssr-index">' + FB_STYLE + '<h2>All stories</h2><ul>' + arts.map(function (a) { return '<li><a href="/journal-article?slug=' + esc(encodeURIComponent(a.slug)) + '"><strong>' + esc(a.title) + '</strong></a> — ' + esc(clip(S(a.excerpt) || S(a.body), 180)) + '</li>'; }).join('') + '</ul></section>');
      return htmlResp(html, 200, request);
    }
  } catch (e) {
    console.error('[seo] ' + path + ' failed:', e && (e.stack || e.message));
    return null; // never break the page: fall through to the static asset
  }
  return null;
}

export const _test = { propGraph, propFaq, sitemapXml, llmsTxt, llmsFull, robotsTxt, renderGuide, renderFaq, applyHead, category, slugify };
