// Customer-side sidebar populator with sessionStorage caching
(function() {
  var CACHE_KEY = 'tb_user_cache';
  // v74w: FM status cached separately so it can update independently of
  // the user record (FM gets reserved server-side after a deposit; we want
  // the badge to refresh on next page load even if user record hasn't changed).
  var FM_CACHE_KEY = 'tb_fm_cache';

  function wireSignOut() {
    // Find any tb-signout-btn (static HTML in every page) and wire its click handler
    var btns = document.querySelectorAll('.tb-signout-btn');
    btns.forEach(function(btn) {
      if (btn.__wired) return;
      btn.__wired = true;
      btn.addEventListener('click', async function() {
        // v73e: make sign-out bulletproof.
        // The previous version silently did NOTHING if window.Clerk wasn't
        // loaded at click time (early click, slow network, etc.). Now:
        //   1. Give immediate visual feedback so the click registers
        //   2. If Clerk isn't loaded yet, wait for it (up to 4s)
        //   3. Call signOut() and AWAIT it properly
        //   4. Clear local + session storage caches that might hold session
        //   5. Hard-redirect with cache-bust to ensure no stale state lingers

        // Disable button + show progress
        btn.disabled = true;
        var origLabel = btn.textContent;
        btn.textContent = 'Signing out…';
        btn.style.opacity = '.7';

        // Wait for Clerk to be available — up to 4s
        async function waitForClerk() {
          if (window.Clerk && typeof window.Clerk.signOut === 'function') return true;
          for (var i = 0; i < 40; i++) { // 40 × 100ms = 4s
            await new Promise(function(r){ setTimeout(r, 100); });
            if (window.Clerk && typeof window.Clerk.signOut === 'function') return true;
          }
          return false;
        }

        try {
          // Clear caches first so even if signOut() hangs, the next page load
          // doesn't show stale user details from sessionStorage.
          try { sessionStorage.removeItem(CACHE_KEY); } catch(e) {}
          try { sessionStorage.clear(); } catch(e) {}

          var clerkReady = await waitForClerk();
          if (clerkReady) {
            await window.Clerk.signOut();
          } else {
            console.warn('[Sign out] Clerk never loaded — proceeding with redirect anyway.');
          }
        } catch (err) {
          console.error('[Sign out] error:', err);
        }

        // Hard reload to a known sign-in entry point with cache bust.
        // Using location.replace so the previous page isn't in history
        // (so the back button can't return to a "signed-in-looking" view).
        window.location.replace('/?signedout=' + Date.now());
      });
    });
  }

  function applyToDOM(data) {
    if (!data) return;

    var avatarEl = document.querySelector('.sidebar-avatar');
    if (avatarEl) {
      if (data.avatarUrl) {
        avatarEl.innerHTML = '<img src="' + data.avatarUrl + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">';
      } else {
        avatarEl.textContent = data.initials || '?';
      }
    }

    var nameEl = document.querySelector('.sidebar-name');
    if (nameEl) nameEl.textContent = data.name || 'Guest';

    var emailEl = document.querySelector('.sidebar-email');
    if (emailEl) {
      emailEl.innerHTML = '';
      emailEl.textContent = data.email || '';
    }

    // Top-right nav avatar
    var navAvatar = document.querySelector('.nav-avatar');
    if (navAvatar) {
      if (data.avatarUrl) {
        navAvatar.innerHTML = '<img src="' + data.avatarUrl + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">';
      } else {
        navAvatar.textContent = data.initials || '';
      }
    }

    wireSignOut();

    var profile = document.querySelector('.sidebar-profile');
    if (profile) profile.classList.add('tb-ready');

    // v74w: Founding Member badge. Renders into #tb-fm-badge.
    // Priority: real FM cache → fall back to "Member since YYYY" → fall back to "Member".
    applyFmBadge(data);
  }

  // v74w: render the FM badge based on cached state + user createdAt fallback.
  function applyFmBadge(data) {
    var el = document.getElementById('tb-fm-badge');
    if (!el) return;
    var fm = null;
    try {
      var raw = sessionStorage.getItem(FM_CACHE_KEY);
      if (raw) fm = JSON.parse(raw);
    } catch(e) {}

    if (fm && fm.status === 'awarded' && fm.number) {
      el.innerHTML = '✦ Founding Member #' + fm.number;
      el.style.color = ''; // inherit
      return;
    }
    if (fm && fm.status === 'pending' && fm.number) {
      el.innerHTML = '✦ Founding Member <span style="opacity:.65;">#' + fm.number + ' · pending</span>';
      return;
    }
    // Fallback: "Member since YYYY" if we have a createdAt
    if (data && data.createdAtYear) {
      el.textContent = 'Member since ' + data.createdAtYear;
      return;
    }
    el.textContent = 'Member';
  }

  // v74w: fetch FM status from worker and cache it. Idempotent — only updates
  // if the response differs from cache.
  async function refreshFmStatus(userId) {
    if (!userId) return;
    try {
      var r = await fetch('/api/founding-member/me?guestId=' + encodeURIComponent(userId));
      if (!r.ok) return;
      var d = await r.json();
      if (!d || !d.ok) return;
      var payload = { status: d.status || 'none', number: d.number || null };
      try { sessionStorage.setItem(FM_CACHE_KEY, JSON.stringify(payload)); } catch(e) {}
      // Re-apply badge with the fresh data
      var cached = null;
      try { cached = sessionStorage.getItem(CACHE_KEY); cached = cached ? JSON.parse(cached) : null; } catch(e) {}
      applyFmBadge(cached);
    } catch (e) {
      // Non-fatal — leave the existing badge state
    }
  }

  function applyUser(user) {
    if (!user) return;
    var name = [user.firstName, user.lastName].filter(Boolean).join(' ');
    if (!name && user.primaryEmailAddress) {
      name = user.primaryEmailAddress.emailAddress.split('@')[0];
    }
    var email = user.primaryEmailAddress ? user.primaryEmailAddress.emailAddress : '';
    var initials = name.split(' ').map(function(w){return w[0]||''}).join('').toUpperCase().slice(0,2);
    // v74w: capture year from Clerk user createdAt for the "Member since YYYY" fallback
    var createdAtYear = '';
    try {
      var ca = user.createdAt;
      if (ca) {
        var d = (ca instanceof Date) ? ca : new Date(ca);
        if (!isNaN(d.getTime())) createdAtYear = String(d.getFullYear());
      }
    } catch(e) {}
    var data = { name: name, email: email, initials: initials, avatarUrl: user.imageUrl, createdAtYear: createdAtYear };
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch(e) {}
    applyToDOM(data);
    // v74w: refresh FM status async — uses Clerk user id as guestId
    refreshFmStatus(user.id);
  }

  function applyCacheNow() {
    try {
      var cached = sessionStorage.getItem(CACHE_KEY);
      if (cached) applyToDOM(JSON.parse(cached));
    } catch(e) {}
  }

  function init() {
    applyCacheNow();
    wireSignOut(); // Always wire even if no cache, so button works on first sign-in too

    var attempts = 0;
    var t = setInterval(function() {
      attempts++;
      if (attempts > 50) { clearInterval(t); return; }
      if (!window.Clerk || typeof window.Clerk.addListener !== 'function') return;
      if (window.Clerk.user) {
        clearInterval(t);
        applyUser(window.Clerk.user);
        window.Clerk.addListener(function(resources) {
          if (resources.user) applyUser(resources.user);
        });
      }
    }, 200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

// ── v79t: mobile account menu ─────────────────────────────────────────
// On phones the account sidebar was always open and covered the page.
// It is now an off-canvas drawer opened by the hamburger in the top bar.
// The drawer also carries the main site links, so one menu does both jobs.
(function() {
  if (window.__tbAcctMobile) return; window.__tbAcctMobile = true;
  var css = ''
    + '.tb-m-only{display:none;}'
    + '@media(max-width:767px){'
    +   '.nav{padding:0 14px!important;}'
    +   '.nav-tagline{display:none!important;}'
    +   '.nav-links-desktop{display:none!important;}'
    +   '.nav-menu-btn{display:flex!important;flex-direction:column;justify-content:center;gap:5px;width:42px;height:42px;padding:0 9px;margin-left:8px;background:none;border:1px solid rgba(80,55,25,.16);border-radius:10px;cursor:pointer;flex-shrink:0;}'
    +   '.nav-menu-btn span{display:block;height:2px;border-radius:2px;background:#1e1810;transition:transform .2s,opacity .2s;}'
    +   'body.tb-acct-open .nav-menu-btn span:nth-child(1){transform:translateY(7px) rotate(45deg);}'
    +   'body.tb-acct-open .nav-menu-btn span:nth-child(2){opacity:0;}'
    +   'body.tb-acct-open .nav-menu-btn span:nth-child(3){transform:translateY(-7px) rotate(-45deg);}'
    +   '.account-wrap .sidebar{position:fixed!important;top:var(--nav-h,66px)!important;left:0;bottom:0;height:auto!important;width:84vw;max-width:330px;z-index:350;transform:translateX(-104%);transition:transform .28s cubic-bezier(.32,.72,0,1);box-shadow:8px 0 40px rgba(30,24,16,.18);padding-bottom:calc(20px + env(safe-area-inset-bottom));}'
    +   'body.tb-acct-open .account-wrap .sidebar{transform:none;}'
    +   '.tb-acct-backdrop{position:fixed;left:0;right:0;bottom:0;top:var(--nav-h,66px);background:rgba(30,24,16,.38);z-index:340;opacity:0;pointer-events:none;transition:opacity .25s;}'
    +   'body.tb-acct-open .tb-acct-backdrop{opacity:1;pointer-events:auto;}'
    +   '.tb-m-only{display:block;}'
    +   '.sidebar-item{padding:12px 10px!important;font-size:.92rem!important;}'
    +   '.account-wrap .main{padding-left:16px;padding-right:16px;}'
    +   '.ci-drawer:not(.open){box-shadow:none!important;visibility:hidden;}'
    +   '#tb-version-badge{display:none!important;}'
    + '}';
  var st = document.createElement('style'); st.id = 'tb-acct-mobile-css'; st.textContent = css;
  document.head.appendChild(st);

  function isMobile() { return window.matchMedia('(max-width:767px)').matches; }
  function setOpen(open) {
    document.body.classList.toggle('tb-acct-open', !!open);
    var b = document.getElementById('nav-menu-btn');
    if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function init() {
    var sidebar = document.querySelector('.account-wrap .sidebar');
    var btn = document.getElementById('nav-menu-btn');
    if (!sidebar || !btn) return;
    if (!document.querySelector('.tb-acct-backdrop')) {
      var bd = document.createElement('div'); bd.className = 'tb-acct-backdrop';
      bd.addEventListener('click', function() { setOpen(false); });
      document.body.appendChild(bd);
    }
    // One hamburger: on phones it opens the account drawer.
    btn.removeAttribute('onclick');
    btn.onclick = function(e) {
      if (isMobile()) { e.preventDefault(); setOpen(!document.body.classList.contains('tb-acct-open')); }
      else if (typeof window.toggleMenu === 'function') window.toggleMenu();
    };
    var nav = sidebar.querySelector('.sidebar-nav');
    if (nav && !nav.querySelector('.tb-m-only')) {
      var wrap = document.createElement('div'); wrap.className = 'tb-m-only';
      var links = [['The Envoy', '/the-envoy.html'], ['Hotels', '/hotels.html'], ['Cruises', '/cruises.html'], ['Villas', '/villas.html'], ['Search', '/search.html'], ['Journal', '/journal.html'], ['How we choose', '/how-we-choose.html']];
      var h = '<div class="sidebar-section-label">Explore</div>';
      links.forEach(function(l) { h += '<a class="sidebar-item" href="' + l[0 + 1] + '">' + l[0] + '</a>'; });
      wrap.innerHTML = h; nav.appendChild(wrap);
    }
    sidebar.addEventListener('click', function(e) { if (e.target.closest && e.target.closest('a.sidebar-item')) setOpen(false); });
    window.addEventListener('resize', function() { if (!isMobile()) setOpen(false); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
