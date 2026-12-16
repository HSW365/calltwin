/* First-party New Ark booking attribution; no cookies, third-party scripts, or contact data stored here. */
(function () {
  "use strict";
  const labels = {"home":"Homepage","emergency-plumber":"Emergency plumbing","water-heater-repair-replacement":"Water heater repair / replacement","drain-sewer":"Drain and sewer line repair","plumbing":"Plumbing","heating-furnace-boiler":"Furnace and boiler repair","air-conditioning":"Air conditioning","geothermal":"Geothermal","fire-sprinklers":"Fire protection and sprinklers","asbury-nj":"Asbury, NJ","belvidere-nj":"Belvidere, NJ","bloomsbury-nj":"Bloomsbury, NJ","clinton-nj":"Clinton, NJ","flemington-nj":"Flemington, NJ","greenwich-township-nj":"Greenwich Township, NJ","hackettstown-nj":"Hackettstown, NJ","high-bridge-nj":"High Bridge, NJ","lebanon-township-nj":"Lebanon Township, NJ","milford-nj":"Milford, NJ","oxford-nj":"Oxford, NJ","phillipsburg-nj":"Phillipsburg, NJ","pohatcong-township-nj":"Pohatcong Township, NJ","readington-township-nj":"Readington Township, NJ","stewartsville-nj":"Stewartsville, NJ","tewksbury-township-nj":"Tewksbury Township, NJ","washington-nj":"Washington, NJ"};
  const services = {"emergency-plumber":"Plumbing","water-heater-repair-replacement":"Plumbing","drain-sewer":"Plumbing","plumbing":"Plumbing","heating-furnace-boiler":"HVAC","air-conditioning":"HVAC","geothermal":"Geothermal","fire-sprinklers":"Fire Protection"};
  const key = "newark-lead-entry-v1";
  const known = (s) => typeof s === "string" && Object.prototype.hasOwnProperty.call(labels, s);
  const leaf = location.pathname.split("/").filter(Boolean).pop() || "";
  const slug = leaf.replace(/\.html$/, "");
  const page = known(slug) ? slug : "home";
  const params = new URLSearchParams(location.search);
  const requestPage = known(params.get("lead_page")) ? params.get("lead_page") : (page !== "home" ? page : null);
  const channels = ["Google referral","Bing referral","iRUN campaign","Other referral","Direct / unknown"];
  function currentChannel() {
    if (params.get("utm_source") === "irun") return "iRUN campaign";
    try {
      const ref = new URL(document.referrer);
      if (ref.origin === location.origin) return null;
      if (ref.hostname === "google.com" || ref.hostname.endsWith(".google.com")) return "Google referral";
      if (ref.hostname === "bing.com" || ref.hostname.endsWith(".bing.com")) return "Bing referral";
      return "Other referral";
    } catch (_) { return "Direct / unknown"; }
  }
  let first = null;
  try { first = JSON.parse(sessionStorage.getItem(key) || "null"); } catch (_) {}
  if (!first || !known(first.page) || !channels.includes(first.channel)) {
    first = {page: requestPage || page, channel: currentChannel() || "Direct / unknown"};
    try { sessionStorage.setItem(key, JSON.stringify(first)); } catch (_) {}
  }
  function prepare(data) {
    const fields = ["Entry: " + labels[first.page], "Channel: " + first.channel];
    if (requestPage && requestPage !== first.page) fields.push("Request page: " + labels[requestPage]);
    return { ...data, details: "[Website attribution — " + fields.join("; ") + "]\n" + (data.details || "") };
  }
  function preselect(form) {
    if (!form || !requestPage) return;
    if (services[requestPage]) {
      const radio = Array.from(form.querySelectorAll('input[name="service"]')).find(el => el.value === services[requestPage]);
      if (radio) radio.checked = true;
    }
    if (requestPage === "emergency-plumber") {
      const radio = Array.from(form.querySelectorAll('input[name="urgency"]')).find(el => el.value === "Emergency");
      if (radio) radio.checked = true;
    }
    if (requestPage.endsWith("-nj")) {
      const address = form.querySelector('input[name="address"]');
      if (address) address.placeholder = "Street or town (e.g. " + labels[requestPage] + ")";
    }
    const message = document.getElementById("leadContext");
    if (message) { message.hidden = false; message.textContent = "Requesting service from: " + labels[requestPage] + ". You can change the service below."; }
  }
  window.NewArkLeadContext = {prepare,preselect};
})();
