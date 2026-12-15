/*! HSW365 Owner Sign In: PIN only.
 *  <script src="https://calltwin.onrender.com/owner-signin.js" defer></script>
 *  Older pages load this address. It no longer uses email codes: it loads the shared PIN owner login
 *  (owner-login.js, checked by the owner-pin service) unless the page already has it, so there is one
 *  Owner tab and it asks only for the PIN. window.HSWOwner and the "hswowner" event stay for old pages.
 */
(function () {
  if (window.HSWOwner) return;
  var PIN_JS = "https://calltwin.onrender.com/owner-login.js?v=3";
  var api = {
    isOwner: function () { return !!window.HSW_OWNER; },
    email: function () { return null; },
    token: function () { return window.HSW_OWNER_TOKEN || null; },
    open: function () { if (window.hswOwner) window.hswOwner.open(); },
    signOut: function () { if (window.hswOwner) window.hswOwner.signOut(); }
  };
  window.HSWOwner = api;
  window.addEventListener("hsw-owner", function () {
    try { window.dispatchEvent(new CustomEvent("hswowner", { detail: { owner: api.isOwner(), email: null } })); } catch (e) {}
  });
  function hooks() {
    var els = document.querySelectorAll("[data-owner-signin]");
    for (var i = 0; i < els.length; i++) els[i].addEventListener("click", function (e) { e.preventDefault(); api.open(); });
    if (location.hash === "#owner-signin") setTimeout(api.open, 300);
  }
  function load() {
    var has = window.hswOwner || window.__hswOwnerLoaded || document.querySelector('script[src*="owner-login.js"]');
    if (!has) { var s = document.createElement("script"); s.src = PIN_JS; s.defer = true; document.head.appendChild(s); }
    hooks();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
})();
