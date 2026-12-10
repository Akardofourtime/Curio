import { SEED } from "./cards.js";
import { TOPICS, GROUPS, hueOf, colours } from "./topics.js";

/* ---------- small helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };
const idOf = (c) => "c" + hash(String(c.title).toLowerCase());
const words = (t) => String(t).split(/\s+/).filter(Boolean);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function toast(msg, ms = 3500) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), ms); }
const ICON = {
  play: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`,
  save: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h12v18l-6-4-6 4z"/></svg>`,
  text: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h10"/></svg>`,
  deep: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/></svg>`,
};

/* ---------- state ---------- */
const S = Object.assign({ anthropic: "", pexels: "", model: "claude-opus-5-5", voice: "", rate: 1, auto: true }, LS.get("curio.settings", {}));
const saveS = () => LS.set("curio.settings", S);
let custom = LS.get("curio.custom", []);           // [{key, n}]
let enabled = LS.get("curio.topics", null) ?? [...Object.keys(TOPICS), "wild"];
let pool = LS.get("curio.gen", []);                 // generated cards
let seen = LS.get("curio.seen", []);
let saved = LS.get("curio.saved", []);
const byId = new Map();
let queue = [], shown = new Set(), busy = false, genError = "";

function topicInfo(k) {
  if (TOPICS[k]) return TOPICS[k];
  if (k === "wild") return { n: "Surprise", ...colours(48) };
  const c = custom.find((x) => x.key === k);
  const n = c ? c.n : k;
  return { n, ...colours(hueOf(n)) };
}
const allTopicKeys = () => [...Object.keys(TOPICS), ...custom.map((c) => c.key), "wild"];

/* ---------- cards: lines to narrate + a visual for each line ---------- */
function sentences(t) {
  const raw = String(t).split(/(?<=[.!?]["”]?)\s+(?=[A-Z"“0-9])/), out = [];
  for (let x of raw) { x = x.trim(); if (!x) continue; if (out.length && (out.at(-1).length < 50 || x.length < 28)) out[out.length - 1] += " " + x; else out.push(x); }
  return out;
}
function prep(c) {
  if (c.lines) return c;
  if (c.beats) { // written by Claude: each beat carries its own visual
    c.lines = c.beats.map((b) => ({ say: b.say, v: { kind: b.kind, query: b.query } }));
    if (c.take) c.lines.push({ say: "Why it matters: " + c.take, v: c.take_visual || { kind: "video", query: c.title }, take: true });
    c.body = c.body || c.beats.slice(1).map((b) => b.say).join(" ");
  } else { // starter cards: Wikipedia images for the story, b-roll for the takeaway
    c.lines = [{ say: c.hook || c.title, v: { kind: "wiki", query: c.wiki } }, ...sentences(c.body).map((s) => ({ say: s, v: { kind: "wiki", query: c.wiki } }))];
    if (c.take) c.lines.push({ say: "Why it matters: " + c.take, v: { kind: "video", query: c.mood || c.title }, take: true });
  }
  return c;
}
SEED.forEach((c) => { c.id = idOf(c); c.seed = true; });

