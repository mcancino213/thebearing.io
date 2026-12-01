# Property seeds (v78a collection build-out)
Source-of-truth specs for the 30-property launch collection. Each property:
- `<slug>.spec.json` — compact spec (edit this, regenerate payload with `node docs/gen-property.mjs`)
- `<slug>.payload.json` — full /api/property POST body incl. __editorSnapshot
- `<slug>.dossier.txt` — 61-line dossier (exact editor labels, one per line)

Seeding (from an admin-authenticated browser console on thebearing.io):
  const s='aqua-nera';
  const P=await fetch('/docs/seeds/'+s+'.payload.json').then(r=>r.json());
  await fetch('/api/property',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(P)});
  const D=await fetch('/docs/seeds/'+s+'.dossier.txt').then(r=>r.text());
  await fetch('/api/dossier',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:s,dossier:D})});
