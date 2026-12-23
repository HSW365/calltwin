/* New Ark "Ask Marcus" chat box.
 * One script for every page: adds an "ask a question" button to each section of the site and a
 * chat pop-up. TALK365 voice: "Talk to us" starts a hands-free conversation (Marcus speaks, then listens
 * again after each reply) using the browser's own speech features (free, no phone call). Visitors can
 * always type instead. Browsers without speech recognition get the written chat only.
 * Answers come from New Ark's own server (/api/newark/chat). No dependencies.
 */
(function () {
  "use strict";
  if (window.__nqLoaded) return; window.__nqLoaded = true;

  var CHAT_API = "https://calltwin.onrender.com/api/newark/chat";

  // Each section of the home page: where the button goes, what it says, and starter questions.
  var SECTIONS = [
    { sel: ".hero", key: "home", label: "New Ark", ask: "", prompt: "the top of the home page",
      hello: "Hi, I'm Marcus at the New Ark front desk. Ask me anything about our services, estimates or paying a bill.",
      chips: ["What services do you offer?", "Do you handle emergencies?", "What areas do you serve?"] },
    { sel: "#services", key: "services", label: "Our services", ask: "Question about a service?", prompt: "the Services section (plumbing, heating and air conditioning, geothermal, fire protection)",
      hello: "Have a question about plumbing, heating and cooling, geothermal or fire sprinklers? Ask away.",
      chips: ["Do you work on water heaters?", "Do you install geothermal systems?", "Do you do commercial jobs?"] },
    { sel: "#about", key: "about", label: "About New Ark", ask: "Want to know more about us?", prompt: "the About section (company background, licenses, certifications)",
      hello: "Want to know more about New Ark, our licenses or how long we've been doing this? Ask me.",
      chips: ["Are you licensed and insured?", "How long have you been in business?", "Do you do public sector work?"] },
    { sel: "#projects", key: "projects", label: "Our work", ask: "Question about our past work?", prompt: "the Our Work section (past projects and project experience)",
      hello: "Curious whether we've done a project like yours? Tell me what you're planning.",
      chips: ["Have you worked on restaurants?", "Do you handle large buildings?", "Can you design and build a system?"] },
    { sel: "#book", key: "book", label: "Contact and booking", ask: "Not sure what to put? Ask first.", prompt: "the Contact section (request a visit form, phone, office address, hours)",
      hello: "Need help booking a visit, or not sure what to choose on the form? Ask me.",
      chips: ["What are your hours?", "Can someone come out today?", "Where is your office?"] },
    { sel: "#pay", key: "pay", label: "Paying a bill", ask: "Question about paying?", prompt: "the Pay a Bill section (payment by Zelle, and the payment notice form)",
      hello: "Have a question or concern about paying your bill? I can explain how to pay.",
      chips: ["How do I pay with Zelle?", "I paid. What do I do now?", "I have a question about my invoice"] },
    { sel: "#faq", key: "faq", label: "Areas and questions", ask: "Don't see your town or question?", prompt: "the Areas Served and common questions section",
      hello: "Don't see your town or your question on the list? Ask me directly.",
      chips: ["Do you come to my town?", "Do you charge for estimates?", "Are you open on weekends?"] }
  ];

  var css = [
    ".nq-ask{display:inline-flex;align-items:center;gap:10px;margin-top:22px;height:46px;padding:0 18px 0 7px;border-radius:999px;border:1px solid #d9e0e8;background:#fff;color:#0b2a4a;font:600 15px/1 'Libre Franklin',system-ui,-apple-system,'Segoe UI',sans-serif;cursor:pointer;transition:border-color .18s,box-shadow .18s,transform .18s;-webkit-tap-highlight-color:transparent;text-align:left}",
    ".nq-ask:hover{border-color:#0b2a4a;box-shadow:0 10px 24px -14px rgba(11,42,74,.55)}",
    ".nq-ask:focus-visible,.nq-fab:focus-visible,.nq-x:focus-visible,.nq-send:focus-visible,.nq-chip:focus-visible{outline:3px solid #1c5fb8;outline-offset:2px}",
    ".nq-ask b{font-weight:800;color:#1c5fb8;white-space:nowrap}",
    ".nq-ask.nq-dark{background:transparent;border-color:rgba(255,255,255,.34);color:#fff}",
    ".nq-ask.nq-dark:hover{border-color:#fff;box-shadow:none}.nq-ask.nq-dark b{color:#fff;text-decoration:underline;text-underline-offset:3px}",
    ".nq-av{flex:none;width:32px;height:32px;border-radius:50%;background:#0b2a4a;color:#fff;display:grid;place-items:center;font:800 14px/1 'Libre Franklin',system-ui,sans-serif;position:relative}",
    ".nq-av:after{content:'';position:absolute;right:-1px;bottom:-1px;width:10px;height:10px;border-radius:50%;background:#2fae6a;border:2px solid #fff}",
    ".nq-dark .nq-av{background:#fff;color:#0b2a4a}.nq-dark .nq-av:after{border-color:#0b2a4a}",
    ".nq-row{display:block}",
    ".nq-fab{position:fixed;right:20px;bottom:20px;z-index:60;display:inline-flex;align-items:center;gap:10px;height:56px;padding:0 22px 0 18px;border:0;border-radius:999px;background:#0b2a4a;color:#fff;font:700 16px/1 'Libre Franklin',system-ui,-apple-system,'Segoe UI',sans-serif;cursor:pointer;box-shadow:0 18px 40px -16px rgba(7,29,52,.75),0 2px 6px rgba(7,29,52,.2),0 0 0 1.5px rgba(255,255,255,.28);transition:transform .2s cubic-bezier(.22,.8,.2,1),background .18s,opacity .18s}",
    ".nq-fab:hover{background:#071d34;transform:translateY(-2px)}",
    // Phones: the page's bottom bar already has "Message us", so the floating button would just sit on top of it.
    "@media (max-width:760px){.nq-has-bar .nq-fab{display:none}}",
    ".nq-fab svg{width:22px;height:22px;flex:none}",
    ".nq-open .nq-fab{opacity:0;pointer-events:none;transform:scale(.9)}",
    ".nq-panel{position:fixed;right:20px;bottom:20px;z-index:70;width:392px;max-width:calc(100vw - 24px);height:min(600px,calc(100vh - 40px));height:min(600px,calc(100dvh - 40px));display:flex;flex-direction:column;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 40px 90px -30px rgba(7,29,52,.6),0 0 0 1px rgba(11,42,74,.1);opacity:0;visibility:hidden;transform:translateY(14px) scale(.985);transform-origin:100% 100%;transition:opacity .2s,transform .24s cubic-bezier(.22,.8,.2,1),visibility 0s .24s;font:16px/1.5 'Libre Franklin',system-ui,-apple-system,'Segoe UI',sans-serif;color:#16212e}",
    ".nq-open .nq-panel{opacity:1;visibility:visible;transform:none;transition:opacity .2s,transform .24s cubic-bezier(.22,.8,.2,1)}",
    ".nq-head{flex:none;display:flex;align-items:center;gap:12px;padding:16px 14px 16px 18px;background:#0b2a4a;color:#fff}",
    ".nq-head .nq-av{width:42px;height:42px;font-size:18px;background:#fff;color:#0b2a4a}.nq-head .nq-av:after{width:12px;height:12px;border-color:#0b2a4a}",
    ".nq-who{flex:1;min-width:0}.nq-who b{display:block;font-size:17px;font-weight:800;letter-spacing:-.01em;line-height:1.2}.nq-who span{display:block;font-size:13.5px;color:rgba(255,255,255,.74);line-height:1.3}",
    ".nq-x{flex:none;width:40px;height:40px;border:0;border-radius:50%;background:transparent;color:#fff;cursor:pointer;display:grid;place-items:center;transition:background .15s}.nq-x:hover{background:rgba(255,255,255,.14)}.nq-x svg{width:20px;height:20px}",
    ".nq-topic{flex:none;padding:9px 18px;background:#f3f6fa;border-bottom:1px solid #d9e0e8;font-size:13px;color:#5f6d7e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.nq-topic b{color:#0b2a4a;font-weight:700}",
    ".nq-log{flex:1;min-height:0;overflow-y:auto;padding:18px;display:flex;flex-direction:column;gap:10px;background:#fff;scrollbar-width:thin;overscroll-behavior:contain}",
    ".nq-m{max-width:86%;padding:10px 14px;border-radius:14px;font-size:15.5px;line-height:1.48;white-space:pre-wrap;overflow-wrap:anywhere}",
    ".nq-a{align-self:flex-start;background:#f3f6fa;color:#16212e;border-bottom-left-radius:4px}",
    ".nq-u{align-self:flex-end;background:#0b2a4a;color:#fff;border-bottom-right-radius:4px}",
    ".nq-s{align-self:stretch;max-width:100%;padding:10px 14px;border-radius:8px;background:#fff6f6;border:1px solid #f0c9cb;color:#7a1216;font-size:14.5px}.nq-s a{color:#c4161c;font-weight:800;white-space:nowrap}",
    ".nq-dots{align-self:flex-start;display:inline-flex;gap:5px;padding:14px 16px;border-radius:14px;border-bottom-left-radius:4px;background:#f3f6fa}",
    ".nq-dots i{width:7px;height:7px;border-radius:50%;background:#5f6d7e;animation:nqb 1.1s infinite ease-in-out}.nq-dots i:nth-child(2){animation-delay:.15s}.nq-dots i:nth-child(3){animation-delay:.3s}",
    "@keyframes nqb{0%,70%,100%{opacity:.3;transform:translateY(0)}35%{opacity:1;transform:translateY(-3px)}}",
    ".nq-chips{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin-top:4px}",
    ".nq-chip{border:1px solid #d9e0e8;background:#fff;color:#0b2a4a;border-radius:999px;padding:9px 15px;font:600 14.5px/1.25 'Libre Franklin',system-ui,sans-serif;cursor:pointer;text-align:left;transition:border-color .15s,background .15s}.nq-chip:hover{border-color:#0b2a4a;background:#f3f6fa}",
    ".nq-form{flex:none;display:flex;align-items:flex-end;gap:8px;padding:12px 12px 10px 14px;border-top:1px solid #d9e0e8;background:#fff}",
    ".nq-in{flex:1;min-width:0;resize:none;border:1.5px solid #d9e0e8;border-radius:12px;padding:11px 14px;font:16px/1.4 'Libre Franklin',system-ui,-apple-system,'Segoe UI',sans-serif;color:#16212e;background:#fff;max-height:120px;outline:0;transition:border-color .15s}.nq-in:focus{border-color:#0b2a4a}.nq-in::placeholder{color:#8a96a5}",
    ".nq-send{flex:none;width:46px;height:46px;border:0;border-radius:12px;background:#c4161c;color:#fff;cursor:pointer;display:grid;place-items:center;transition:background .15s,opacity .15s}.nq-send:hover{background:#a81217}.nq-send:disabled{opacity:.4;cursor:default}.nq-send svg{width:20px;height:20px}",
    ".nq-foot{flex:none;padding:0 16px 12px;font-size:12.5px;line-height:1.4;color:#5f6d7e;background:#fff}.nq-foot a{color:#0b2a4a;font-weight:700;white-space:nowrap}",
    "@media (max-width:760px){.nq-fab{right:14px;bottom:84px;height:52px;padding:0 18px 0 15px;font-size:15px}.nq-panel{right:0;left:0;bottom:0;width:100%;max-width:100%;height:min(86vh,640px);height:min(86dvh,640px);border-radius:16px 16px 0 0;transform:translateY(24px);transform-origin:50% 100%}.nq-ask{height:auto;min-height:46px;padding:7px 16px 7px 7px;line-height:1.3}}",
    ".nq-mic{flex:none;width:46px;height:46px;border:1.5px solid #d9e0e8;border-radius:12px;background:#fff;color:#0b2a4a;cursor:pointer;display:grid;place-items:center}.nq-mic svg{width:22px;height:22px}.nq-mic.nq-live{background:#c4161c;border-color:#c4161c;color:#fff}.nq-mic:disabled{opacity:.4;cursor:default}.nq-vo[aria-pressed=false]{opacity:.55}",
    ".nq-talk svg{width:20px;height:20px;flex:none}.mcall .btn{padding:0 8px;font-size:15px;gap:7px;white-space:nowrap}.mcall .btn-fire svg{display:none}.sticky:has(.nq-talk){gap:10px}.sticky .nq-talk{border:0;cursor:pointer;background:#fff;color:#0b2a4a}.sticky .nq-talk:hover{background:#f3f6fa;color:#0b2a4a}",
    "@media (max-width:720px){.sticky:has(.nq-talk){display:flex}.sticky:has(.nq-talk) .call{flex:1;width:auto;padding:0 10px;font-size:23px}}",
    "@media (min-width:1000px){.hero-grid>div:has(.nq-talk){max-width:none}.hero-ctas:has(.nq-talk) .btn{padding:0 20px;font-size:16.5px}}",
    ".nq-live-bar{flex:none;display:none;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px 9px 18px;background:#0b2a4a;color:#fff;font-size:14.5px;font-weight:600}.nq-talking .nq-live-bar{display:flex}.nq-live-bar button{flex:none;height:44px;padding:0 16px;border:1.5px solid rgba(255,255,255,.5);border-radius:10px;background:transparent;color:#fff;font:700 14px/1 'Libre Franklin',system-ui,sans-serif;cursor:pointer}.nq-live-bar button:focus-visible{outline:3px solid #fff;outline-offset:2px}",
    ".nq-mic:focus-visible{outline:3px solid #1c5fb8;outline-offset:2px}",
    "@media (prefers-reduced-motion:reduce){.nq-panel,.nq-fab,.nq-ask{transition:none}.nq-dots i{animation:none;opacity:.6}}"
  ].join("\n");

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function svg(path) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>"; }
  var ICON_CHAT = svg('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12Z"/>');
  var ICON_X = svg('<path d="M6 6l12 12M18 6 6 18"/>');
  var ICON_SEND = svg('<path d="M5 12h13M12 5l7 7-7 7"/>');

  var ICON_MIC = svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>');
  var ICON_SOUND = svg('<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>');
  var ICON_MUTE = svg('<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="m16 9 5 6M21 9l-5 6"/>');
  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var synth = window.speechSynthesis;
  var SPANISH = /[¿¡ñ]|\b(hola|gracias|necesito|tengo|usted|fuga|por favor)\b/i;

  function init() {
    var style = el("style"); style.textContent = css; document.head.appendChild(style);

    // Which sections exist on this page. Service and town pages get one general context.
    var here = SECTIONS.filter(function (s) { s.node = document.querySelector(s.sel); return !!s.node; });
    var h1 = document.querySelector("h1");
    var general = here.filter(function (s) { return s.key === "home"; })[0] || {
      key: "page", label: ((document.querySelector(".tag") || {}).textContent || (h1 && h1.textContent) || "New Ark").trim().slice(0, 48),
      prompt: "the page titled: " + ((h1 && h1.textContent.trim()) || document.title),
      hello: "Hi, I'm Marcus at the New Ark front desk. Have a question about this service? Ask me anything.",
      chips: ["Do you offer free estimates?", "Do you handle emergencies?", "Do you come to my town?"]
    };
    var ctx = general;

    // ---- pop-up ----
    var root = el("div", "nq-root");
    var fab = el("button", "nq-fab"); fab.type = "button"; fab.innerHTML = ICON_CHAT + (Recognition ? "<span>Need a quick answer? Talk or type</span>" : "<span>Need a quick answer?</span>");
    fab.setAttribute("aria-haspopup", "dialog");
    var panel = el("div", "nq-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Ask the New Ark front desk a question"); panel.setAttribute("aria-hidden", "true");
    var head = el("div", "nq-head");
    var av = el("div", "nq-av", "M"); av.setAttribute("aria-hidden", "true");
    var who = el("div", "nq-who"); who.appendChild(el("b", null, "Marcus")); who.appendChild(el("span", null, "New Ark front desk · AI assistant"));
    var x = el("button", "nq-x"); x.type = "button"; x.innerHTML = ICON_X; x.setAttribute("aria-label", "Close chat");
    var voiceOn = false, vo = el("button", "nq-x nq-vo"); vo.type = "button";
    function setVoice(on) {
      voiceOn = !!(on && synth);
      vo.innerHTML = voiceOn ? ICON_SOUND : ICON_MUTE; vo.setAttribute("aria-pressed", String(voiceOn));
      vo.setAttribute("aria-label", voiceOn ? "Turn spoken replies off" : "Turn spoken replies on");
      if (!voiceOn && synth) synth.cancel();
    }
    // Reads a reply aloud, then calls next() once. Some browsers never report the end of speech, so a timer backs it up.
    var speech = 0;
    function say(text, next) {
      var id = ++speech, timer = 0;
      function done() { if (id !== speech) return; speech++; clearTimeout(timer); if (next) next(); }
      if (!root.classList.contains("nq-open")) return;
      if (!voiceOn) { done(); return; }
      synth.cancel();
      var u = new SpeechSynthesisUtterance(text.replace(/New Ark/g, "New, Ark").replace(/#(?=\d)/g, ""));
      u.lang = SPANISH.test(text) ? "es-US" : "en-US";
      u.onend = done; u.onerror = done;
      timer = setTimeout(function () { if (id === speech) { synth.cancel(); done(); } }, 5000 + text.length * 120);
      synth.speak(u);
    }
    setVoice(false);
    head.appendChild(av); head.appendChild(who); if (synth) head.appendChild(vo); head.appendChild(x);
    var topic = el("div", "nq-topic");
    var log = el("div", "nq-log"); log.setAttribute("aria-live", "polite");
    var form = el("form", "nq-form");
    var input = el("textarea", "nq-in"); input.rows = 1; input.placeholder = "Type your question"; input.setAttribute("aria-label", "Type your question"); input.maxLength = 600;
    var send = el("button", "nq-send"); send.type = "submit"; send.innerHTML = ICON_SEND; send.setAttribute("aria-label", "Send"); send.disabled = true;
    var mic = null, rec = null, listening = false;
    if (Recognition) {
      mic = el("button", "nq-mic"); mic.type = "button"; mic.innerHTML = ICON_MIC; mic.setAttribute("aria-label", "Talk to Marcus"); mic.title = "TALK365: tap and speak";
      form.appendChild(mic);
      input.placeholder = "Talk or type";
    }
    form.appendChild(input); form.appendChild(send);
    var foot = el("div", "nq-foot"); foot.appendChild(document.createTextNode("Marcus is an AI assistant. Emergency? Say so here and leave your name and address. It goes straight to the owner."));
    var bar = el("div", "nq-live-bar"), barText = el("span", null, ""), barStop = el("button", null, "Stop talking"); barStop.type = "button";
    barText.setAttribute("role", "status"); bar.appendChild(barText); bar.appendChild(barStop);
    panel.appendChild(head); panel.appendChild(topic); panel.appendChild(log); panel.appendChild(bar); panel.appendChild(form); panel.appendChild(foot);
    root.appendChild(fab); root.appendChild(panel); document.body.appendChild(root);
    if (document.querySelector(".mcall, .sticky")) root.classList.add("nq-has-bar");

    // ---- chat state ----
    var turns = [], waiting = false, waitTimer = 0, dots = null, chipsBox = null, greeted = {}, lastFocus = null;

    // Hands-free mode: speak, listen, answer, listen again, until the visitor stops it.
    var talking = false;
    function status(t) { barText.textContent = t; }
    function setTalking(on) { talking = !!(on && rec); root.classList.toggle("nq-talking", talking); }
    function listen() {
      if (!rec || listening || waiting || !root.classList.contains("nq-open")) return;
      try { rec.start(); } catch (err) { console.error("[talk365]", err); setTalking(false); }
    }
    function hush() { speech++; if (synth) synth.cancel(); }
    function stopTalking() { setTalking(false); hush(); if (rec && listening) rec.abort(); }
    function speakThenListen(text) {
      if (talking) status("Marcus is speaking");
      say(text, function () { if (talking) listen(); });
    }

    function scroll() { log.scrollTop = log.scrollHeight; }
    function bubble(text, kind) { var p = el("div", "nq-m nq-" + kind, text); log.insertBefore(p, dots && dots.parentNode === log ? dots : null); scroll(); return p; }
    function setWaiting(on) {
      waiting = on; clearTimeout(waitTimer);
      if (on) {
        if (!dots) { dots = el("div", "nq-dots"); dots.setAttribute("aria-label", "Marcus is typing"); dots.appendChild(el("i")); dots.appendChild(el("i")); dots.appendChild(el("i")); }
        log.appendChild(dots); scroll();
        waitTimer = setTimeout(function () { if (waiting) fail(); }, 30000);
      } else if (dots && dots.parentNode) dots.parentNode.removeChild(dots);
      send.disabled = on || !input.value.trim();
      if (mic) mic.disabled = on;
    }
    function fail() {
      setWaiting(false); setTalking(false);
      var p = el("div", "nq-m nq-s", "I couldn't get an answer through just now. Please send your message again in a moment.");
      log.appendChild(p); scroll();
    }
    function dropChips() { if (chipsBox && chipsBox.parentNode) chipsBox.parentNode.removeChild(chipsBox); chipsBox = null; }
    function greet(c) {
      topic.textContent = ""; topic.appendChild(document.createTextNode("Asking about: ")); topic.appendChild(el("b", null, c.label));
      if (greeted[c.key]) return; greeted[c.key] = true;
      dropChips();
      bubble(c.hello, "a");
      chipsBox = el("div", "nq-chips");
      c.chips.forEach(function (q) { var b = el("button", "nq-chip", q); b.type = "button"; b.addEventListener("click", function () { ask(q); }); chipsBox.appendChild(b); });
      log.appendChild(chipsBox); scroll();
    }

    function ask(text) {
      text = String(text || "").trim().slice(0, 600);
      if (!text || waiting) return;
      hush(); if (rec && listening) rec.abort();
      if (talking) status("One moment");
      dropChips(); bubble(text, "u"); turns.push({ role: "user", content: text });
      input.value = ""; grow(); setWaiting(true);
      fetch(CHAT_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: turns.slice(-24), section: ctx.prompt }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); })
        .then(function (o) {
          if (!o.r.ok || !o.j.ok || !o.j.reply) throw new Error(o.j.error || "chat failed");
          setWaiting(false); turns.push({ role: "assistant", content: o.j.reply }); bubble(o.j.reply, "a"); speakThenListen(o.j.reply);
        })
        .catch(function (e) { console.error("[ask marcus]", e); turns.pop(); if (waiting) fail(); });
    }
    function grow() { input.style.height = "auto"; input.style.height = Math.min(120, input.scrollHeight + 2) + "px"; send.disabled = waiting || !input.value.trim(); }

    function open(c) {
      if (c) ctx = c;
      if (!root.classList.contains("nq-open")) { lastFocus = document.activeElement; root.classList.add("nq-open"); panel.setAttribute("aria-hidden", "false"); }
      greet(ctx);
      setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }, 60);
    }
    function close() {
      stopTalking();
      root.classList.remove("nq-open"); panel.setAttribute("aria-hidden", "true");
      if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (e) {} }
    }

    fab.addEventListener("click", function () { open(nearest() || general); });
    function talk() {
      open(nearest() || general);
      if (!rec) return;
      setVoice(true); setTalking(true);
      speakThenListen("Hi, I'm Marcus, New Ark's AI assistant. How can I help?");
    }
    window.NewArkChat = { open: function () { open(general); }, talk: talk, ask: function (t) { open(general); ask(t); } };
    // Every "Message us" button on the site opens this chat (the site takes no phone calls).
    document.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target.closest("[data-chat]") : null;
      if (!t) return;
      e.preventDefault(); open(nearest() || general);
    });
    x.addEventListener("click", close);
    barStop.addEventListener("click", function () { stopTalking(); input.focus(); });
    vo.addEventListener("click", function () { setVoice(!voiceOn); });
    if (mic) {
      rec = new Recognition();
      rec.lang = /^es/i.test(navigator.language || "") ? "es-US" : "en-US";
      rec.interimResults = false;
      var live = function (on) { listening = on; mic.classList.toggle("nq-live", on); mic.setAttribute("aria-label", on ? "Stop listening" : "Talk to Marcus"); input.placeholder = on ? "Listening..." : "Talk or type"; };
      rec.onstart = function () { live(true); if (talking) status("Listening. Go ahead."); };
      rec.onend = function () { live(false); };
      rec.onresult = function (e) {
        var heard = String(e.results[0][0].transcript || "").trim();
        if (!heard) return;
        // Numbers are easy to mishear, so the visitor checks them before sending.
        if (heard.replace(/\D/g, "").length >= 7 || waiting) {
          input.value = (input.value + " " + heard).trim(); grow(); input.focus();
          if (talking) status("Check the number, then press send");
        }
        else ask(heard);
      };
      rec.onerror = function (e) {
        live(false);
        if (e.error === "aborted") return;
        setTalking(false);
        bubble(e.error === "not-allowed" ? "The microphone is blocked. You can allow it in your browser, or type your question." : "I didn't catch that. Tap the mic to try again, or type it.", "s");
      };
      mic.addEventListener("click", function () {
        if (listening) { setTalking(false); rec.stop(); return; }
        hush(); setVoice(true); setTalking(true); listen();
      });
      // A visible way in: beside the main buttons at the top of the page, and in the phone bottom bar.
      [".hero-ctas .btn-fire", ".mcall .btn-fire", ".sticky .call"].forEach(function (sel) {
        var by = document.querySelector(sel); if (!by) return;
        var t = el("button", "nq-talk " + (sel === ".sticky .call" ? "call" : sel.indexOf("hero") > 0 ? "btn btn-white" : "btn btn-line")); t.type = "button";
        t.innerHTML = ICON_MIC + "<span>Talk to us</span>";
        t.addEventListener("click", talk);
        by.insertAdjacentElement("afterend", t);
      });
    }
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && root.classList.contains("nq-open")) close(); });
    form.addEventListener("submit", function (e) { e.preventDefault(); ask(input.value); });
    input.addEventListener("input", grow);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(input.value); } });

    // The floating button opens on whichever section the visitor is looking at.
    function nearest() {
      var mid = window.innerHeight * 0.45, best = null;
      here.forEach(function (s) { var r = s.node.getBoundingClientRect(); if (r.top <= mid && r.bottom >= mid) best = s; });
      return best;
    }

    // ---- an "ask" button inside each section ----
    here.forEach(function (s) {
      if (!s.ask) return;
      var b = el("button", "nq-ask" + (s.dark ? " nq-dark" : "")); b.type = "button";
      var a = el("span", "nq-av", "M"); a.setAttribute("aria-hidden", "true");
      var t = el("span"); t.appendChild(document.createTextNode(s.ask + " ")); t.appendChild(el("b", null, "Ask Marcus"));
      b.appendChild(a); b.appendChild(t);
      b.addEventListener("click", function () { open(s); });
      var row = el("div", "nq-row"); row.appendChild(b);
      var lede = s.node.querySelector(".lede"), h2 = s.node.querySelector("h2"), wrap = s.node.querySelector(".wrap");
      var anchor = lede || h2;
      if (s.key === "about" || !anchor) { var col = s.node.querySelector(".about-body") || (wrap && wrap.lastElementChild); (col || s.node).appendChild(row); }
      else if (s.key === "faq") { var last = wrap && wrap.lastElementChild; (last || s.node).appendChild(row); }
      else anchor.insertAdjacentElement("afterend", row);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