/* ---------- real media: Wikipedia, Wikimedia Commons, NASA, Pexels ---------- */
const WP = "https://en.wikipedia.org", CM = "https://commons.wikimedia.org";
const lists = new Map();
async function getJSON(url, opt) { const r = await fetch(url, opt); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }
const fileName = (u) => { try { const p = new URL(u, location.href).pathname; const t = p.split("/thumb/")[1]; return decodeURIComponent(t ? t.split("/")[2] : p.split("/").pop()).replace(/^\d+px-/, ""); } catch { return u; } };
const stripTags = (h) => String(h || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const okImg = (name) => /\.(jpe?g|png|webp|tiff?)$/i.test(name) && !/(logo|icon|flag_of|coat_of_arms|symbol|map_of|locator|signature|commons-logo|wiki)/i.test(name);

function mediaList(kind, q) {
  const key = kind + "|" + q;
  if (!lists.has(key)) lists.set(key, fetchList(kind, q).catch(() => []));
  return lists.get(key);
}
async function fetchList(kind, q) {
  if (!q) return [];
  if (kind === "wiki") {
    const t = encodeURIComponent(q.replace(/ /g, "_"));
    const [lead, ml] = await Promise.allSettled([
      getJSON(`${WP}/w/api.php?action=query&format=json&origin=*&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=1280&titles=${encodeURIComponent(q)}`),
      getJSON(`${WP}/api/rest_v1/page/media-list/${t}?redirect=true`),
    ]);
    const out = [], have = new Set(), link = `${WP}/wiki/${t}`;
    const add = (m) => { const f = fileName(m.src); if (have.has(f) || !okImg(f)) return; have.add(f); out.push(m); };
    if (lead.status === "fulfilled") for (const p of Object.values(lead.value?.query?.pages || {})) if (p.thumbnail?.source) add({ type: "img", src: p.thumbnail.source, credit: "Wikipedia: " + (p.title || q), link });
    if (ml.status === "fulfilled") for (const it of ml.value?.items || []) {
      if (it.type !== "image" || !it.srcset?.length) continue;
      const best = it.srcset.at(-1).src;
      add({ type: "img", src: best.startsWith("//") ? "https:" + best : best, credit: "Wikimedia Commons" + (it.caption?.text ? ": " + it.caption.text.slice(0, 90) : ""), link: `${CM}/wiki/${encodeURIComponent(it.title)}` });
    }
    return out;
  }
  if (kind === "commons") {
    const d = await getJSON(`${CM}/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=10&gsrsearch=${encodeURIComponent(q + " filetype:bitmap")}&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=1280`);
    return Object.values(d?.query?.pages || {}).sort((a, b) => a.index - b.index)
      .filter((p) => p.imageinfo?.[0]?.thumburl && /jpeg|png|webp/.test(p.imageinfo[0].mime) && okImg(p.title))
      .map((p) => { const i = p.imageinfo[0], m = i.extmetadata || {}; return { type: "img", src: i.thumburl, credit: [stripTags(m.Artist?.value).slice(0, 60), m.LicenseShortName?.value, "Wikimedia Commons"].filter(Boolean).join(" · "), link: i.descriptionurl }; });
  }
  if (kind === "nasa") {
    const d = await getJSON(`https://images-api.nasa.gov/search?media_type=image&q=${encodeURIComponent(q)}`);
    return (d?.collection?.items || []).slice(0, 10).filter((it) => it.links?.[0]?.href).map((it) => ({ type: "img", src: it.links[0].href.replace("~thumb.", "~medium."), alt: it.links[0].href, credit: "NASA: " + stripTags(it.data?.[0]?.title).slice(0, 80), link: `https://images.nasa.gov/details/${encodeURIComponent(it.data?.[0]?.nasa_id || "")}` }));
  }
  if (kind === "video") {
    if (!S.pexels) return [];
    const d = await getJSON(`https://api.pexels.com/videos/search?per_page=8&orientation=portrait&size=medium&query=${encodeURIComponent(q)}`, { headers: { Authorization: S.pexels } });
    return (d?.videos || []).map((v) => {
      const f = (v.video_files || []).filter((x) => x.file_type === "video/mp4" && x.width && x.width <= 1080).sort((a, b) => b.width - a.width)[0];
      return f && { type: "video", src: f.link, poster: v.image, credit: `Video: ${v.user?.name || "Pexels"} / Pexels`, link: v.url };
    }).filter(Boolean);
  }
  return [];
}
// The visual for line i: the n-th result for that search, so lines sharing a search get different pictures.
async function mediaFor(card, i, noVideo) {
  const L = card.lines[i], v0 = L.v || {}, v = noVideo && v0.kind === "video" ? { kind: "commons", query: v0.query } : v0;
  let n = 0; for (let k = 0; k < i; k++) { const w = card.lines[k].v || {}; if (w.kind === v0.kind && w.query === v0.query) n++; }
  const tries = [[v.kind, v.query, n]];
  if (v.kind === "wiki") tries.push(["commons", v.query, n]);
  if (v.kind === "video") tries.push(["commons", v.query, n]);
  if (v.kind === "nasa" || v.kind === "commons") tries.push(["wiki", card.wiki || card.title, n]);
  tries.push(["wiki", card.wiki || card.title, i], ["commons", card.title, i]);
  for (const [k, q, idx] of tries) {
    const l = await mediaList(k, q);
    if (l.length && (idx < l.length || l.length >= 3 || k !== v.kind)) return l[idx % l.length];
  }
  return null;
}
function warm(card, upto = 99) { prep(card); card.lines.slice(0, upto).forEach((_, i) => mediaFor(card, i).then((m) => { if (m?.type === "img") { const im = new Image(); im.src = m.src; } })); }

/* ---------- feed ---------- */
const feed = $("#feed");
function cardEl(c) {
  const T = topicInfo(c.cat), on = saved.some((s) => s.id === c.id);
  const el = document.createElement("article");
  el.className = "card"; el.dataset.id = c.id;
  el.style.cssText = `--c:${T.c};--c2:${T.h.replace("82%", "30%")};--a:${T.a}`;
  el.innerHTML = `<div class="stage"></div><div class="shade"></div><div class="bars"></div><div class="pz">${ICON.play}</div>
  <p class="sub" aria-live="polite"></p>
  <div class="meta"><div class="cat"><i></i>${esc(T.n)}</div><h2 class="tt">${esc(c.title)}</h2><a class="credit" target="_blank" rel="noopener"></a></div>
  <div class="ctl"><button class="ib" data-act="toggle" aria-label="Play or pause">${ICON.play}</button><button class="ib${on ? " on" : ""}" data-act="save" aria-label="Save" aria-pressed="${on}">${ICON.save}</button><button class="ib" data-act="text" aria-label="Read the text">${ICON.text}</button>${S.anthropic ? `<button class="ib" data-act="deep">${ICON.deep}Go deeper</button>` : ""}</div>
  <button class="start" data-act="start"><i>${ICON.play}</i>Tap to start<small>Turn your sound on. Clips play one after another; swipe up to skip.</small></button>`;
  return el;
}
function buildQueue() {
  const all = [...SEED, ...pool].filter((c) => enabled.includes(c.cat) && !shown.has(c.id));
  all.forEach((c) => byId.set(c.id, c));
  const s = new Set(seen), fresh = shuffle(all.filter((c) => !s.has(c.id))), old = shuffle(all.filter((c) => s.has(c.id)));
  const out = [], src = [...fresh, ...old];
  while (src.length) { const last = out.at(-1)?.cat; let i = src.findIndex((c) => c.cat !== last); if (i < 0) i = 0; out.push(src.splice(i, 1)[0]); }
  queue = out;
}
function endEl() { let e = $(".end", feed); if (!e) { e = document.createElement("section"); e.className = "end"; feed.appendChild(e); endIO.observe(e); } return e; }
function append(n) {
  const end = endEl();
  for (let i = 0; i < n && queue.length; i++) { const c = queue.shift(); shown.add(c.id); const el = cardEl(c); feed.insertBefore(el, end); io.observe(el); }
  renderEnd();
}
function renderEnd() {
  const e = endEl();
  if (queue.length) { e.innerHTML = `<div class="spin"></div>`; return; }
  if (busy) e.innerHTML = `<div class="spin"></div><h2>Writing new clips</h2><p>Claude is writing fresh stories on your topics and finding real pictures for them.</p>`;
  else if (!S.anthropic) e.innerHTML = `<h2>That's all the starter clips</h2><p>Add your Anthropic API key in Settings and Curio will keep writing new clips on every topic, forever.</p><button class="btn pri" data-act="settings">Open settings</button>`;
  else e.innerHTML = `<h2>${genError ? "Couldn't write more yet" : "Keep going"}</h2><p>${esc(genError || "Get a fresh batch of clips on your topics.")}</p><button class="btn pri" data-act="more">${genError ? "Try again" : "Load more"}</button>`;
}
function reset() { stop(); feed.innerHTML = ""; shown = new Set(); buildQueue(); append(6); feed.scrollTop = 0; }

let current = null;
const io = new IntersectionObserver((es) => {
  for (const e of es) {
    if (!(e.isIntersecting && e.intersectionRatio > 0.6)) continue;
    const el = e.target, c = byId.get(el.dataset.id); if (!c) continue;
    if (current !== el) { current?.classList.remove("cur"); current = el; el.classList.add("cur"); }
    if (!seen.includes(c.id)) { seen.push(c.id); seen = seen.slice(-800); LS.set("curio.seen", seen); }
    prep(c); warm(c);
    const nx = el.nextElementSibling; if (nx?.dataset.id) warm(byId.get(nx.dataset.id), 2);
    [...feed.querySelectorAll(".card")].forEach((x) => { if (Math.abs(idx(x) - idx(el)) > 2) clearStage(x); });
    if (!$(".stage .m", el)) showBeatMedia(el, c, 0, 10);
    if (started) play(el); else drawBars(el, c, -1);
    const cards = feed.querySelectorAll(".card"); if (cards.length - idx(el) < 4) { if (queue.length) append(5); else generate(); }
  }
}, { threshold: [0.6] });
const endIO = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { if (queue.length) append(5); else generate(); } }, { threshold: 0.3 });
const idx = (el) => [...feed.querySelectorAll(".card")].indexOf(el);

