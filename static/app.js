(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const md = window.renderMarkdown;
  const enc = encodeURIComponent;

  const S = { topics: {}, grade: "Grade 8", subject: "", topic: "", images: { web: null, commons: null, draw: null }, src: "web", sel: 0, study: null, fc: 0, order: [], qi: 0, score: 0, answers: [], ctrl: null, token: 0 };
  const POPULAR = ["Water cycle", "Photosynthesis", "Human heart", "Solar system", "Volcanoes", "Electric circuits", "French Revolution", "Mughal Empire"];

  /* theme + toast */
  $("#theme").addEventListener("click", () => {
    const r = document.documentElement, n = r.dataset.theme === "dark" ? "light" : "dark";
    r.dataset.theme = n; try { localStorage.setItem("lumen-theme", n); } catch (e) {}
    if (S.study) drawMap(S.study.map, true);
  });
  const toast = (m) => { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200); };

  /* custom topics (v1's "teacher approved" topics, kept in this browser) */
  const mine = () => { try { return JSON.parse(localStorage.getItem("lumen-mine") || "{}"); } catch (e) { return {}; } };
  const saveMine = (m) => { try { localStorage.setItem("lumen-mine", JSON.stringify(m)); } catch (e) {} };

  /* ---------- routing ---------- */
  const show = (id) => { $$(".view").forEach((v) => (v.hidden = v.id !== id)); };
  function route() {
    const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
    if (parts[0] === "t" && parts[3]) { show("v-topic"); openTopic(parts[3], parts[1], parts[2] === "-" ? "" : parts[2]); }
    else if (parts[0] === "browse") { show("v-browse"); browse(parts[1], parts[2]); }
    else { show("v-home"); }
    scrollTo(0, 0);
  }
  const topicHash = (topic, grade, subject) => `#/t/${enc(grade)}/${enc(subject || "-")}/${enc(topic)}`;
  addEventListener("hashchange", route);

  /* ---------- home ---------- */
  fetch("/api/topics").then((r) => r.json()).then((t) => {
    S.topics = t;
    const g = $("#grade");
    g.innerHTML = Object.keys(t).map((k) => `<option${k === "Grade 8" ? " selected" : ""}>${esc(k)}</option>`).join("");
    route();
  });
  fetch("/api/health").then((r) => r.json()).then((h) => { if (!h.draw) $('.src-tabs [data-src="draw"]').hidden = true; }).catch(() => {});
  $("#popular").innerHTML = POPULAR.map((p) => `<button type="button">${esc(p)}</button>`).join("");
  $$("#popular button").forEach((b) => b.addEventListener("click", () => { location.hash = topicHash(b.textContent, $("#grade").value, ""); }));
  $("#search").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("#q").value.trim(); if (!q) return;
    const g = $("#grade").value;
    const subj = Object.entries(S.topics[g] || {}).find(([, list]) => list.some((x) => x.toLowerCase() === q.toLowerCase()))?.[0] || "";
    location.hash = topicHash(q, g, subj);
  });

  /* ---------- browse ---------- */
  function browse(grade, subject) {
    const grades = Object.keys(S.topics); if (!grades.length) return;
    grade = grades.includes(grade) ? grade : grades[3] || grades[0];
    const subjects = Object.keys(S.topics[grade]);
    subject = subjects.includes(subject) ? subject : subjects[0];
    $("#b-grades").innerHTML = grades.map((g) => `<button role="tab" type="button" aria-selected="${g === grade}" data-g="${esc(g)}">${esc(g)}</button>`).join("");
    $("#b-subjects").innerHTML = subjects.map((s) => `<button role="tab" type="button" aria-selected="${s === subject}" data-s="${esc(s)}">${esc(s)}</button>`).join("");
    $$("#b-grades button").forEach((b) => b.addEventListener("click", () => (location.hash = `#/browse/${enc(b.dataset.g)}`)));
    $$("#b-subjects button").forEach((b) => b.addEventListener("click", () => (location.hash = `#/browse/${enc(grade)}/${enc(b.dataset.s)}`)));
    const m = mine(), own = (m[grade] && m[grade][subject]) || [];
    const clean = (t) => t.replace(/^Teacher Approved - /i, "");
    const all = [...own.map((t) => [t, true]), ...S.topics[grade][subject].map((t) => [clean(t), false])];
    $("#b-topics").innerHTML = all.map(([t, own], i) => `<a href="${topicHash(t, grade, subject)}" class="${own ? "mine" : ""}" style="animation-delay:${Math.min(i, 30) * 12}ms"><i>${own ? "★" : esc(t.slice(0, 1))}</i>${esc(t)}</a>`).join("");
    const form = $("#add-topic");
    form.onsubmit = (e) => {
      e.preventDefault();
      const v = $("#add-name").value.trim(); if (v.length < 2) return;
      const mm = mine(); mm[grade] = mm[grade] || {}; mm[grade][subject] = [v, ...(mm[grade][subject] || []).filter((x) => x !== v)].slice(0, 30);
      saveMine(mm); $("#add-name").value = ""; browse(grade, subject); toast(`Added “${v}” to ${grade} ${subject}`);
    };
  }

  /* ---------- SSE ---------- */
  async function sse(url, body, onEvent, signal) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Request failed (${res.status})`);
    const rd = res.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const blk = buf.slice(0, i); buf = buf.slice(i + 2); let ev = "message", data = "";
        blk.split("\n").forEach((l) => { if (l.startsWith("event:")) ev = l.slice(6).trim(); else if (l.startsWith("data:")) data += l.slice(5).trim(); });
        if (data) onEvent(ev, JSON.parse(data));
      }
    }
  }

  /* ---------- topic ---------- */
  function openTopic(topic, grade, subject) {
    S.ctrl?.abort(); S.ctrl = new AbortController(); const token = ++S.token;
    Object.assign(S, { topic, grade, subject, images: { web: null, commons: null, draw: null }, src: "web", sel: 0, study: null, shift: 0 });
    window.speechSynthesis?.cancel(); $("#ex-read").setAttribute("aria-pressed", "false");
    document.title = `${topic} · Lumen`;
    $("#t-title").textContent = topic;
    $("#lvl").textContent = grade + (subject ? ` · ${subject}` : "");
    $("#crumbs").innerHTML = `<a href="#/">Home</a> › <a href="#/browse/${enc(grade)}">${esc(grade)}</a>${subject ? ` › <a href="#/browse/${enc(grade)}/${enc(subject)}">${esc(subject)}</a>` : ""} › <span>${esc(topic)}</span>`;
    $$(".src-tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.src === "web"));
    $("#fact").hidden = true;
    loadImages("web", token);
    loadExplain(token);
    loadStudy(token);
  }
  const body = () => ({ topic: S.topic, grade: S.grade, subject: S.subject });
  const grades = () => Object.keys(S.topics);
  const shifted = () => { const g = grades(), i = g.indexOf(S.grade); return i < 0 ? S.grade : g[Math.max(0, Math.min(g.length - 1, i + S.shift))]; };
  const explainBody = () => ({ ...body(), grade: shifted() });
  const clean = (t) => t.replace(/^Teacher Approved - /i, "");
  const randomTopic = (grade) => {
    const subs = S.topics[grade] || {}, names = Object.keys(subs); if (!names.length) return null;
    const subject = names[Math.floor(Math.random() * names.length)], list = subs[subject];
    return { topic: clean(list[Math.floor(Math.random() * list.length)]), grade, subject };
  };

  async function loadImages(src, token) {
    S.src = src; S.sel = 0;
    $("#img-note").hidden = true;
    if (S.images[src]) return renderImages();
    $("#stage").innerHTML = '<div class="sk-img"></div>'; $("#thumbs").innerHTML = ""; $("#cap").textContent = "";
    if (src === "draw") {
      $("#stage").innerHTML = `<div class="msg"><p>Generate a fresh illustration of <b>${esc(S.topic)}</b> with an AI image model.<br><small class="muted">Illustrations have no labels and can get details wrong. Use them for the picture, not the facts.</small></p><button class="btn" type="button" id="draw-go">✨ Draw it</button></div>`;
      $("#draw-go").addEventListener("click", async () => {
        $("#stage").innerHTML = '<div class="sk-img"></div><div class="msg" style="position:relative">Painting…</div>';
        try {
          const r = await fetch("/api/illustrate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body()) });
          const d = await r.json(); if (!r.ok) throw new Error(d.error);
          const url = d.url || `data:${d.mime || "image/png"};base64,${d.b64}`;
          S.images.draw = [{ src: "draw", full: url, thumb: url, title: `AI illustration of ${S.topic}`, site: "Generated with FLUX", page: "", license: "AI-generated" }];
          if (token === S.token && S.src === "draw") renderImages();
        } catch (e) { $("#stage").innerHTML = `<div class="msg err">${esc(e.message || "Couldn't draw that.")}</div>`; }
      });
      return;
    }
    try {
      const r = await fetch(`/api/images?topic=${enc(S.topic)}&grade=${enc(S.grade)}&subject=${enc(S.subject)}&source=${src}`, { signal: S.ctrl.signal });
      const d = await r.json(); if (!r.ok) throw new Error(d.error);
      if (token !== S.token) return;
      S.images[src] = d.items;
      if (d.note) { $("#img-note").textContent = d.note; $("#img-note").hidden = false; }
      if (S.src === src) renderImages();
    } catch (e) {
      if (e.name === "AbortError") return;
      $("#stage").innerHTML = `<div class="msg err">${esc(e.message || "Couldn't load diagrams.")}</div>`;
    }
  }
  function renderImages() {
    const list = S.images[S.src] || [];
    if (!list.length) {
      $("#stage").innerHTML = `<div class="msg">No diagrams found here.${S.src === "web" ? ' <br><button class="btn" type="button" id="try-commons">Try openly licensed diagrams</button>' : ""}</div>`;
      $("#try-commons")?.addEventListener("click", () => $('.src-tabs [data-src="commons"]').click());
      $("#thumbs").innerHTML = ""; $("#cap").textContent = ""; return;
    }
    $("#thumbs").innerHTML = list.length > 1 ? list.map((it, i) => `<button type="button" aria-label="Diagram ${i + 1}" aria-current="${i === S.sel}" data-i="${i}"><img src="${esc(it.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join("") : "";
    $$("#thumbs button").forEach((b) => {
      b.addEventListener("click", () => { S.sel = +b.dataset.i; pick(); });
      $("img", b).addEventListener("error", () => { b.hidden = true; }, { once: true });
    });
    pick();
  }
  function pick() {
    const it = (S.images[S.src] || [])[S.sel]; if (!it) return;
    $$("#thumbs button").forEach((b) => b.setAttribute("aria-current", +b.dataset.i === S.sel));
    const img = new Image(); img.referrerPolicy = "no-referrer"; img.alt = it.title || S.topic;
    img.onerror = () => { if (img.src !== it.thumb) img.src = it.thumb; };
    img.src = it.full;
    $("#stage").replaceChildren(img);
    const full = $("#v-full"), src = $("#v-src"), n = (S.images[S.src] || []).length;
    $("#v-acts").hidden = false;
    full.href = it.full;
    if (it.full.startsWith("data:")) full.setAttribute("download", `lumen-${S.topic.replace(/\W+/g, "-").toLowerCase()}.jpg`); else full.removeAttribute("download");
    full.textContent = it.full.startsWith("data:") ? "⇩ Download" : "⤢ Full size";
    src.hidden = !it.page; if (it.page) src.href = it.page;
    $("#v-prev").hidden = $("#v-next").hidden = n < 2;
    $("#cap").innerHTML = `<b>${esc(it.title || S.topic)}</b>${it.site ? ` · ${it.page ? `<a href="${esc(it.page)}" target="_blank" rel="noopener nofollow">${esc(it.site)}</a>` : esc(it.site)}` : ""}${it.license ? ` · ${esc(it.license)}` : ""}${it.author ? ` · ${esc(it.author)}` : ""}`;
  }
  const step = (d) => { const n = (S.images[S.src] || []).length; if (n) { S.sel = (S.sel + d + n) % n; pick(); } };
  $("#v-next").addEventListener("click", () => step(1));
  $("#v-prev").addEventListener("click", () => step(-1));
  $("#ex-simpler").addEventListener("click", () => { if (S.shift > -4) { S.shift -= 2; loadExplain(S.token); } else toast("That's the simplest level"); });
  $("#ex-deeper").addEventListener("click", () => { if (S.shift < 4) { S.shift += 2; loadExplain(S.token); } else toast("That's the deepest level"); });
  $("#ex-copy").addEventListener("click", async () => { try { await navigator.clipboard.writeText(S.explain || $("#explain").innerText); toast("Explanation copied"); } catch (e) {} });
  $("#ex-read").addEventListener("click", () => {
    const b = $("#ex-read");
    if (!("speechSynthesis" in window)) return toast("Read aloud isn't supported in this browser");
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); b.setAttribute("aria-pressed", "false"); return; }
    const u = new SpeechSynthesisUtterance(`${S.topic}. ${$("#explain").innerText}`);
    u.rate = 0.98; u.onend = u.onerror = () => b.setAttribute("aria-pressed", "false");
    b.setAttribute("aria-pressed", "true"); speechSynthesis.speak(u);
  });
  $("#next-topic").addEventListener("click", () => {
    const list = (S.topics[S.grade] || {})[S.subject];
    if (!list) { const r = randomTopic(S.grade); if (r) location.hash = topicHash(r.topic, r.grade, r.subject); return; }
    const names = list.map(clean), i = names.findIndex((t) => t.toLowerCase() === S.topic.toLowerCase());
    location.hash = topicHash(names[(i + 1) % names.length], S.grade, S.subject);
  });
  $("#rand-topic").addEventListener("click", () => { const r = randomTopic(S.grade in S.topics ? S.grade : grades()[3]); if (r) location.hash = topicHash(r.topic, r.grade, r.subject); });
  $("#surprise").addEventListener("click", () => { const r = randomTopic($("#grade").value); if (r) location.hash = topicHash(r.topic, r.grade, r.subject); });
  $$(".src-tabs button").forEach((b) => b.addEventListener("click", () => {
    $$(".src-tabs button").forEach((x) => x.setAttribute("aria-selected", x === b));
    loadImages(b.dataset.src, S.token);
  }));
  $("#stage").addEventListener("click", (e) => {
    const img = $("#stage img"); if (!img || e.target.closest("button")) return;
    const lb = $("#lightbox"); $("img", lb).src = img.src; lb.hidden = false;
  });
  $("#lightbox").addEventListener("click", () => ($("#lightbox").hidden = true));
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") $("#lightbox").hidden = true;
    if ($("#v-topic").hidden || /input|textarea|select/i.test(document.activeElement.tagName)) return;
    const n = (S.images[S.src] || []).length;
    if (e.key === "ArrowRight" && n) { S.sel = (S.sel + 1) % n; pick(); }
    if (e.key === "ArrowLeft" && n) { S.sel = (S.sel - 1 + n) % n; pick(); }
  });

  async function loadExplain(token) {
    const el = $("#explain");
    el.innerHTML = '<div class="sk"></div><div class="sk"></div><div class="sk s"></div><div class="sk"></div><div class="sk s"></div>';
    let acc = "", pending = false;
    const paint = (fin) => { if (token !== S.token) return; el.innerHTML = md(acc.replace(/^##\s/gm, "### ")); el.classList.toggle("caret", !fin); pending = false; };
    try {
      $("#lvl").textContent = shifted() + (S.subject ? ` · ${S.subject}` : "") + (S.shift ? (S.shift < 0 ? " · simpler" : " · deeper") : "");
      await sse("/api/explain", explainBody(), (ev, d) => {
        if (ev === "delta") { acc += d.text; if (!pending) { pending = true; requestAnimationFrame(() => paint(false)); } }
        else if (ev === "error") throw new Error(d.msg);
      }, S.ctrl.signal);
      paint(true); S.explain = acc;
    } catch (e) {
      if (e.name === "AbortError" || token !== S.token) return;
      el.classList.remove("caret"); el.innerHTML = `<div class="err">${esc(e.message)}</div>`;
    }
  }

  async function loadStudy(token) {
    $("#map").innerHTML = ""; $("#quiz").innerHTML = '<div class="sk"></div><div class="sk s"></div><div class="sk"></div>';
    $("#fc-front").textContent = "…"; $("#fc-back").textContent = ""; $("#q-dots").innerHTML = ""; $("#fc-pos").textContent = "";
    try {
      const r = await fetch("/api/study", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body()), signal: S.ctrl.signal });
      const d = await r.json(); if (!r.ok) throw new Error(d.error);
      if (token !== S.token) return;
      S.study = d;
      if (d.fact) { $("#fact").innerHTML = `<b>Did you know?</b><span>${esc(d.fact)}</span>`; $("#fact").hidden = false; }
      drawMap(d.map); initCards(d.terms); initQuiz(d.quiz);
    } catch (e) {
      if (e.name === "AbortError" || token !== S.token) return;
      $("#quiz").innerHTML = `<div class="err">${esc(e.message)}</div>`;
      $("#fc-front").textContent = "Study tools unavailable";
    }
  }

  /* ---------- concept map (tiny force layout) ---------- */
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  function drawMap(map, keep) {
    const svg = $("#map"); svg.innerHTML = "";
    if (!map || !map.nodes.length) { $("#map").style.display = "none"; return; }
    svg.style.display = "";
    const W = svg.clientWidth || 800, H = svg.clientHeight || 420;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const NS = "http://www.w3.org/2000/svg";
    const pal = [["--ps", "--p"], ["--ys", "--y"], ["--gs", "--g"], ["--cs", "--c"], ["--rs", "--r"]];
    const nodes = map.nodes.map((n, i) => {
      const a = (i / map.nodes.length) * Math.PI * 2;
      const prev = keep && drawMap.pos && drawMap.pos[n.id];
      return { ...n, x: prev ? prev.x : i === 0 ? W / 2 : W / 2 + Math.cos(a) * W * .3, y: prev ? prev.y : i === 0 ? H / 2 : H / 2 + Math.sin(a) * H * .32, vx: 0, vy: 0, root: i === 0, c: pal[i === 0 ? 0 : 1 + ((i - 1) % 4)] };
    });
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
    const edges = map.edges.filter((e) => byId[e.from] && byId[e.to]);
    const gE = document.createElementNS(NS, "g"), gL = document.createElementNS(NS, "g"), gN = document.createElementNS(NS, "g");
    svg.append(gE, gL, gN);
    edges.forEach((e) => {
      e.p = document.createElementNS(NS, "path"); e.p.setAttribute("class", "edge"); gE.appendChild(e.p);
      e.t = document.createElementNS(NS, "text"); e.t.setAttribute("class", "elabel"); e.t.textContent = e.label; gL.appendChild(e.t);
    });
    nodes.forEach((n) => {
      const g = document.createElementNS(NS, "g"); g.setAttribute("class", "node");
      const t = document.createElementNS(NS, "text"); t.textContent = n.label;
      if (n.root) t.style.fontSize = "15px";
      const r = document.createElementNS(NS, "rect");
      g.append(r, t); gN.appendChild(g);
      const w = Math.max(70, n.label.length * (n.root ? 8.6 : 7.4) + 28), h = n.root ? 46 : 36;
      Object.assign(n, { g, w, h });
      r.setAttribute("x", -w / 2); r.setAttribute("y", -h / 2); r.setAttribute("width", w); r.setAttribute("height", h); r.setAttribute("rx", h / 2);
      r.setAttribute("fill", n.root ? css("--p") : css(n.c[0])); r.setAttribute("stroke", css(n.c[1]));
      t.setAttribute("fill", n.root ? "#fff" : css("--ink"));
      // drag
      g.addEventListener("pointerdown", (ev) => {
        g.setPointerCapture(ev.pointerId); n.fixed = true; const pt = svg.createSVGPoint();
        const move = (e2) => { pt.x = e2.clientX; pt.y = e2.clientY; const p = pt.matrixTransform(svg.getScreenCTM().inverse()); n.x = p.x; n.y = p.y; kick(); };
        const up = () => { g.removeEventListener("pointermove", move); n.fixed = false; };
        g.addEventListener("pointermove", move); g.addEventListener("pointerup", up, { once: true });
      });
    });
    let alpha = keep ? .3 : 1, raf = 0;
    const step = () => {
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j]; let dx = b.x - a.x, dy = b.y - a.y; const d2 = Math.max(80, dx * dx + dy * dy), d = Math.sqrt(d2);
        const f = 9000 / d2 * alpha; dx /= d; dy /= d; a.vx -= dx * f; a.vy -= dy * f; b.vx += dx * f; b.vy += dy * f;
      }
      edges.forEach((e) => { const a = byId[e.from], b = byId[e.to]; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1; const f = (d - 150) * .02 * alpha; a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f; });
      nodes.forEach((n) => {
        if (n.root && !n.fixed) { n.vx += (W / 2 - n.x) * .02; n.vy += (H / 2 - n.y) * .02; }
        if (n.fixed) { n.vx = n.vy = 0; return; }
        n.vx *= .82; n.vy *= .82; n.x += n.vx; n.y += n.vy;
        n.x = Math.max(n.w / 2 + 6, Math.min(W - n.w / 2 - 6, n.x)); n.y = Math.max(n.h / 2 + 6, Math.min(H - n.h / 2 - 6, n.y));
      });
      alpha *= .985;
    };
    const paint = () => {
      edges.forEach((e) => { const a = byId[e.from], b = byId[e.to]; e.p.setAttribute("d", `M${a.x},${a.y} L${b.x},${b.y}`); e.t.setAttribute("x", (a.x + b.x) / 2); e.t.setAttribute("y", (a.y + b.y) / 2 - 4); });
      nodes.forEach((n) => n.g.setAttribute("transform", `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`));
      drawMap.pos = Object.fromEntries(nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    };
    const loop = () => { step(); paint(); if (alpha > .02) raf = requestAnimationFrame(loop); };
    const kick = () => { alpha = Math.max(alpha, .25); cancelAnimationFrame(raf); if (reduce) { paint(); return; } raf = requestAnimationFrame(loop); };
    if (reduce) { for (let i = 0; i < 300; i++) step(); paint(); } else loop();
    $("#map-list").innerHTML = edges.map((e) => `<li>${esc(byId[e.from].label)} → ${esc(e.label)} → ${esc(byId[e.to].label)}</li>`).join("");
  }
  let rT; addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => S.study && !$("#v-topic").hidden && drawMap(S.study.map), 250); });

  /* ---------- flashcards ---------- */
  function initCards(terms) {
    S.terms = terms || []; S.order = S.terms.map((_, i) => i); S.fc = 0; showCard();
  }
  function showCard() {
    const f = $("#flash"); f.classList.remove("flipped");
    if (!S.terms.length) { $("#fc-front").textContent = "No terms"; return; }
    const t = S.terms[S.order[S.fc]];
    setTimeout(() => { $("#fc-front").textContent = t.term; $("#fc-back").textContent = t.meaning; }, f.classList.contains("flipped") ? 300 : 0);
    $("#fc-pos").textContent = `${S.fc + 1} / ${S.terms.length}`;
  }
  $("#flash").addEventListener("click", () => $("#flash").classList.toggle("flipped"));
  $("#fc-next").addEventListener("click", () => { if (!S.terms?.length) return; S.fc = (S.fc + 1) % S.terms.length; showCard(); });
  $("#fc-prev").addEventListener("click", () => { if (!S.terms?.length) return; S.fc = (S.fc - 1 + S.terms.length) % S.terms.length; showCard(); });
  $("#fc-shuffle").addEventListener("click", () => { S.order.sort(() => Math.random() - .5); S.fc = 0; showCard(); toast("Shuffled"); });

  /* ---------- quiz ---------- */
  function initQuiz(quiz) { S.quiz = quiz || []; S.qi = 0; S.score = 0; S.answers = []; renderQ(); }
  function dots() { $("#q-dots").innerHTML = S.quiz.map((_, i) => `<i class="${S.answers[i] === true ? "ok" : S.answers[i] === false ? "no" : i === S.qi ? "on" : ""}"></i>`).join(""); }
  function renderQ() {
    dots();
    const box = $("#quiz");
    if (!S.quiz.length) { box.innerHTML = '<p class="muted">No quiz for this topic.</p>'; return; }
    if (S.qi >= S.quiz.length) {
      const pct = S.score / S.quiz.length;
      box.innerHTML = `<div class="score"><b>${S.score}/${S.quiz.length}</b><p>${pct === 1 ? "Perfect score! 🎉" : pct >= .6 ? "Nice work. Review the ones you missed." : "Good start. Flip through the flashcards and try again."}</p><button class="btn" type="button" id="q-again">Try again</button></div>`;
      $("#q-again").addEventListener("click", () => initQuiz(S.quiz));
      if (pct >= .8) confetti();
      return;
    }
    const q = S.quiz[S.qi];
    box.innerHTML = `<p class="qq">${esc(q.q)}</p><div class="opts">${q.options.map((o, i) => `<button type="button" data-i="${i}"><i>${"ABCD"[i]}</i>${esc(o)}</button>`).join("")}</div>`;
    $$(".opts button", box).forEach((b) => b.addEventListener("click", () => {
      const pickI = +b.dataset.i, ok = pickI === q.answer;
      S.answers[S.qi] = ok; if (ok) S.score++;
      $$(".opts button", box).forEach((x) => { x.disabled = true; if (+x.dataset.i === q.answer) x.classList.add("right"); });
      if (!ok) b.classList.add("wrong");
      box.insertAdjacentHTML("beforeend", `<p class="why">${ok ? "✅ Correct. " : "Not quite. "}${esc(q.why)}</p><button class="btn q-next" type="button">${S.qi === S.quiz.length - 1 ? "See score" : "Next →"}</button>`);
      $(".q-next", box).addEventListener("click", () => { S.qi++; renderQ(); });
      dots();
    }));
  }

  function confetti() {
    if (reduce) return;
    const c = $("#confetti"), x = c.getContext("2d"); c.width = innerWidth; c.height = innerHeight;
    const cols = [css("--p"), css("--y"), css("--g"), css("--c"), css("--r")];
    const ps = Array.from({ length: 140 }, () => ({ x: innerWidth / 2, y: innerHeight * .35, vx: (Math.random() - .5) * 14, vy: Math.random() * -12 - 4, r: Math.random() * 6 + 3, c: cols[Math.floor(Math.random() * cols.length)], a: Math.random() * 6 }));
    let t = 0;
    const tick = () => {
      x.clearRect(0, 0, c.width, c.height);
      ps.forEach((p) => { p.vy += .35; p.x += p.vx; p.y += p.vy; p.a += .1; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore(); });
      if (++t < 140) requestAnimationFrame(tick); else x.clearRect(0, 0, c.width, c.height);
    };
    tick();
  }

  /* ---------- share + print ---------- */
  $("#share").addEventListener("click", async () => {
    try { if (navigator.share) await navigator.share({ title: `${S.topic} · Lumen`, url: location.href }); else { await navigator.clipboard.writeText(location.href); toast("Link copied"); } } catch (e) {}
  });
  $("#print").addEventListener("click", () => {
    const it = (S.images[S.src] || [])[S.sel], st = S.study || { terms: [], quiz: [] };
    const div = document.createElement("div"); div.innerHTML = md(S.explain || "");
    $("#print-area").innerHTML = `<h1>${esc(S.topic)}</h1><p>${esc(S.grade)}${S.subject ? " · " + esc(S.subject) : ""} · Name: ____________________ Date: __________</p>
      ${it ? `<img src="${esc(it.full)}" alt=""><p style="font-size:8pt">Source: ${esc(it.site || "")} ${esc(it.page || "")}</p>` : ""}
      <h2>Key terms</h2><table>${st.terms.map((t) => `<tr><td style="width:30%"><b>${esc(t.term)}</b></td><td>${esc(t.meaning)}</td></tr>`).join("")}</table>
      <h2>Explanation</h2>${div.innerHTML}
      <h2 class="pb">Quiz</h2>${st.quiz.map((q, i) => `<p><b>${i + 1}. ${esc(q.q)}</b><br>${q.options.map((o, j) => `(${"ABCD"[j]}) ${esc(o)}`).join("&nbsp;&nbsp; ")}</p>`).join("")}
      <h2>In your own words</h2><div class="line"></div><div class="line"></div><div class="line"></div>
      <h2 class="pb">Answer key</h2><ol>${st.quiz.map((q) => `<li>${"ABCD"[q.answer]}: ${esc(q.why)}</li>`).join("")}</ol>`;
    setTimeout(() => print(), 120);
  });
})();
