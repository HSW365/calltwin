/* New Ark "Ask Marcus" chat box.
 * One script for every page: adds an "ask a question" button to each section of the site and a
 * chat pop-up. TALK365 voice: "Talk to us" starts a hands-free conversation (Marcus speaks, then listens
 * again after each reply) using the browser's own speech features (free, no phone call). Visitors can
 * always type instead. The language follows the browser, the picker or what the visitor writes. Browsers without speech recognition get the written chat only.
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
    ".nq-topic{flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 12px 6px 18px;background:#f3f6fa;border-bottom:1px solid #d9e0e8;font-size:13px;color:#5f6d7e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.nq-topic b{color:#0b2a4a;font-weight:700}",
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
    ".nq-topic span{min-width:0;overflow:hidden;text-overflow:ellipsis}.nq-lang{flex:none;margin-left:auto;max-width:170px;height:44px;padding:0 8px;border:1px solid #d9e0e8;border-radius:8px;background:#fff;color:#0b2a4a;font:600 16px/1 'Libre Franklin',system-ui,sans-serif;cursor:pointer}.nq-lang:focus-visible{outline:3px solid #1c5fb8;outline-offset:1px}",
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

  // Languages: code, speech code, name, then the chat's own phrases (see K for the order). English is the default text.
  var K = ["hello", "ph", "listening", "speaking", "stop", "check", "micErr", "fail", "q1", "q2"];
  var LANGS = [
    ["en", "en-US", "English", "Hi, I'm Marcus, New Ark's AI assistant. How can I help?", "Talk or type", "Listening. Go ahead.", "Marcus is speaking", "Stop talking", "Check the number, then press send", "I didn't catch that. Tap the mic to try again, or type it.", "I couldn't get an answer through just now. Please send your message again in a moment.", "", ""],
    ["es", "es-US", "Español", "Hola, soy Marcus, el asistente de IA de New Ark. ¿En qué puedo ayudarle?", "Hable o escriba", "Escuchando...", "Marcus está hablando", "Dejar de hablar", "Revise el número y pulse enviar", "El micrófono no funcionó. Inténtelo de nuevo o escriba.", "No pude responder. Envíe su mensaje otra vez en un momento.", "¿Qué servicios ofrecen?", "¿El presupuesto es gratis?"],
    ["pt", "pt-BR", "Português", "Olá, sou o Marcus, o assistente de IA da New Ark. Como posso ajudar?", "Fale ou escreva", "Ouvindo...", "Marcus está falando", "Parar de falar", "Confira o número e toque em enviar", "O microfone não funcionou. Tente de novo ou escreva.", "Não consegui responder. Envie a mensagem de novo em instantes.", "Quais serviços vocês oferecem?", "O orçamento é grátis?"],
    ["fr", "fr-FR", "Français", "Bonjour, je suis Marcus, l'assistant IA de New Ark. Comment puis-je vous aider ?", "Parlez ou écrivez", "J'écoute...", "Marcus parle", "Arrêter de parler", "Vérifiez le numéro, puis envoyez", "Le micro n'a pas fonctionné. Réessayez ou écrivez.", "Je n'ai pas pu répondre. Renvoyez votre message dans un instant.", "Quels services proposez-vous ?", "Le devis est-il gratuit ?"],
    ["ht", "ht-HT", "Kreyòl ayisyen", "Bonjou, mwen se Marcus, asistan IA New Ark. Kijan mwen ka ede w?", "Pale oswa ekri", "M ap koute...", "Marcus ap pale", "Sispann pale", "Verifye nimewo a, epi voye l", "Mikwo a pa mache. Eseye ankò oswa ekri.", "Mwen pa t ka reponn. Voye mesaj la ankò talè.", "Ki sèvis nou ofri?", "Èske estimasyon an gratis?"],
    ["it", "it-IT", "Italiano", "Salve, sono Marcus, l'assistente IA di New Ark. Come posso aiutarla?", "Parli o scriva", "In ascolto...", "Marcus sta parlando", "Smetti di parlare", "Controlli il numero e prema invia", "Il microfono non ha funzionato. Riprovi o scriva.", "Non sono riuscito a rispondere. Invii di nuovo il messaggio tra poco.", "Quali servizi offrite?", "Il preventivo è gratuito?"],
    ["de", "de-DE", "Deutsch", "Hallo, ich bin Marcus, der KI-Assistent von New Ark. Wie kann ich helfen?", "Sprechen oder tippen", "Ich höre zu...", "Marcus spricht", "Gespräch beenden", "Nummer prüfen, dann senden", "Das Mikrofon hat nicht funktioniert. Bitte erneut versuchen oder tippen.", "Ich konnte nicht antworten. Bitte gleich noch einmal senden.", "Welche Leistungen bieten Sie an?", "Ist der Kostenvoranschlag kostenlos?"],
    ["nl", "nl-NL", "Nederlands", "Hallo, ik ben Marcus, de AI-assistent van New Ark. Hoe kan ik helpen?", "Praat of typ", "Ik luister...", "Marcus praat", "Stop met praten", "Controleer het nummer en druk op verzenden", "De microfoon werkte niet. Probeer opnieuw of typ.", "Ik kon niet antwoorden. Stuur uw bericht zo nog eens.", "Welke diensten bieden jullie?", "Is een offerte gratis?"],
    ["pl", "pl-PL", "Polski", "Dzień dobry, jestem Marcus, asystent AI firmy New Ark. Jak mogę pomóc?", "Mów lub pisz", "Słucham...", "Marcus mówi", "Zakończ rozmowę", "Sprawdź numer i naciśnij wyślij", "Mikrofon nie zadziałał. Spróbuj ponownie lub napisz.", "Nie udało się odpowiedzieć. Wyślij wiadomość ponownie za chwilę.", "Jakie usługi oferujecie?", "Czy wycena jest bezpłatna?"],
    ["uk", "uk-UA", "Українська", "Вітаю, я Маркус, ШІ-асистент New Ark. Чим можу допомогти?", "Говоріть або пишіть", "Слухаю...", "Маркус говорить", "Завершити розмову", "Перевірте номер і натисніть надіслати", "Мікрофон не спрацював. Спробуйте ще раз або напишіть.", "Не вдалося відповісти. Надішліть повідомлення ще раз за мить.", "Які послуги ви надаєте?", "Чи безкоштовна оцінка вартості?"],
    ["ru", "ru-RU", "Русский", "Здравствуйте, я Маркус, ИИ-ассистент New Ark. Чем могу помочь?", "Говорите или пишите", "Слушаю...", "Маркус говорит", "Закончить разговор", "Проверьте номер и нажмите отправить", "Микрофон не сработал. Попробуйте ещё раз или напишите.", "Не удалось ответить. Отправьте сообщение ещё раз чуть позже.", "Какие услуги вы предлагаете?", "Оценка стоимости бесплатная?"],
    ["ro", "ro-RO", "Română", "Bună ziua, sunt Marcus, asistentul AI al New Ark. Cu ce vă pot ajuta?", "Vorbiți sau scrieți", "Ascult...", "Marcus vorbește", "Oprește conversația", "Verificați numărul, apoi trimiteți", "Microfonul nu a funcționat. Încercați din nou sau scrieți.", "Nu am putut răspunde. Trimiteți mesajul din nou imediat.", "Ce servicii oferiți?", "Devizul este gratuit?"],
    ["hu", "hu-HU", "Magyar", "Jó napot, Marcus vagyok, a New Ark MI-asszisztense. Miben segíthetek?", "Beszéljen vagy írjon", "Hallgatom...", "Marcus beszél", "Beszélgetés vége", "Ellenőrizze a számot, majd küldje el", "A mikrofon nem működött. Próbálja újra vagy írjon.", "Nem sikerült válaszolni. Küldje el újra egy pillanat múlva.", "Milyen szolgáltatásaik vannak?", "Ingyenes az árajánlat?"],
    ["el", "el-GR", "Ελληνικά", "Γεια σας, είμαι ο Marcus, ο βοηθός AI της New Ark. Πώς μπορώ να βοηθήσω;", "Μιλήστε ή γράψτε", "Σας ακούω...", "Ο Marcus μιλάει", "Τέλος ομιλίας", "Ελέγξτε τον αριθμό και πατήστε αποστολή", "Το μικρόφωνο δεν λειτούργησε. Δοκιμάστε ξανά ή γράψτε.", "Δεν μπόρεσα να απαντήσω. Στείλτε ξανά το μήνυμα σε λίγο.", "Ποιες υπηρεσίες προσφέρετε;", "Είναι δωρεάν η εκτίμηση;"],
    ["sq", "sq-AL", "Shqip", "Përshëndetje, jam Marcus, asistenti AI i New Ark. Si mund t'ju ndihmoj?", "Flisni ose shkruani", "Po dëgjoj...", "Marcus po flet", "Ndalo bisedën", "Kontrolloni numrin, pastaj dërgojeni", "Mikrofoni nuk funksionoi. Provoni përsëri ose shkruani.", "Nuk munda të përgjigjem. Dërgojeni përsëri pas pak.", "Çfarë shërbimesh ofroni?", "A është falas vlerësimi?"],
    ["tr", "tr-TR", "Türkçe", "Merhaba, ben Marcus, New Ark'ın yapay zeka asistanıyım. Nasıl yardımcı olabilirim?", "Konuşun veya yazın", "Dinliyorum...", "Marcus konuşuyor", "Konuşmayı bitir", "Numarayı kontrol edip gönderin", "Mikrofon çalışmadı. Tekrar deneyin veya yazın.", "Yanıt veremedim. Mesajınızı birazdan tekrar gönderin.", "Hangi hizmetleri sunuyorsunuz?", "Fiyat teklifi ücretsiz mi?"],
    ["ar", "ar-SA", "العربية", "مرحبًا، أنا ماركوس، المساعد الذكي لشركة New Ark. كيف يمكنني مساعدتك؟", "تحدث أو اكتب", "أستمع إليك...", "ماركوس يتحدث", "إنهاء المحادثة", "تحقق من الرقم ثم اضغط إرسال", "لم يعمل الميكروفون. حاول مرة أخرى أو اكتب.", "لم أتمكن من الرد. أرسل رسالتك مرة أخرى بعد قليل.", "ما الخدمات التي تقدمونها؟", "هل التقدير مجاني؟"],
    ["he", "he-IL", "עברית", "שלום, אני מרקוס, עוזר הבינה המלאכותית של New Ark. איך אפשר לעזור?", "דברו או הקלידו", "מקשיב...", "מרקוס מדבר", "סיום השיחה", "בדקו את המספר ולחצו שליחה", "המיקרופון לא פעל. נסו שוב או הקלידו.", "לא הצלחתי לענות. שלחו שוב בעוד רגע.", "אילו שירותים אתם מציעים?", "האם הצעת המחיר חינם?"],
    ["fa", "fa-IR", "فارسی", "سلام، من مارکوس هستم، دستیار هوش مصنوعی New Ark. چطور می‌توانم کمک کنم؟", "صحبت کنید یا بنویسید", "گوش می‌دهم...", "مارکوس صحبت می‌کند", "پایان گفتگو", "شماره را بررسی و ارسال کنید", "میکروفون کار نکرد. دوباره امتحان کنید یا بنویسید.", "نتوانستم پاسخ دهم. کمی بعد دوباره بفرستید.", "چه خدماتی دارید؟", "آیا برآورد قیمت رایگان است؟"],
    ["ur", "ur-PK", "اردو", "السلام علیکم، میں مارکس ہوں، New Ark کا اے آئی اسسٹنٹ۔ میں کیسے مدد کر سکتا ہوں؟", "بولیں یا لکھیں", "سن رہا ہوں...", "مارکس بول رہا ہے", "بات چیت ختم کریں", "نمبر چیک کریں، پھر بھیجیں", "مائیکروفون نہیں چلا۔ دوبارہ کوشش کریں یا لکھیں۔", "جواب نہیں دے سکا۔ تھوڑی دیر میں دوبارہ بھیجیں۔", "آپ کون سی خدمات دیتے ہیں؟", "کیا تخمینہ مفت ہے؟"],
    ["hi", "hi-IN", "हिन्दी", "नमस्ते, मैं मार्कस हूँ, New Ark का एआई सहायक। मैं कैसे मदद कर सकता हूँ?", "बोलें या लिखें", "सुन रहा हूँ...", "मार्कस बोल रहा है", "बातचीत बंद करें", "नंबर जाँचें, फिर भेजें", "माइक्रोफ़ोन नहीं चला। फिर कोशिश करें या लिखें।", "जवाब नहीं दे सका। थोड़ी देर में फिर भेजें।", "आप कौन सी सेवाएँ देते हैं?", "क्या अनुमान मुफ़्त है?"],
    ["gu", "gu-IN", "ગુજરાતી", "નમસ્તે, હું માર્કસ છું, New Arkનો એઆઈ સહાયક. હું કેવી રીતે મદદ કરી શકું?", "બોલો અથવા લખો", "સાંભળી રહ્યો છું...", "માર્કસ બોલી રહ્યો છે", "વાતચીત બંધ કરો", "નંબર તપાસો, પછી મોકલો", "માઇક્રોફોન ચાલ્યો નહીં. ફરી પ્રયાસ કરો અથવા લખો.", "જવાબ આપી શક્યો નહીં. થોડી વારમાં ફરી મોકલો.", "તમે કઈ સેવાઓ આપો છો?", "શું અંદાજ મફત છે?"],
    ["pa", "pa-Guru-IN", "ਪੰਜਾਬੀ", "ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਮਾਰਕਸ ਹਾਂ, New Ark ਦਾ ਏਆਈ ਸਹਾਇਕ। ਮੈਂ ਕਿਵੇਂ ਮਦਦ ਕਰ ਸਕਦਾ ਹਾਂ?", "ਬੋਲੋ ਜਾਂ ਲਿਖੋ", "ਸੁਣ ਰਿਹਾ ਹਾਂ...", "ਮਾਰਕਸ ਬੋਲ ਰਿਹਾ ਹੈ", "ਗੱਲਬਾਤ ਬੰਦ ਕਰੋ", "ਨੰਬਰ ਜਾਂਚੋ, ਫਿਰ ਭੇਜੋ", "ਮਾਈਕ੍ਰੋਫ਼ੋਨ ਨਹੀਂ ਚੱਲਿਆ। ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ ਜਾਂ ਲਿਖੋ।", "ਜਵਾਬ ਨਹੀਂ ਦੇ ਸਕਿਆ। ਥੋੜ੍ਹੀ ਦੇਰ ਵਿੱਚ ਫਿਰ ਭੇਜੋ।", "ਤੁਸੀਂ ਕਿਹੜੀਆਂ ਸੇਵਾਵਾਂ ਦਿੰਦੇ ਹੋ?", "ਕੀ ਅੰਦਾਜ਼ਾ ਮੁਫ਼ਤ ਹੈ?"],
    ["bn", "bn-BD", "বাংলা", "নমস্কার, আমি মার্কাস, New Ark-এর এআই সহকারী। কীভাবে সাহায্য করতে পারি?", "বলুন বা লিখুন", "শুনছি...", "মার্কাস কথা বলছে", "কথা বন্ধ করুন", "নম্বরটি দেখে পাঠান", "মাইক্রোফোন কাজ করেনি। আবার চেষ্টা করুন বা লিখুন।", "উত্তর দিতে পারিনি। একটু পরে আবার পাঠান।", "আপনারা কী কী সেবা দেন?", "খরচের হিসাব কি বিনামূল্যে?"],
    ["zh", "zh-CN", "简体中文", "您好，我是 Marcus，New Ark 的人工智能助手。有什么可以帮您？", "说话或输入", "正在听...", "Marcus 正在说话", "停止对话", "请核对号码后发送", "麦克风没有成功。请重试或输入文字。", "暂时无法回复，请稍后再发一次。", "你们提供哪些服务？", "估价免费吗？"],
    ["zt", "zh-TW", "繁體中文", "您好，我是 Marcus，New Ark 的人工智慧助理。有什麼可以幫您？", "說話或輸入", "正在聽...", "Marcus 正在說話", "停止對話", "請核對號碼後送出", "麥克風沒有成功。請重試或輸入文字。", "暫時無法回覆，請稍後再傳一次。", "你們提供哪些服務？", "估價免費嗎？"],
    ["ja", "ja-JP", "日本語", "こんにちは。New ArkのAIアシスタント、マーカスです。ご用件をお聞かせください。", "話すか入力", "聞いています...", "マーカスが話しています", "会話を終える", "番号を確認して送信してください", "マイクが使えませんでした。もう一度試すか入力してください。", "返信できませんでした。少ししてからもう一度送信してください。", "どんなサービスがありますか？", "見積もりは無料ですか？"],
    ["ko", "ko-KR", "한국어", "안녕하세요, New Ark의 AI 도우미 마커스입니다. 무엇을 도와드릴까요?", "말하거나 입력하세요", "듣고 있어요...", "마커스가 말하는 중", "대화 끝내기", "번호를 확인하고 보내세요", "마이크가 작동하지 않았어요. 다시 시도하거나 입력하세요.", "답변하지 못했어요. 잠시 후 다시 보내 주세요.", "어떤 서비스를 제공하나요?", "견적은 무료인가요?"],
    ["vi", "vi-VN", "Tiếng Việt", "Xin chào, tôi là Marcus, trợ lý AI của New Ark. Tôi có thể giúp gì?", "Nói hoặc nhập", "Đang nghe...", "Marcus đang nói", "Dừng trò chuyện", "Kiểm tra số rồi nhấn gửi", "Micrô không hoạt động. Hãy thử lại hoặc nhập.", "Tôi chưa trả lời được. Vui lòng gửi lại sau giây lát.", "Bạn cung cấp dịch vụ nào?", "Báo giá có miễn phí không?"],
    ["tl", "fil-PH", "Tagalog", "Kumusta, ako si Marcus, ang AI assistant ng New Ark. Paano ako makakatulong?", "Magsalita o mag-type", "Nakikinig...", "Nagsasalita si Marcus", "Itigil ang usapan", "Tingnan ang numero, saka ipadala", "Hindi gumana ang mikropono. Subukan ulit o mag-type.", "Hindi ako nakasagot. Ipadala ulit maya-maya.", "Anong mga serbisyo ang inaalok ninyo?", "Libre ba ang estimate?"],
    ["sw", "sw-KE", "Kiswahili", "Habari, mimi ni Marcus, msaidizi wa AI wa New Ark. Nikusaidie vipi?", "Zungumza au andika", "Nasikiliza...", "Marcus anazungumza", "Acha kuzungumza", "Hakiki nambari, kisha tuma", "Maikrofoni haikufanya kazi. Jaribu tena au andika.", "Sikuweza kujibu. Tuma ujumbe tena baada ya muda mfupi.", "Mnatoa huduma gani?", "Je, makadirio ni bure?"]
  ].map(function (a) { var o = { code: a[0], speech: a[1], name: a[2] }; K.forEach(function (k, i) { o[k] = a[i + 3]; }); return o; });
  var RTL = /^(ar|he|fa|ur)$/;
  function langBy(code) { return LANGS.filter(function (l) { return l.code === code; })[0]; }
  function fromTag(tag) {
    tag = String(tag || "").toLowerCase();
    if (/^zh-(tw|hk|mo|hant)/.test(tag)) return langBy("zt");
    var two = tag.split("-")[0]; if (two === "fil") two = "tl"; if (two === "iw") two = "he";
    return langBy(two);
  }
  // Writing systems that give the language away. The first code is the best guess for that script.
  var SCRIPTS = [[/[\u3040-\u30ff]/, ["ja"]], [/[\uac00-\ud7af]/, ["ko"]], [/[\u4e00-\u9fff]/, ["zh", "zt", "ja"]], [/[іїєґ]/i, ["uk"]], [/[\u0400-\u04ff]/, ["ru", "uk"]],
    [/[\u0370-\u03ff]/, ["el"]], [/[\u0590-\u05ff]/, ["he"]], [/[ٹڈڑںےہ]/, ["ur"]], [/[\u0600-\u06ff]/, ["ar", "fa", "ur"]], [/[\u0900-\u097f]/, ["hi"]], [/[\u0980-\u09ff]/, ["bn"]], [/[\u0a00-\u0a7f]/, ["pa"]], [/[\u0a80-\u0aff]/, ["gu"]]];
  function detect(text, now) {
    for (var i = 0; i < SCRIPTS.length; i++) if (SCRIPTS[i][0].test(text)) return SCRIPTS[i][1].indexOf(now.code) >= 0 ? now : langBy(SCRIPTS[i][1][0]);
    return now.code === "en" && SPANISH.test(text) ? langBy("es") : now;
  }
  // Marcus is a calm male voice. Browsers don't label voices male or female, so known names are matched.
  var MALE = /\b(andrew|brian|guy|davis|roger|christopher|eric|steffan|evan|nathan|aaron|tom|alex|david|mark|reed|daniel|george|jorge|juan|diego|carlos|jacques|thomas|nicolas|henri|claude|paul|luca|cosimo|markus|stefan|conrad|killian|xander|maarten|krzysztof|marek|yuri|dmitry|pavel|ostap|emil|tamas|stefanos|ahmet|tolga|maged|majed|hamed|shakir|naayf|avri|asaf|farid|asad|salman|rishi|madhur|hemant|niranjan|pradeep|bashkar|yunxi|yunyang|yunjian|kangkang|yunjhe|zhiwei|li-mu|otoya|keita|ichiro|hattori|injoon|minsu|namminh|an|angelo|rafiki|raul|pablo|felipe|antonio|alvaro|ilir)\b|\bmale\b/i;
  function voiceScore(v, want) {
    var n = v.name || "", male = MALE.test(n) && !/female/i.test(n);
    return (v.lang.replace("_", "-").toLowerCase() === want.toLowerCase() ? 3 : 0) + (male ? 6 : 0) + (/natural|premium|enhanced|neural/i.test(n) ? 2 : 0) + (/^(microsoft )?(andrew|brian|evan|nathan|aaron)\b/i.test(n) ? 1 : 0);
  }
  // Phone numbers typed or heard in other digits (Arabic, Hindi, Bengali...) become 0-9.
  function plainDigits(t) {
    return String(t).replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\uff10-\uff19]/g, function (c) {
      var n = c.charCodeAt(0);
      return String(n - [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xff10].filter(function (z) { return n >= z && n <= z + 9; })[0]);
    });
  }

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
    var lang = null;
    try { lang = langBy(localStorage.getItem("nq-lang")); } catch (e) {}
    (navigator.languages || [navigator.language]).slice(0, 1).forEach(function (t) { lang = lang || fromTag(t); });
    lang = lang || langBy("en");

    // ---- pop-up ----
    var root = el("div", "nq-root");
    var fab = el("button", "nq-fab"); fab.type = "button"; fab.innerHTML = ICON_CHAT; var fabText = el("span"); fab.appendChild(fabText);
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
      var to = detect(text, lang).speech, two = to.split("-")[0].toLowerCase(), voices = synth.getVoices() || [];
      var near = voices.filter(function (v) { return v.lang.toLowerCase().split(/[-_]/)[0] === two; });
      var fit = near.map(function (v, i) { return { v: v, n: voiceScore(v, to) - i / 1000 }; }).sort(function (a, b) { return b.n - a.n; }).map(function (o) { return o.v; })[0];
      // This device has no voice for the language: leave the reply in writing instead of reading it with the wrong accent.
      if (voices.length && !fit) { done(); return; }
      u.lang = to; if (fit) u.voice = fit;
      // Calm delivery: a little slower, and lower when the device has no known male voice.
      u.rate = 0.93; u.pitch = fit && MALE.test(fit.name) ? 0.95 : 0.8;
      u.onend = done; u.onerror = done;
      timer = setTimeout(function () { if (id === speech) { synth.cancel(); done(); } }, 5000 + text.length * 120);
      synth.speak(u);
    }
    setVoice(false);
    head.appendChild(av); head.appendChild(who); if (synth) head.appendChild(vo); head.appendChild(x);
    var topic = el("div", "nq-topic"), topicText = el("span"), pick = el("select", "nq-lang");
    pick.setAttribute("aria-label", "Language");
    LANGS.forEach(function (l) { var o = el("option", null, l.name); o.value = l.code; pick.appendChild(o); });
    topic.appendChild(topicText); topic.appendChild(pick);
    var log = el("div", "nq-log"); log.setAttribute("aria-live", "polite");
    var form = el("form", "nq-form");
    var input = el("textarea", "nq-in"); input.rows = 1; input.placeholder = "Type your question"; input.dir = "auto"; input.setAttribute("aria-label", "Type your question"); input.maxLength = 600;
    var send = el("button", "nq-send"); send.type = "submit"; send.innerHTML = ICON_SEND; send.setAttribute("aria-label", "Send"); send.disabled = true;
    var mic = null, rec = null, listening = false;
    if (Recognition) {
      mic = el("button", "nq-mic"); mic.type = "button"; mic.innerHTML = ICON_MIC; mic.setAttribute("aria-label", "Talk to Marcus"); mic.title = "TALK365: tap and speak";
      form.appendChild(mic);
    }
    form.appendChild(input); form.appendChild(send);
    var foot = el("div", "nq-foot"); foot.appendChild(document.createTextNode("Marcus is an AI assistant. Emergency? Say so here and leave your name and address. It goes straight to the owner."));
    var bar = el("div", "nq-live-bar"), barText = el("span", null, ""), barStop = el("button"); barStop.type = "button";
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
      if (talking) status(lang.speaking);
      say(text, function () { if (talking) listen(); });
    }

    function scroll() { log.scrollTop = log.scrollHeight; }
    function bubble(text, kind) { var p = el("div", "nq-m nq-" + kind, text); p.dir = "auto"; log.insertBefore(p, dots && dots.parentNode === log ? dots : null); scroll(); return p; }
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
      bubble(lang.fail, "s");
    }
    function dropChips() { if (chipsBox && chipsBox.parentNode) chipsBox.parentNode.removeChild(chipsBox); chipsBox = null; }
    function greet(c) {
      topicText.textContent = "";
      if (lang.code === "en") { topicText.appendChild(document.createTextNode("Asking about: ")); topicText.appendChild(el("b", null, c.label)); }
      var key = lang.code === "en" ? c.key : lang.code;
      if (greeted[key]) return; greeted[key] = true;
      dropChips();
      bubble(lang.code === "en" ? c.hello : lang.hello, "a");
      chipsBox = el("div", "nq-chips");
      (lang.code === "en" ? c.chips : [lang.q1, lang.q2]).forEach(function (q) { var b = el("button", "nq-chip", q); b.dir = "auto"; b.type = "button"; b.addEventListener("click", function () { ask(q); }); chipsBox.appendChild(b); });
      log.appendChild(chipsBox); scroll();
    }

    function ask(text) {
      text = plainDigits(text || "").trim().slice(0, 600);
      if (!text || waiting) return;
      setLang(detect(text, lang));
      hush(); if (rec && listening) rec.abort();
      if (talking) status("...");
      dropChips(); bubble(text, "u"); turns.push({ role: "user", content: text });
      input.value = ""; grow(); setWaiting(true);
      fetch(CHAT_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: turns.slice(-24), section: ctx.prompt, lang: lang.code === "en" ? "" : lang.name }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); })
        .then(function (o) {
          if (!o.r.ok || !o.j.ok || !o.j.reply) throw new Error(o.j.error || "chat failed");
          setWaiting(false); turns.push({ role: "assistant", content: o.j.reply }); bubble(o.j.reply, "a"); speakThenListen(o.j.reply);
        })
        .catch(function (e) { console.error("[ask marcus]", e); turns.pop(); if (waiting) fail(); });
    }
    function grow() { input.style.height = "auto"; input.style.height = Math.min(120, input.scrollHeight + 2) + "px"; send.disabled = waiting || !input.value.trim(); }

    // Switches the chat's own words, the microphone and the spoken voice. Marcus answers in the same language.
    function setLang(l) {
      lang = l; pick.value = l.code;
      input.placeholder = Recognition ? l.ph : (l.code === "en" ? "Type your question" : "");
      fabText.textContent = l.code !== "en" ? (Recognition ? l.ph : "Marcus") : Recognition ? "Need a quick answer? Talk or type" : "Need a quick answer?";
      barStop.textContent = l.stop; bar.dir = RTL.test(l.code) ? "rtl" : "ltr";
      if (rec) rec.lang = l.speech;
    }
    pick.addEventListener("change", function () {
      var was = talking; stopTalking(); setLang(langBy(pick.value));
      try { localStorage.setItem("nq-lang", lang.code); } catch (e) {}
      greet(ctx);
      if (was) { setTalking(true); setTimeout(function () { if (talking) speakThenListen(lang.hello); }, 250); }
    });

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
      speakThenListen(lang.hello);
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
      rec.interimResults = false;
      var live = function (on) { listening = on; mic.classList.toggle("nq-live", on); mic.setAttribute("aria-label", on ? "Stop listening" : "Talk to Marcus"); input.placeholder = on ? "..." : lang.ph; };
      rec.onstart = function () { live(true); if (talking) status(lang.listening); };
      rec.onend = function () { live(false); };
      rec.onresult = function (e) {
        var heard = plainDigits(e.results[0][0].transcript || "").trim();
        if (!heard) return;
        // Numbers are easy to mishear, so the visitor checks them before sending.
        if (heard.replace(/\D/g, "").length >= 7 || waiting) {
          input.value = (input.value + " " + heard).trim(); grow(); input.focus();
          if (talking) status(lang.check);
        }
        else ask(heard);
      };
      rec.onerror = function (e) {
        live(false);
        if (e.error === "aborted") return;
        setTalking(false);
        bubble(lang.code !== "en" ? lang.micErr : e.error === "not-allowed" ? "The microphone is blocked. You can allow it in your browser, or type your question." : lang.micErr, "s");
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
    setLang(lang);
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