/* ---------- stage: crossfading photos with a slow camera move, or video ---------- */
function clearStage(el) { const st = $(".stage", el); st.querySelectorAll("video").forEach((v) => v.pause()); st.innerHTML = ""; }
async function showBeatMedia(el, c, i, dur, tok, noVideo) {
  const m = await Promise.race([mediaFor(c, i, noVideo), sleep(4000).then(() => undefined)]);
  if (tok !== undefined && tok !== P.tok) return;
  if (!m) return;
  const st = $(".stage", el), cr = $(".credit", el);
  const prev = [...st.children];
  const fade = () => { setTimeout(() => prev.forEach((p) => { if (p.tagName === "VIDEO") p.pause(); p.remove(); }), 1000); cr.textContent = m.credit || ""; cr.href = m.link || "#"; };
  if (m.type === "video") {
    const v = document.createElement("video");
    Object.assign(v, { muted: true, loop: true, playsInline: true, autoplay: true, preload: "auto", poster: m.poster || "" });
    v.setAttribute("playsinline", ""); v.className = "m"; v.src = m.src;
    v.addEventListener("loadeddata", () => { v.classList.add("in"); fade(); }, { once: true });
    v.addEventListener("error", () => { v.remove(); showBeatMedia(el, c, i, dur, tok, true); }, { once: true });
    st.appendChild(v); v.play().catch(() => {});
    if (P.paused && P.el === el) v.pause();
    return;
  }
  const img = new Image(); img.decoding = "async"; img.alt = "";
  img.onerror = () => { if (m.alt && img.src !== m.alt) img.src = m.alt; };
  img.onload = () => {
    const wide = img.naturalWidth / img.naturalHeight > (st.clientWidth / st.clientHeight) * 1.6;
    const k = "kb" + Math.floor(Math.random() * 4);
    if (wide) { const b = img.cloneNode(); b.className = "m bgb in"; b.onload = null; st.appendChild(b); }
    img.className = `m ${wide ? "fit " : ""}${k}`; img.style.setProperty("--d", (dur + 3).toFixed(1) + "s");
    st.appendChild(img); requestAnimationFrame(() => img.classList.add("in")); fade();
  };
  img.src = m.src;
}

