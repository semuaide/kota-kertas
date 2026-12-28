import "./style.css";
import { Game, MODES, type Mode, type HudState } from "./game/game";
import { audio } from "./game/audio";
import { BOOKS, coverHTML, readerHTML, vaultHTML, shelfHTML, loadUnlocked, saveUnlocked, unlockNext, type Book } from "./ui/books";

const ui = document.getElementById("ui")!;
const canvas = document.getElementById("gl") as HTMLCanvasElement;

const I = {
  sound: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>`,
  mute: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.5"/><rect x="14" y="5" width="4" height="14" rx="1.5"/></svg>`,
  book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5v16"/><path d="M9 7h7"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>`,
  leaf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19c0-8 5-14 14-14 0 9-5 14-14 14z"/><path d="M5 19c3-4 6-7 10-9"/></svg>`,
};

let unlocked = loadUnlocked();
let fresh: number[] = [];
let muted = false;
try { muted = localStorage.getItem("kotakertas-muted") === "1"; } catch { /* */ }
let selected: Mode = "senja";
const bestKey = (m: Mode) => "kotakertas-best-" + m;
const getBest = (m: Mode) => { try { return Number(localStorage.getItem(bestKey(m)) || 0); } catch { return 0; } };

ui.innerHTML = `
  <section class="title" id="title">
    <div class="title-top">
      <span class="brand-chip"><i></i>SEMUAIDE GITHUB</span>
      <div style="display:flex;gap:8px">
        <button class="round-btn" id="t-sound" aria-label="Suara"></button>
        <button class="round-btn" id="t-rak" aria-label="Pustaka Kota Kertas">${I.book}</button>
      </div>
    </div>
    <div class="title-hero">
      <div class="eyebrow">Diorama Kota Kertas</div>
      <h1>Kota<br /><em>Kertas</em></h1>
      <p class="tagline">Setir truk kurir mungil, drift di tikungan bukit, dan antar paket ke suar cahaya di kota lipat kertas.</p>
    </div>
    <div class="title-bottom">
      <div class="panel">
        <div class="panel-label"><span>Pilih Rute Kurir</span><span id="rak-mini"></span></div>
        <div class="modes" id="modes"></div>
        <div class="cta-row">
          <button class="btn primary" id="t-start">MULAI ANTAR</button>
          <button class="btn ghost" id="t-rak2" aria-label="Pustaka Kota Kertas">${I.book}&nbsp;Pustaka</button>
        </div>
      </div>
      <div class="hint">Geser ke kiri / kanan atau sentuh sisi layar untuk menyetir · drift bersih memberi dorongan</div>
    </div>
  </section>

  <section class="hud hidden" id="hud">
    <div class="hud-top">
      <div class="stat dist"><small>Paket</small><b id="h-pack">0 <span>/ 6</span></b><div class="prog"><i id="h-prog"></i></div></div>
      <div class="stat time"><small>Waktu</small><b id="h-time">75</b></div>
      <div class="stat chain"><small>Kombo Drift</small><b id="h-chain">×0</b></div>
      <div class="hud-btns">
        <button class="round-btn" id="h-sound" aria-label="Suara"></button>
        <button class="round-btn" id="h-pause" aria-label="Jeda">${I.pause}</button>
      </div>
    </div>
    <div class="bless-row" id="h-bless"></div>
    <div class="steer-pad left" id="pad-l"><span>◀</span></div>
    <div class="steer-pad right" id="pad-r"><span>▶</span></div>
    <div class="controls-hint" id="hint">Geser atau tahan sisi kiri / kanan untuk menyetir</div>
  </section>
  <div class="toast" id="toast"><b></b><span></span></div>
  <div class="banner" id="banner"><b></b><span></span></div>
  <div id="layer"></div>
`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const layer = $("layer");

function renderModes() {
  const icons: Record<Mode, string> = { senja: I.sun, kebut: I.bolt, santai: I.leaf };
  $("modes").innerHTML = MODES.map((m) => `<button class="mode${m.id === selected ? " on" : ""}" data-mode="${m.id}">
    <span class="ico">${icons[m.id]}</span>
    <span><b>${m.name}</b><small>${m.desc}</small></span>
    <span class="best">Terbaik<b>${getBest(m.id) ? getBest(m.id) : "—"}</b></span>
  </button>`).join("");
  $("rak-mini").textContent = `Pustaka ${unlocked.length}/${BOOKS.length}`;
}
renderModes();

function renderSound() { for (const id of ["t-sound", "h-sound"]) $(id).innerHTML = muted ? I.mute : I.sound; }
renderSound();
function toggleSound() {
  muted = !muted; audio.setMuted(muted); renderSound();
  try { localStorage.setItem("kotakertas-muted", muted ? "1" : "0"); } catch { /* */ }
}

