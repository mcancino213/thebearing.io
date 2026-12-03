// admin-gate.js — runs on every /admin-*.html page (except admin-login.html)
// Verifies the signed-in Clerk user is on the admin allowlist.
// Non-admins are redirected to /admin-login.html with a clear message.
//
// Allowlist sources:
//   1. BASELINE — hardcoded founder address (always allowed; this is the failsafe
//      so the founder can never be locked out by a bad settings edit).
//   2. /api/settings/allowlist-public — public read of extras added via
//      admin-settings.html. Fetched on every admin page load in parallel with
//      Clerk init. If the fetch fails, only the baseline is honoured.
(function() {
  var ADMIN_EMAILS = ['admin@thebearing.io'];
  var AUTH_FLAG = 'tb_admin_verified_v1';

  // Hide page contents until auth check completes — but ONLY on the first
  // admin page load this session. On subsequent navigations within the admin
  // portal (every sidebar click), we skip the hide so cross-document view
  // transitions can actually animate between the two pages. The browser was
  // showing white between every navigation because the destination page was
  // hidden by this script the moment it began loading.
  //
  // Security note: the worker independently verifies admin status on every
  // API call regardless of what the client renders, so a brief moment of
  // visible content during the background re-check on subsequent loads
  // doesn't leak anything. Clerk's session cookie is still valid across the
  // navigation; we're just trusting that the auth we verified <1s ago is
  // still valid for the next click. If the session genuinely expired, the
  // re-check fails and the redirect to /admin-login.html still happens.
  var alreadyVerified = false;
  try { alreadyVerified = sessionStorage.getItem(AUTH_FLAG) === '1'; } catch(e) {}

  if (!alreadyVerified) {
    var hideStyle = document.createElement('style');
    hideStyle.id = 'admin-gate-hide';
    hideStyle.textContent = 'body{visibility:hidden!important;}';
    (document.head || document.documentElement).appendChild(hideStyle);
  }

  function reveal() {
    var s = document.getElementById('admin-gate-hide');
    if (s) s.remove();
    // Mark the session as verified so subsequent navigations don't hide.
    try { sessionStorage.setItem(AUTH_FLAG, '1'); } catch(e) {}
  }

  function denied(reason) {
    // Clear the verified flag — whatever state got us here, we no longer
    // trust it for future loads in this tab.
    try { sessionStorage.removeItem(AUTH_FLAG); } catch(e) {}
    sessionStorage.setItem('tb_admin_denied_reason', reason || 'not_authorized');
    try { localStorage.setItem('tb_admin_next', JSON.stringify({ target: location.pathname + location.search, setAt: Date.now() })); } catch(e) {} // v79r
    window.location.replace('/admin-login.html');
  }

  // v79a: the public allowlist endpoint is gone (it leaked admin emails).
  // The gate now asks the worker "/api/admin/check" with the Clerk session
  // JWT; the worker verifies the JWT and the allowlist server-side.
  function serverCheck(cb) {
    var done = false;
    function finish(v) { if (!done) { done = true; cb(v); } }
    try {
      window.Clerk.session.getToken().then(function(tok) {
        var headers = tok ? { 'X-Clerk-Session': tok } : {};
        return fetch('/api/admin/check', { headers: headers, cache: 'no-store' });
      }).then(function(r) { return r.ok ? r.json() : null; })
        .then(function(j) { finish(j ? (j.admin === true ? 'yes' : 'no') : 'err'); })
        .catch(function() { finish('err'); });
    } catch (e) { finish('err'); }
    setTimeout(function() { finish('err'); }, 8000);
  }

  function isAdmin(user) {
    if (!user) return false;
    var emails = [];
    if (user.primaryEmailAddress && user.primaryEmailAddress.emailAddress) {
      emails.push(user.primaryEmailAddress.emailAddress);
    }
    if (Array.isArray(user.emailAddresses)) {
      user.emailAddresses.forEach(function(e) {
        if (e.emailAddress) emails.push(e.emailAddress);
      });
    }
    // v79g: customer-only blocking is enforced by the worker (env var); this
    // client hint is only used when /api/admin/check is unreachable.
    return emails.some(function(em) {
      return ADMIN_EMAILS.indexOf(em.toLowerCase()) !== -1;
    });
  }

  // Wait for Clerk to be FULLY loaded, not just for addListener to exist.
  // Clerk sets `loaded` to true only after `Clerk.load()` resolves.
  function waitForClerkReady(maxMs, cb) {
    var startedAt = Date.now();
    var t = setInterval(function() {
      if (window.Clerk && window.Clerk.loaded === true) {
        clearInterval(t);
        cb(null);
        return;
      }
      if (Date.now() - startedAt > maxMs) {
        clearInterval(t);
        cb(new Error('clerk_timeout'));
      }
    }, 150);
  }

  function watchSignOut() {
    window.Clerk.addListener(function(resources) {
      if (!resources.user) denied('signed_out');
    });
  }

  function evaluate() {
    var user = window.Clerk && window.Clerk.user;
    if (!user) {
      denied('not_signed_in');
      return;
    }
    // Client-side baseline match is only a hint (the UI gate); the worker
    // independently verifies every API call. Ask the server for the real
    // verdict; if the server is unreachable, fail soft for baseline admins
    // (the page shell renders but data calls still enforce auth).
    var baselineOk = isAdmin(user);
    serverCheck(function(res) {
      if (res === 'yes') { reveal(); watchSignOut(); return; }
      if (res === 'no') { denied('not_authorized'); return; }
      if (baselineOk) { reveal(); watchSignOut(); return; }
      denied('not_authorized');
    });
  }

  function start() {
    waitForClerkReady(15000, function(err) {
      if (err) {
        denied('clerk_timeout');
        return;
      }
      evaluate();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
