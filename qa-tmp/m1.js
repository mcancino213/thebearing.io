window.MQA = (function () {
  const M = { results: [], cur: null, done: false, links: {}, linkStatus: {} };
  function sel(e) { return (e.tagName || '').toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''); }
  function audit(W, url) {
    const D = W.document, vw = W.innerWidth, o = { url, title: D.title.slice(0, 50), vw, overflowX: D.documentElement.scrollWidth - vw, bodyH: D.documentElement.scrollHeight, offenders: [], narrow: [], clipped: [], imgs: { total: 0, broken: [], squashed: [] }, tinyTap: 0, tinyText: 0, empty: false };
    const inHScroll = (e) => { let p = e.parentElement; while (p && p !== D.body) { const cs = W.getComputedStyle(p); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.scrollWidth > p.clientWidth + 2) return true; p = p.parentElement; } return false; };
    const seenOff = {}, seenNar = {}, seenClip = {};
    const all = D.body ? D.body.querySelectorAll('*') : [];
    o.empty = (D.body ? D.body.innerText.trim().length : 0) < 80;
    for (const e of all) {
      const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
      const cs = W.getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') continue;
      if (r.left >= vw || r.right <= 0) continue; // off-canvas drawers
      if (cs.position === 'fixed' && cs.pointerEvents === 'none') continue;
      const k = sel(e);
      if (r.right > vw + 3 && r.width <= vw * 3 && !inHScroll(e) && !seenOff[k] && o.offenders.length < 8) { seenOff[k] = 1; o.offenders.push(k + ' right=' + Math.round(r.right) + ' w=' + Math.round(r.width)); }
      let own = ''; for (const n of e.childNodes) if (n.nodeType === 3) own += n.textContent; own = own.trim();
      if (own.length > 14 && r.width < 64 && r.height > 110 && !seenNar[k] && o.narrow.length < 6) { seenNar[k] = 1; o.narrow.push(k + ' w=' + Math.round(r.width) + ' h=' + Math.round(r.height) + ' "' + own.slice(0, 30) + '"'); }
      if (own.length > 6 && e.scrollWidth > e.clientWidth + 4 && cs.overflowX === 'hidden' && cs.textOverflow !== 'ellipsis' && cs.whiteSpace === 'nowrap' && !seenClip[k] && o.clipped.length < 6) { seenClip[k] = 1; o.clipped.push(k + ' "' + own.slice(0, 30) + '"'); }
      if (own.length > 3 && parseFloat(cs.fontSize) < 9.5) o.tinyText++;
      if ((e.tagName === 'A' || e.tagName === 'BUTTON') && (r.height < 26 || r.width < 26) && r.top < o.bodyH) o.tinyTap++;
      if (e.tagName === 'IMG') {
        o.imgs.total++;
        if (e.complete && e.naturalWidth === 0 && o.imgs.broken.length < 5) o.imgs.broken.push((e.currentSrc || e.src).slice(-60));
        else if (e.naturalWidth > 0 && cs.objectFit === 'fill') { const a = r.width / r.height, b = e.naturalWidth / e.naturalHeight; if (Math.abs(a / b - 1) > 0.14 && o.imgs.squashed.length < 5) o.imgs.squashed.push(k + ' shown ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' natural ' + e.naturalWidth + 'x' + e.naturalHeight); }
      }
    }
    for (const a of D.links) { try { const u = new URL(a.href); if (u.origin === W.location.origin) { const key = u.pathname + u.search; (M.links[key] = M.links[key] || []).length < 2 && M.links[key].push(url); } } catch (_) { } }
    return o;
  }
  function loadFrame(f, url, wait) { return new Promise(res => { let done = false; const fin = () => { if (done) return; done = true; setTimeout(res, wait || 3000); }; f.onload = fin; setTimeout(fin, 15000); f.src = url; }); }
  async function crawl(urls, wait) {
    M.done = false;
    let f = document.getElementById('mqa-frame');
    if (!f) { f = document.createElement('iframe'); f.id = 'mqa-frame'; f.style.cssText = 'position:fixed;left:0;top:0;width:375px;height:812px;border:0;z-index:99999;background:#fff;'; document.body.appendChild(f); }
    for (const u of urls) {
      M.cur = u;
      try { await loadFrame(f, u, wait); const W = f.contentWindow; W.scrollTo(0, W.document.documentElement.scrollHeight); await new Promise(r => setTimeout(r, 900)); W.scrollTo(0, 0); await new Promise(r => setTimeout(r, 500)); M.results.push(audit(W, u)); }
      catch (e) { M.results.push({ url: u, error: String(e).slice(0, 160) }); }
    }
    M.done = true; M.cur = null;
  }
  async function checkLinks() {
    M.linksDone = false; const keys = Object.keys(M.links);
    for (let i = 0; i < keys.length; i += 6) {
      await Promise.all(keys.slice(i, i + 6).map(async k => { if (M.linkStatus[k] !== undefined) return; if (/^\/api\//.test(k)) { M.linkStatus[k] = 'api'; return; } try { const r = await fetch(k, { method: 'GET', redirect: 'follow' }); M.linkStatus[k] = r.status; } catch (e) { M.linkStatus[k] = 0; } }));
    }
    M.linksDone = true;
  }
  return { M, audit, crawl, checkLinks, sel };
})();
'm1 ok';