let toastT = 0, bannerT = 0;
function toast(title: string, sub: string) {
  const el = $("toast");
  el.querySelector("b")!.textContent = title;
  el.querySelector("span")!.textContent = sub;
  el.classList.add("show");
  window.clearTimeout(toastT);
  toastT = window.setTimeout(() => el.classList.remove("show"), 2400);
}
function banner(text: string, sub?: string) {
  const el = $("banner");
  el.querySelector("b")!.textContent = text;
  el.querySelector("span")!.textContent = sub || "";
  el.classList.add("show");
  window.clearTimeout(bannerT);
  bannerT = window.setTimeout(() => el.classList.remove("show"), 2000);
}

function fmtTime(t: number) { const s = Math.ceil(t); return String(s); }
function hud(h: HudState) {
  $("h-pack").innerHTML = `${h.delivered} <span>/ ${h.target}</span>`;
  $("h-prog").style.width = Math.min(100, (h.delivered / h.target) * 100) + "%";
  $("h-time").textContent = h.timed ? fmtTime(h.time) : "∞";
  $("h-time").classList.toggle("low", h.timed && h.time < 10);
  $("h-chain").textContent = "×" + h.combo;
  $("h-chain").classList.toggle("hot", h.drifting);
  const pills: string[] = [];
  if (h.boost > 0) pills.push("Turbo Kertas");
  const html = pills.map((p) => `<span class="bless-pill">${p}</span>`).join("");
  if ($("h-bless").innerHTML !== html) $("h-bless").innerHTML = html;
}

const game = new Game(canvas, {
  hud, toast, banner,
  end: (win, delivered, score) => showResult(win, delivered, score),
});
(window as unknown as { __kk: Game }).__kk = game;

// ---------- steering input ----------
let pid = -1, startX = 0, holdSide = 0;
canvas.addEventListener("pointerdown", (e) => {
  audio.unlock(); audio.setMuted(muted);
  if (game.state !== "play") return;
  pid = e.pointerId; startX = e.clientX;
  holdSide = e.clientX < window.innerWidth / 2 ? -1 : 1;
  game.setSteer(holdSide * 0.55);
  canvas.setPointerCapture(pid);
});
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerId !== pid) return;
  const dx = e.clientX - startX;
  if (Math.abs(dx) > 8) game.setSteer(Math.max(-1, Math.min(1, dx / 70)));
});
const release = (e: PointerEvent) => { if (e.pointerId !== pid) return; pid = -1; game.setSteer(0); };
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
window.addEventListener("pointerdown", () => { audio.unlock(); audio.setMuted(muted); }, { once: false });

// ---------- flow ----------
function showTitle() {
  $("title").classList.remove("hidden");
  $("hud").classList.add("hidden");
  layer.innerHTML = "";
  unlocked = loadUnlocked();
  renderModes();
  game.toTitle();
}
function startGame(mode: Mode) {
  audio.unlock(); audio.setMuted(muted);
  selected = mode;
  $("title").classList.add("hidden");
  $("hud").classList.remove("hidden");
  layer.innerHTML = "";
  $("hint").style.opacity = "1";
  window.setTimeout(() => { $("hint").style.opacity = "0"; }, 6000);
  game.start(mode);
}

function showResult(win: boolean, delivered: number, score: number) {
  const n = win ? 2 + Math.floor(Math.random() * 2) : 1;
  const got = unlockNext(unlocked, n);
  unlocked = [...unlocked, ...got.map((b) => b.id)];
  saveUnlocked(unlocked);
  fresh = got.map((b) => b.id);
  const best = getBest(game.mode.id);
  if (score > best) { try { localStorage.setItem(bestKey(game.mode.id), String(score)); } catch { /* */ } }
  $("hud").classList.add("hidden");
  layer.innerHTML = `<div class="overlay" id="result">
    <div class="card-panel">
      <div class="eyebrow2">${win ? "Semua Paket Terkirim" : "Waktu Habis"}</div>
      <h2>${win ? "Kurir Andalan Kota" : "Senja Sudah Turun"}</h2>
      <p class="sub">${win ? "Paket sampai dengan selamat. Pustaka Kota Kertas membuka hadiah untukmu." : "Belum semua paket terkirim — tetap ada satu buku penghibur untukmu."}</p>
      <div class="stats-grid">
        <div><small>Paket</small><b>${delivered}/${game.mode.target}</b></div>
        <div><small>Skor</small><b>${score}</b></div>
        <div><small>Mode</small><b style="font-size:15px">${game.mode.name}</b></div>
      </div>
      ${got.length ? `<div class="award-title">${win ? "Hadiah Pustaka Kota Kertas" : "Buku Penghibur"}</div>
      <div class="award">${got.map((b, i) => `<button data-book="${b.id}" style="animation-delay:${i * 0.12}s" aria-label="${b.title}">${coverHTML(b)}</button>`).join("")}</div>
      <div class="tap">Ketuk sampul untuk membaca ringkasan &amp; kerangka bab</div>`
      : `<div class="award-title">Semua ${BOOKS.length} buku sudah terbuka!</div>`}
      ${!win && got.length ? `<p class="consolation">${got[0].summary}</p>` : ""}
      <div class="stack">
        <button class="btn primary" id="r-again">ANTAR LAGI</button>
        <div class="row"><button class="btn ghost" id="r-rak" style="flex:1">${I.book}&nbsp;Pustaka</button><button class="btn ghost" id="r-menu" style="flex:1">Menu</button></div>
      </div>
    </div>
  </div>`;
}

