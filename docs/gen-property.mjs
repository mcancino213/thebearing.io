#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// gen-property.mjs (v78a) — builds a complete /api/property payload from a
// compact spec, INCLUDING the __editorSnapshot the admin editor hydrates from.
// Written for the 30-property collection build-out; mirrors the structure the
// editor itself saves (reference record: zambezi-queen-by-mantis, Oct 2026).
//
//   import { buildProperty } from './gen-property.mjs';
//   const { slug, property } = buildProperty(spec);
//
// The spec is a plain object; every field optional unless marked. See SPEC
// FIELDS below. Photos are passed as already-re-hosted CF Images URLs
// (use /api/upload-from-url first).
// ─────────────────────────────────────────────────────────────────────────────

const S = (v) => (v === undefined || v === null) ? '' : String(v);

export function buildProperty(spec) {
  const slug = S(spec.slug).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!slug || !spec.name) throw new Error('spec.name and spec.slug required');

  // v78d: position is an object-position CSS value, not an index — the page
  // feeds it straight into the hero <img> style. Specs may pass photos.hero as
  // ["url",...] or [{url, position:'center 30%'},...]; default 'center'.
  const heroArr = (spec.photos?.hero || []).map((u) =>
    typeof u === 'string' ? { url: u, position: 'center' } : { url: u.url, position: u.position || 'center' });
  const galArr = (spec.photos?.gallery || []).map((u) =>
    typeof u === 'string' ? { url: u, position: 'center' } : { url: u.url, position: u.position || 'center' });
  const rooms = (spec.rooms || []).map((r) => ({
    name: S(r.name), type: S(r.type || 'Suite'), price: S(r.price), per: S(r.per || 'night'),
    size: S(r.size), size_unit: S(r.size_unit || 'sqm'), beds: S(r.beds),
    max_occupancy: S(r.max_occupancy), description: S(r.description),
    photos: (r.photos || []),
  }));
  const stats = (spec.stats || []).map((s) => ({ value: S(s.value), label: S(s.label) }));
  const inclusions = spec.inclusions || [];
  const tags = spec.tags || [];
  const ex = spec.exclusive || null;

  const property = {
    commission_pct: Number(spec.commission_pct || 20),
    booking_type: S(spec.booking_type || 'enquiry'),
    price_indicator: S(spec.price_indicator),
    partner_emails: [], partnerUserIds: [], experiences: [],
    name: S(spec.name), slug,
    type: S(spec.type), status: S(spec.status || 'live'),
    country: S(spec.country), region: S(spec.region), airport: S(spec.airport),
    tag: S(spec.tag), hook: S(spec.hook), experiential: 'false',
    render: {
      location_line: S(spec.location_line), duration_tagline: S(spec.duration_tagline),
      type_pill: S(spec.type_pill || spec.type), rating: S(spec.rating), reviews: S(spec.reviews),
      verified: 'false', stats,
    },
    coords: { lat: S(spec.lat), lng: S(spec.lng) },
    overview: { p1: S(spec.p1), p2: S(spec.p2), p3: S(spec.p3), body: S(spec.body) },
    verdict: S(spec.verdict),
    quote: { text: S(spec.quote?.text), attribution: S(spec.quote?.attribution) },
    lens: 'null',
    inclusions,
    photos: { hero: heroArr, gallery: galArr },
    pricing_model: ex ? 'exclusive' : 'rooms',
    ...(ex ? { exclusive: {
        sleeps: S(ex.sleeps), bedrooms: S(ex.bedrooms), baths: S(ex.baths),
        price: S(ex.price), per: S(ex.per || 'night'), min_nights: S(ex.min_nights),
        staff: S(ex.staff), oneline: S(ex.oneline),
      }, price_from: S(ex.price) } : {}),
    rooms,
    ...(rooms.length && !ex ? { price_from: S(Math.min(...rooms.map(r => parseInt(String(r.price).replace(/[^0-9]/g, ''), 10) || 1e9))) } : {}),
    commission_rate: S(spec.commission_rate || '10'),
    cancellation: S(spec.cancellation || 'Flexible — see enquiry'),
    details: {
      total_rooms: S(spec.total_rooms ?? rooms.length), max_guests: S(spec.max_guests),
      year: S(spec.year), awards: S(spec.awards), season: S(spec.season),
      getting_there: S(spec.getting_there), tags,
    },
    private_access: {
      name: S(spec.private_access?.name), description: S(spec.private_access?.description),
      bullets: (spec.private_access?.bullets || []).slice(0, 3), photo: S(spec.private_access?.photo),
    },
    contact: {
      name: S(spec.contact?.name || 'Reservations'), title: S(spec.contact?.title),
      email: S(spec.contact?.email), phone: S(spec.contact?.phone),
      website: S(spec.contact?.website), ical: '',
    },
    seo: {
      meta_title: S(spec.meta_title || `${spec.name} — ${spec.type} · TheBearing`),
      meta_description: S(spec.meta_description || spec.hook),
    },
    itinerary: 'null', notes: '',
    updated_at: new Date().toISOString(),
  };

  // __editorSnapshot — exactly the keys propSnapshot() captures, so the
  // editor reloads every field. Mirrors the reference record's key set.
  const snap = {
    'f-commission-pct': property.commission_pct, 'f-booking-type': property.booking_type,
    'f-price-indicator': property.price_indicator, 'f-partner-email-input': '', 'f-partner-user-id-input': '',
    'f-name': property.name, 'f-type': property.type, 'f-experiential': 'false',
    'f-country': property.country, 'f-region': property.region, 'f-airport': property.airport,
    'f-tag': property.tag, 'f-status': property.status, 'f-hook': property.hook,
    'f-location-line': property.render.location_line, 'f-coord-lat': property.coords.lat,
    'f-coord-lng': property.coords.lng, 'f-duration-tagline': property.render.duration_tagline,
    'f-type-pill': property.render.type_pill, 'f-rating': property.render.rating,
    'f-reviews': property.render.reviews, 'f-verified': 'false',
    'f-desc-short': property.overview.p1, 'f-desc-p2': property.overview.p2,
    'f-desc-p3': property.overview.p3, 'f-desc-long': property.overview.body,
    'f-verdict': property.verdict, 'f-quote-text': property.quote.text,
    'f-quote-attr': property.quote.attribution,
    'f-access-name': property.private_access.name, 'f-access-desc': property.private_access.description,
    'f-access-b1': S(property.private_access.bullets[0]), 'f-access-b2': S(property.private_access.bullets[1]),
    'f-access-b3': S(property.private_access.bullets[2]), 'f-access-photo': property.private_access.photo,
    'f-pricing-model': property.pricing_model,
    'f-ex-sleeps': S(ex?.sleeps), 'f-ex-bedrooms': S(ex?.bedrooms), 'f-ex-baths': S(ex?.baths),
    'f-ex-price': S(ex?.price), 'f-ex-per': S(ex?.per || 'night'), 'f-ex-minnights': S(ex?.min_nights),
    'f-ex-staff': S(ex?.staff), 'f-ex-oneline': S(ex?.oneline),
    'f-commission': property.commission_rate, 'f-cancel': property.cancellation,
    'f-itin-duration': '', 'f-itin-headline': '', 'f-itin-note': '',
    'f-stat1-val': S(stats[0]?.value), 'f-stat1-label': S(stats[0]?.label),
    'f-stat2-val': S(stats[1]?.value), 'f-stat2-label': S(stats[1]?.label),
    'f-stat3-val': S(stats[2]?.value), 'f-stat3-label': S(stats[2]?.label),
    'f-stat4-val': S(stats[3]?.value), 'f-stat4-label': S(stats[3]?.label),
    'f-rcount': property.details.total_rooms, 'f-maxg': property.details.max_guests,
    'f-year': property.details.year, 'f-awards': property.details.awards,
    'f-season': property.details.season, 'f-getting-there': property.details.getting_there,
    'f-inclusions': inclusions.join('\n'),
    'f-cname': property.contact.name, 'f-ctitle': property.contact.title,
    'f-cemail': property.contact.email, 'f-cphone': property.contact.phone,
    'f-website': property.contact.website, 'f-ical': '', 'f-notes': '',
    'f-slug': slug, 'f-meta-title': property.seo.meta_title, 'f-meta-desc': property.seo.meta_description,
    'f-h1': S(heroArr[0]?.url),
    __tags: tags, __roomCount: String(rooms.length), __lensExperts: [],
    '__pg_hero': JSON.stringify(heroArr), '__pg_gallery': JSON.stringify(galArr),
    '__pg_access': JSON.stringify(property.private_access.photo ? [{ url: property.private_access.photo, position: 0 }] : []),
  };
  rooms.forEach((r, i) => {
    snap[`__room-${i + 1}`] = {
      rn: r.name, rt: r.type, rp: r.price, ru: r.per, rd: r.description,
      rsz: r.size, rszunit: r.size_unit, rbed: r.beds, rocc: r.max_occupancy, photos: r.photos,
    };
    snap[`__pg_room-${i + 1}`] = JSON.stringify((r.photos || []).map((u, j) => ({ url: u, position: j })));
  });
  property.__editorSnapshot = snap;

  return { slug, property };
}

// CLI: node docs/gen-property.mjs spec.json > payload.json
if (import.meta.url === `file://${process.argv[1]}`) {
  const fs = await import('node:fs');
  const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const out = buildProperty(spec);
  process.stdout.write(JSON.stringify(out));
}