/* ---------- narration (device voice) + subtitles ---------- */
const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
let started = false;
const P = { el: null, c: null, i: 0, tok: 0, on: false, paused: false, t0: 0, acc: 0, dur: 1, ch: [], ci: -1, bChar: -1, raf: 0, utt: null };
const WPS = 2.6;
// Rank the device's voices so the most human-sounding one is picked first; novelty voices are dropped.
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Ralph|Kathy|Grandma|Grandpa|Rocko|Sandy|Shelley|Flo|Eddy|Reed)\b/i;
function voiceScore(v) {
  const n = v.name; let s = 0;
  if (/natural|neural/i.test(n)) s += 7; if (/premium/i.test(n)) s += 6; if (/enhanced/i.test(n)) s += 5; if (/siri/i.test(n)) s += 4;
  if (/online/i.test(n)) s += 2; if (/Google (UK|US) English/i.test(n)) s += 2;
  if (/Samantha|Daniel|Karen|Moira|Serena|Ava|Zoe|Evan|Nathan|Allison|Susan|Jenny|Aria|Guy|Sonia|Ryan|Libby/i.test(n)) s += 1;
  if (/compact/i.test(n)) s -= 4; if (/en[-_](GB|US)/i.test(v.lang)) s += 1;
  return s;
}
function voices() { return synth ? synth.getVoices().filter((v) => /^en([-_]|$)/i.test(v.lang) && !NOVELTY.test(v.name)).sort((a, b) => voiceScore(b) - voiceScore(a)) : []; }
function pickVoice() { const all = synth ? synth.getVoices() : []; return all.find((v) => v.name === S.voice) || voices()[0] || null; }
// Turn symbols into words so the voice reads them naturally.
function speakable(t) {
  return String(t).replace(/(\d)\s?%/g, "$1 percent").replace(/\s&\s/g, " and ").replace(/(\d)\s?km\b/g, "$1 kilometres").replace(/(\d)\s?m\b/g, "$1 metres")
    .replace(/(\d)\s?cm\b/g, "$1 centimetres").replace(/(\d)\s?mm\b/g, "$1 millimetres").replace(/(\d)\s?kg\b/g, "$1 kilograms").replace(/×/g, " times ")
    .replace(/\be\.g\./gi, "for example").replace(/\bi\.e\./gi, "that is").replace(/\bvs\.?(?=\s)/gi, "versus").replace(/\s[–—]\s/g, ", ");
}
// Split a line into breath groups, each with the pause that should follow it.
function phrases(t) {
  const w = words(t), out = []; let cur = [], ch = 0, start = 0;
  w.forEach((x, i) => {
    cur.push(x);
    const last = i === w.length - 1, m = x.match(/([,;:.!?—–])["”')]*$/);
    let gap = 0;
    if (m) gap = /[.!?]/.test(m[1]) ? 0.45 : /[;:—–]/.test(m[1]) ? 0.3 : 0.2;
    if ((gap && (cur.length >= 3 || gap >= 0.3)) || last) { const text = cur.join(" "); out.push({ text, c: start, gap: last ? 0 : gap }); start += text.length + 1; cur = []; }
  });
  return out;
}
function chunks(t) {
  const w = words(t), out = []; let cur = [];
  w.forEach((x, i) => { cur.push(x); const end = /[,;:.!?]["”')]*$/.test(x); if (cur.length >= 7 || (end && cur.length >= 3) || (cur.length >= 5 && /^(and|but|which|because|so|while|when|that|who)$/i.test(w[i + 1] || ""))) { out.push(cur); cur = []; } });
  if (cur.length) { if (cur.length < 3 && out.length && out.at(-1).length < 8) out[out.length - 1].push(...cur); else out.push(cur); }
  let k = 0, ch = 0; return out.map((c) => { const t = c.join(" "), o = { s: k, c: ch, t }; k += c.length; ch += t.length + 1; return o; });
}
function drawBars(el, c, i) { const b = $(".bars", el); if (b.children.length !== c.lines.length) b.innerHTML = c.lines.map(() => "<span><b></b></span>").join(""); [...b.querySelectorAll("b")].forEach((x, k) => (x.style.width = k < i ? "100%" : "0")); }
const elapsed = () => (P.acc + (P.paused ? 0 : performance.now() - P.t0)) / 1000;
function setToggle(el, playing) { const t = $('[data-act="toggle"]', el); if (t) t.innerHTML = playing ? ICON.pause : ICON.play; }

function play(el) {
  const c = byId.get(el.dataset.id); if (!c) return;
  if (P.el === el && P.on) return;
  stop(); prep(c);
  Object.assign(P, { el, c, on: true, paused: false });
  setToggle(el, true); beat(0);
}
function beat(i) {
  const tok = ++P.tok, L = P.c.lines[i];
  Object.assign(P, { i, acc: 0, t0: performance.now(), ch: chunks(L.say), ci: -1, bChar: -1 });
  P.dur = (words(L.say).length / WPS + phrases(L.say).reduce((a, p) => a + p.gap, 0)) / S.rate + 0.4;
  drawBars(P.el, P.c, i);
  const sb = $(".sub", P.el); sb.className = "sub" + (L.take ? " take" : ""); sb.textContent = "";
  if (i > 0 || !$(".stage .m", P.el)) showBeatMedia(P.el, P.c, i, P.dur, tok);
  [i + 1, i + 2].forEach((k) => k < P.c.lines.length && mediaFor(P.c, k));
  tick();
  if (!synth) return;
  synth.cancel();
  P.ph = phrases(L.say);
  const v = pickVoice();
  const say = (k) => {
    if (tok !== P.tok || P.paused) return;
    if (k >= P.ph.length) { next(); return; }
    const ph = P.ph[k], spoken = speakable(ph.text), u = new SpeechSynthesisUtterance(spoken);
    if (v) { u.voice = v; u.lang = v.lang; } u.rate = S.rate;
    // a question lifts slightly; everything else stays at the voice's natural pitch
    u.pitch = /\?["”')]*$/.test(ph.text) ? 1.08 : 1;
    u.onstart = () => { if (tok === P.tok) { P.bChar = ph.c; if (k === 0) { P.t0 = performance.now(); P.acc = 0; } } };
    u.onboundary = (e) => { if (tok === P.tok && (e.name === "word" || !e.name)) P.bChar = ph.c + Math.round((e.charIndex / Math.max(1, spoken.length)) * ph.text.length); };
    u.onend = () => { if (tok === P.tok && !P.paused) setTimeout(() => say(k + 1), ph.gap * 1000 / S.rate); };
    u.onerror = (e) => { if (tok === P.tok && !P.paused && !/interrupted|canceled/.test(e.error)) { P.silent = true; } };
    P.utt = u; synth.speak(u);
  };
  setTimeout(() => say(0), 60);
}
function next() {
  if (P.i + 1 >= P.c.lines.length) return finished();
  const tok = P.tok, gap = P.i === 0 ? 0.8 : 0.45;
  P.tok++; const t2 = P.tok; // hold: ignore stale callbacks during the pause
  setTimeout(() => { if (t2 === P.tok && !P.paused && P.on) beat(P.i + 1); }, gap * 1000 / S.rate);
}
function tick() {
  cancelAnimationFrame(P.raf); if (!P.on || !P.el) return;
  const e = elapsed();
  let ci = 0;
  if (P.bChar >= 0) P.ch.forEach((c, k) => { if (c.c <= P.bChar) ci = k; });
  else { const n = Math.floor(e * WPS * S.rate); P.ch.forEach((c, k) => { if (c.s <= n) ci = k; }); }
  if (ci !== P.ci && P.ch[ci]) { P.ci = ci; const sp = document.createElement("span"); sp.textContent = P.ch[ci].t; $(".sub", P.el).replaceChildren(sp); }
  const b = P.el.querySelectorAll(".bars b")[P.i]; if (b) b.style.width = Math.min(100, (e / P.dur) * 100) + "%";
  // no voice, or a voice that never reports its end: move on by time
  if (!P.paused && ((!synth || P.silent) ? e >= P.dur + 0.4 : e > P.dur * 2.2 + 4)) { next(); return; }
  P.raf = requestAnimationFrame(tick);
}
function finished() {
  const el = P.el, tok = P.tok; cancelAnimationFrame(P.raf);
  el.querySelectorAll(".bars b").forEach((b) => (b.style.width = "100%"));
  P.on = false; setToggle(el, false);
  if (S.auto && !document.querySelector(".sheet.open")) setTimeout(() => { if (tok === P.tok) el.nextElementSibling?.scrollIntoView({ behavior: "smooth" }); }, 900);
}
function stop() {
  P.tok++; cancelAnimationFrame(P.raf); synth?.cancel();
  if (P.el) { P.el.classList.remove("paused"); setToggle(P.el, false); }
  P.on = false; P.paused = false; P.silent = false;
}
function pause() {
  if (!P.on || P.paused) return;
  P.acc += performance.now() - P.t0; P.paused = true; P.tok++; synth?.cancel(); cancelAnimationFrame(P.raf);
  P.el.classList.add("paused"); P.el.querySelectorAll("video").forEach((v) => v.pause()); setToggle(P.el, false);
}
function resume() {
  if (!P.on || !P.paused) return;
  P.paused = false; P.el.classList.remove("paused"); P.el.querySelectorAll("video").forEach((v) => v.play().catch(() => {})); setToggle(P.el, true);
  beat(P.i); // replay the current sentence from its start
}

/* ---------- Claude writes new clips ---------- */
let Anthropic = null;
async function client() {
  if (!S.anthropic) return null;
  if (!Anthropic) Anthropic = (await import("./vendor/anthropic.mjs")).default;
  return new Anthropic({ apiKey: S.anthropic, dangerouslyAllowBrowser: true });
}
const VIS_KINDS = ["wiki", "commons", "nasa", "video"];
function schema(keys) {
  const vis = { kind: { type: "string", enum: VIS_KINDS }, query: { type: "string" } };
  return {
    type: "object", additionalProperties: false, required: ["cards"],
    properties: { cards: { type: "array", items: {
      type: "object", additionalProperties: false, required: ["topic", "title", "wiki", "beats", "take", "take_visual"],
      properties: {
        topic: { type: "string", enum: keys }, title: { type: "string" }, wiki: { type: "string" },
        beats: { type: "array", items: { type: "object", additionalProperties: false, required: ["say", "kind", "query"], properties: { say: { type: "string" }, ...vis } } },
        take: { type: "string" },
        take_visual: { type: "object", additionalProperties: false, required: ["kind", "query"], properties: vis },
      } } } },
  };
}
function apiMessage(err) {
  const A = Anthropic;
  if (A && err instanceof A.AuthenticationError) return "Your Anthropic API key was rejected. Check it in Settings.";
  if (A && err instanceof A.PermissionDeniedError) return "This API key isn't allowed to use that model. Try another model in Settings.";
  if (A && err instanceof A.RateLimitError) return "Too many requests right now. Try again in a minute.";
  if (A && err instanceof A.APIConnectionError) return "Couldn't reach Anthropic. Check your connection.";
  if (A && err instanceof A.APIError) return "Anthropic error: " + (err.message || err.status);
  return err?.message || "Something went wrong.";
}
async function generate(force) {
  if (busy || !S.anthropic || (genError && !force)) { renderEnd(); return; }
  busy = true; genError = ""; renderEnd();
  try {
    const c = await client();
    const keys = enabled.filter((k) => k !== "wild");
    const wild = enabled.includes("wild");
    const list = keys.map((k) => `${k}: ${topicInfo(k).n}`).join("\n");
    const avoid = [...SEED, ...pool].map((x) => x.title).slice(-200).join(" | ");
    const prompt = `You write scripts for a personal feed of short narrated documentary clips. It replaces mindless social media for one curious adult who wants to learn about everything. Each clip is narrated aloud over real photos and footage, one picture per spoken line.

Write 5 clips, each on a different topic, chosen from this list (key: name):
${list || "(no topics selected)"}
${wild ? 'You may also use the key "wild" for anything fascinating outside the list.' : ""}

Each clip covers ONE specific, surprising, accurate thing: a named artwork, object, person, invention, event, place, technique, rule, case, book or practical skill. Prefer concrete names, dates, numbers and mechanisms. Practical subjects (law, money, language, health, AI, security and so on) should teach something usable, stated generally, not as personal advice. Never invent facts; if unsure of a detail, leave it out. Do not repeat these existing subjects: ${avoid}

For each clip:
- title: at most 60 characters, a hook stated as a fact.
- wiki: the exact English Wikipedia article title for the subject.
- beats: 4 to 6 spoken lines. The first is the hook (under 20 words: a surprising claim or a question). The rest tell it as a mini story (setup, the surprising turn, how it works), each under 30 words, conversational and vivid.
- For every beat pick the picture that shows exactly what that line says:
  kind "wiki" with query = an English Wikipedia article title whose photos show it (best for named artworks, people, buildings, objects, places, events);
  kind "commons" with query = a short Wikimedia Commons search phrase for a specific real thing (an object, diagram, historical photo or painting);
  kind "nasa" with query = a NASA image library search phrase (spacecraft, planets, astronauts, telescopes);
  kind "video" with query = a 2 to 4 word stock-footage search phrase, only for general actions or moods with no specific subject (for example "farmer planting seeds", "typing on laptop").
- take: one sentence on why it matters or how to use it.
- take_visual: the picture for the takeaway, same rules.`;
    const res = await c.beta.messages.create({
      model: S.model, max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: schema([...keys, ...(wild || !keys.length ? ["wild"] : [])]) } },
      messages: [{ role: "user", content: prompt }],
    });
    if (res.stop_reason === "refusal") throw new Error("Claude declined that batch. Try again.");
    if (res.stop_reason === "max_tokens") throw new Error("The batch came back incomplete. Try again.");
    const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    const data = JSON.parse(text);
    const fresh = (data.cards || []).filter((x) => x.title && x.beats?.length)
      .map((x) => ({ cat: x.topic, title: x.title.slice(0, 90), wiki: x.wiki, beats: x.beats.slice(0, 7).map((b) => ({ say: String(b.say).slice(0, 300), kind: VIS_KINDS.includes(b.kind) ? b.kind : "commons", query: String(b.query).slice(0, 120) })), take: String(x.take || "").slice(0, 300), take_visual: x.take_visual }))
      .map((x) => ((x.id = idOf(x)), x)).filter((x) => !byId.has(x.id));
    if (!fresh.length) throw new Error("No new clips came back. Try again.");
    pool = [...pool, ...fresh].slice(-400); LS.set("curio.gen", pool);
    fresh.forEach((x) => { byId.set(x.id, x); warm(x, 2); });
    queue.push(...fresh);
  } catch (err) { genError = apiMessage(err); }
  busy = false;
  if (queue.length) append(5); else renderEnd();
}
async function deeper(c) {
  openSheet("shText"); const B = $("#txtB"), LB = $("#txtListen"); LB.hidden = true;
  $("#txtH").textContent = "Go deeper"; B.innerHTML = `<h4>${esc(c.title)}</h4><p class="muted">Claude is writing…</p>`;
  try {
    const cl = await client();
    const res = await cl.beta.messages.create({
      model: S.model, max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", output_config: { effort: "low" },
      messages: [{ role: "user", content: `Explain this in more depth for a curious, intelligent adult who wants to genuinely learn.\nTopic: ${c.title}\n${c.body || c.lines.map((l) => l.say).join(" ")}\n\nWrite about 300 words in 4 or 5 short paragraphs of plain text (no markdown, headings or bullets). Cover how or why it works, the surrounding context or history, one common misconception, and finish with a paragraph starting "To go further:" naming one or two specific books, works or places. Be accurate; omit anything you are unsure of.` }],
    });
    const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    B.innerHTML = `<h4>${esc(c.title)}</h4>` + text.split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p.trim())}</p>`).join("");
    if (synth && text) { LB.hidden = false; LB.onclick = () => speakText(text, LB); }
  } catch (err) { B.innerHTML = `<h4>${esc(c.title)}</h4><p class="muted">${esc(apiMessage(err))}</p>`; }
}
function speakText(text, btn) {
  if (btn.textContent === "Stop") { synth.cancel(); btn.textContent = "Listen"; return; }
  pause(); synth.cancel(); btn.textContent = "Stop";
  const parts = text.split(/\n\s*\n/).filter((p) => p.trim()); let i = 0;
  const go = () => { if (i >= parts.length || btn.textContent !== "Stop") { btn.textContent = "Listen"; return; } const u = new SpeechSynthesisUtterance(parts[i++]); const v = pickVoice(); if (v) u.voice = v; u.rate = S.rate; u.onend = go; synth.speak(u); };
  go();
}

/* ---------- sheets ---------- */
let wasPlaying = false;
function openSheet(id) { if (!document.querySelector(".sheet.open")) { wasPlaying = P.on && !P.paused; if (wasPlaying) pause(); } $("#" + id).classList.add("open"); }
function closeSheets() {
  const was = document.querySelector(".sheet.open"); if (!was) return;
  document.querySelectorAll(".sheet").forEach((s) => s.classList.remove("open"));
  if (!$("#txtListen").hidden && $("#txtListen").textContent === "Stop") { synth?.cancel(); $("#txtListen").textContent = "Listen"; }
  if (was.id === "shTopics" && topicsChanged) { topicsChanged = false; genError = ""; reset(); return; }
  if (was.id === "shSet" && keyAdded) { keyAdded = false; genError = ""; renderEnd(); feed.querySelectorAll(".card").forEach((el) => { const ctl = $(".ctl", el); if (S.anthropic && !$('[data-act="deep"]', ctl)) ctl.insertAdjacentHTML("beforeend", `<button class="ib" data-act="deep">${ICON.deep}Go deeper</button>`); }); }
  if (wasPlaying) resume();
}
document.querySelectorAll(".sheet").forEach((s) => s.addEventListener("click", (e) => { if (e.target === s || e.target.closest("[data-close]")) closeSheets(); }));

// topics
let topicsChanged = false;
function renderTopics() {
  const chip = (k) => { const T = topicInfo(k), on = enabled.includes(k); return `<button class="chip${on ? " on" : ""}" data-k="${esc(k)}" aria-pressed="${on}" style="--a:${T.a}"><i></i>${esc(T.n)}</button>`; };
  let h = GROUPS.map(([g, ks]) => `<div class="grp">${esc(g)}<button data-g="${esc(g)}">Toggle group</button></div><div class="chips">${ks.map(chip).join("")}</div>`).join("");
  if (custom.length) h += `<div class="grp">Your topics</div><div class="chips">${custom.map((c) => chip(c.key).replace("</button>", ` <b data-del="${esc(c.key)}" aria-label="Remove">✕</b></button>`)).join("")}</div>`;
  $("#chips").innerHTML = h;
  $("#wild").classList.toggle("on", enabled.includes("wild"));
}
const setEnabled = (v) => { enabled = [...new Set(v)]; LS.set("curio.topics", enabled); topicsChanged = true; renderTopics(); };
$("#chips").addEventListener("click", (e) => {
  const del = e.target.closest("[data-del]");
  if (del) { const k = del.dataset.del; custom = custom.filter((c) => c.key !== k); LS.set("curio.custom", custom); setEnabled(enabled.filter((x) => x !== k)); return; }
  const g = e.target.closest("[data-g]");
  if (g) { const ks = GROUPS.find(([n]) => n === g.dataset.g)[1]; const allOn = ks.every((k) => enabled.includes(k)); setEnabled(allOn ? enabled.filter((k) => !ks.includes(k)) : [...enabled, ...ks]); return; }
  const b = e.target.closest("[data-k]"); if (!b) return; const k = b.dataset.k;
  setEnabled(enabled.includes(k) ? enabled.filter((x) => x !== k) : [...enabled, k]);
});
$("#wild").onclick = () => setEnabled(enabled.includes("wild") ? enabled.filter((x) => x !== "wild") : [...enabled, "wild"]);
$("#tAll").onclick = () => setEnabled(allTopicKeys());
$("#tNone").onclick = () => setEnabled([]);
function addCustom() {
  const n = $("#customIn").value.trim().slice(0, 60); if (!n) return;
  const key = "x_" + n.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30);
  if (!custom.some((c) => c.key === key)) { custom.push({ key, n }); LS.set("curio.custom", custom); }
  $("#customIn").value = ""; setEnabled([...enabled, key]);
  if (!S.anthropic) toast("Clips for your own topics need an Anthropic key in Settings.");
}
$("#customAdd").onclick = addCustom;
$("#customIn").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } });
$("#bTopics").onclick = () => { renderTopics(); openSheet("shTopics"); };

// settings
let keyAdded = false;
function renderSettings() {
  $("#kAnt").value = S.anthropic; $("#kPex").value = S.pexels; $("#model").value = S.model;
  const vs = voices(), cur = pickVoice();
  $("#voice").innerHTML = vs.length ? vs.map((v, k) => `<option value="${esc(v.name)}"${cur && v.name === cur.name ? " selected" : ""}>${esc(v.name)} (${esc(v.lang)})${k === 0 ? " · best on this device" : ""}</option>`).join("") : `<option value="">No voices found on this device</option>`;
  $("#speeds").innerHTML = [0.9, 1, 1.1, 1.25].map((r) => `<button class="${S.rate === r ? "on" : ""}" data-r="${r}">${r}×</button>`).join("");
  $("#autos").innerHTML = [[true, "Play next"], [false, "Stop"]].map(([v, n]) => `<button class="${S.auto === v ? "on" : ""}" data-a="${v}">${n}</button>`).join("");
}
$("#kAnt").addEventListener("change", (e) => { const v = e.target.value.trim(); if (v && v !== S.anthropic) keyAdded = true; S.anthropic = v; saveS(); });
$("#kPex").addEventListener("change", (e) => { S.pexels = e.target.value.trim(); saveS(); lists.clear(); });
$("#model").addEventListener("change", (e) => { S.model = e.target.value; saveS(); });
$("#voice").addEventListener("change", (e) => { S.voice = e.target.value; saveS(); });
$("#speeds").onclick = (e) => { const b = e.target.closest("[data-r]"); if (!b) return; S.rate = +b.dataset.r; saveS(); renderSettings(); };
$("#autos").onclick = (e) => { const b = e.target.closest("[data-a]"); if (!b) return; S.auto = b.dataset.a === "true"; saveS(); renderSettings(); };
$("#vTest").onclick = () => { if (!synth) return toast("This browser has no speech voices."); synth.cancel(); const u = new SpeechSynthesisUtterance("This is how your narrator sounds in Curio."); const v = pickVoice(); if (v) u.voice = v; u.rate = S.rate; synth.speak(u); };
$("#bSet").onclick = () => { renderSettings(); openSheet("shSet"); };
synth?.addEventListener?.("voiceschanged", () => { if ($("#shSet").classList.contains("open")) renderSettings(); });

// saved
function renderSaved() {
  $("#savedList").innerHTML = saved.length ? [...saved].reverse().map((c) => { const T = topicInfo(c.cat); return `<div class="si" style="--a:${T.a}"><i></i><div>${esc(c.title)}<span>${esc(T.n)}</span></div><button class="x" data-open="${esc(c.id)}" aria-label="Play">▶</button></div>`; }).join("") : `<p class="muted">Nothing saved yet. Tap the bookmark on any clip.</p>`;
}
$("#bSaved").onclick = () => { renderSaved(); openSheet("shSaved"); };
$("#savedList").onclick = (e) => {
  const b = e.target.closest("[data-open]"); if (!b) return;
  const c = byId.get(b.dataset.open) || saved.find((s) => s.id === b.dataset.open); if (!c) return;
  byId.set(c.id, c); let el = feed.querySelector(`.card[data-id="${CSS.escape(c.id)}"]`);
  if (!el) { el = cardEl(c); shown.add(c.id); feed.insertBefore(el, current?.nextElementSibling || endEl()); io.observe(el); }
  wasPlaying = false; closeSheets(); el.scrollIntoView();
};
function toggleSave(c, el) {
  const i = saved.findIndex((s) => s.id === c.id);
  if (i >= 0) saved.splice(i, 1); else { const { lines, ...rest } = c; saved.push({ ...rest, at: Date.now() }); }
  LS.set("curio.saved", saved);
  const on = i < 0, b = $('[data-act="save"]', el); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
  toast(on ? "Saved" : "Removed from saved", 1500);
}
function showText(c) {
  prep(c); openSheet("shText"); $("#txtH").textContent = "Read"; $("#txtListen").hidden = true;
  const body = c.body || c.lines.slice(1).filter((l) => !l.take).map((l) => l.say).join(" ");
  $("#txtB").innerHTML = `<h4>${esc(c.title)}</h4>${c.hook || c.beats ? `<p><b>${esc(c.hook || c.beats[0].say)}</b></p>` : ""}<p>${esc(body)}</p>${c.take ? `<p class="take">${esc(c.take)}</p>` : ""}${c.wiki ? `<p><a href="${WP}/wiki/${encodeURIComponent(c.wiki.replace(/ /g, "_"))}" target="_blank" rel="noopener" style="color:#cfe3ff">Read more on Wikipedia</a></p>` : ""}`;
}

/* ---------- controls ---------- */
feed.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) { // tap on the picture pauses or plays
    const el = e.target.closest(".card"); if (!el || !started || e.target.closest("a")) return;
    if (P.el === el && P.on) P.paused ? resume() : pause(); else play(el);
    return;
  }
  const act = b.dataset.act;
  if (act === "more") return generate(true);
  if (act === "settings") return $("#bSet").click();
  const el = b.closest(".card"), c = el && byId.get(el.dataset.id); if (!c) return;
  if (act === "start") { started = true; document.body.classList.add("started"); synth?.speak(new SpeechSynthesisUtterance("")); play(el); }
  else if (act === "toggle") { if (!started) { started = true; document.body.classList.add("started"); } if (P.el === el && P.on) P.paused ? resume() : pause(); else play(el); }
  else if (act === "save") toggleSave(c, el);
  else if (act === "text") showText(c);
  else if (act === "deep") deeper(c);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") return closeSheets();
  if (document.querySelector(".sheet.open") || e.target.matches("input,select")) return;
  if (e.key === " ") { e.preventDefault(); if (P.on) P.paused ? resume() : pause(); else if (current) { started = true; document.body.classList.add("started"); play(current); } }
  if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); feed.scrollBy({ top: feed.clientHeight, behavior: "smooth" }); }
  if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); feed.scrollBy({ top: -feed.clientHeight, behavior: "smooth" }); }
});
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

reset();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