function showPause() {
  if (game.state !== "play") return;
  game.pause();
  layer.innerHTML = `<div class="overlay" id="pause"><div class="card-panel pause-list">
    <div class="eyebrow2">Jeda</div><h2>Truk Menunggu</h2><p class="sub">${game.mode.name}</p>
    <div class="stack">
      <button class="btn primary" id="p-resume">LANJUTKAN</button>
      <div class="row"><button class="btn ghost" id="p-rak" style="flex:1">${I.book}&nbsp;Pustaka</button><button class="btn ghost" id="p-menu" style="flex:1">Menu</button></div>
    </div>
  </div></div>`;
}

let vaultFrom: "title" | "pause" | "result" = "title";
function openVault(from: "title" | "pause" | "result") {
  vaultFrom = from;
  unlocked = loadUnlocked();
  const wrap = document.createElement("div");
  wrap.innerHTML = vaultHTML(unlocked, fresh);
  const v = wrap.firstElementChild as HTMLElement;
  v.id = "vault";
  if (from === "result" || from === "pause") layer.appendChild(v); else layer.innerHTML = "", layer.appendChild(v);
  const shelf = v.querySelector("[data-shelf]") as HTMLElement;
  shelf.innerHTML = shelfHTML(unlocked, fresh, "Semua", "");
  let cat = "Semua", q = "";
  v.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-vault-back]")) { v.remove(); if (from === "title") layer.innerHTML = ""; return; }
    const chip = t.closest("[data-cat]") as HTMLElement | null;
    if (chip) { cat = chip.dataset.cat!; v.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === chip)); shelf.innerHTML = shelfHTML(unlocked, fresh, cat, q); return; }
    const slot = t.closest("[data-book]") as HTMLElement | null;
    if (slot && !slot.hasAttribute("disabled")) openReader(Number(slot.dataset.book));
  });
  v.querySelector("[data-vault-q]")?.addEventListener("input", (e) => { q = (e.target as HTMLInputElement).value; shelf.innerHTML = shelfHTML(unlocked, fresh, cat, q); });
}
function openReader(id: number) {
  const b = BOOKS.find((x) => x.id === id) as Book | undefined;
  if (!b || !unlocked.includes(id)) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = readerHTML(b);
  layer.appendChild(wrap.firstElementChild!);
}

ui.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  audio.unlock(); audio.setMuted(muted);
  const modeBtn = t.closest("[data-mode]") as HTMLElement | null;
  if (modeBtn) { selected = modeBtn.dataset.mode as Mode; renderModes(); audio.tap(); return; }
  if (t.closest("#t-start")) { startGame(selected); return; }
  if (t.closest("#t-sound") || t.closest("#h-sound")) { toggleSound(); return; }
  if (t.closest("#t-rak") || t.closest("#t-rak2")) { openVault("title"); return; }
  if (t.closest("#h-pause")) { showPause(); return; }
  if (t.closest("#r-again")) { startGame(selected); return; }
  if (t.closest("#r-menu") || t.closest("#p-menu")) { showTitle(); return; }
  if (t.closest("#r-rak")) { openVault("result"); return; }
  if (t.closest("#p-rak")) { openVault("pause"); return; }
  if (t.closest("#p-resume")) { layer.innerHTML = ""; game.resume(); return; }
  if (t.closest("[data-close-reader]")) {
    const rw = t.closest(".reader-wrap");
    if (t === rw || t.closest(".reader-x")) rw?.remove();
    return;
  }
  const bk = t.closest("[data-book]") as HTMLElement | null;
  if (bk && bk.closest(".award")) openReader(Number(bk.dataset.book));
});
void vaultFrom;
showTitle();
