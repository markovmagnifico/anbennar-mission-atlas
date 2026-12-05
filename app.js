// Mission Atlas: the viewer. Plain ES modules, no build step. Data comes from data/*.json (missionatlas build).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
};
const add = (el, ...kids) => { for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k); return el; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// a key as its data file's name: each capital as `~` and its lower case (build.py's file_key)
const fileKey = (k) => encodeURIComponent(String(k).replace(/[A-Z]/g, (c) => "~" + c.toLowerCase()));
const json = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p); return r.json(); });
const flagImg = (t, cls) => S.countries[t]?.nf ? h("img", { class: cls, alt: "", style: "visibility:hidden" })
  : h("img", { class: cls, src: `flags/${t}.png`, alt: "", loading: "lazy", onerror: (e) => (e.target.style.visibility = "hidden") });
const DEBUG = new URLSearchParams(location.search).has("debug");

// how a mission refers to a province (build: refs.py), strongest first; map colours to match style.css
const KINDS = ["hold", "claim", "improve", "mention"];
// one set of words everywhere: the legend, the cards, the mission window
const KIND_LONG = { hold: "Must own", claim: "Claims", improve: "Built up", mention: "Mentioned" };
const KIND_WORD = { hold: "must own", claim: "claims", improve: "built up", mention: "mentioned" };
const KIND_TIP = { hold: "Must own: a requirement asks you to own it", claim: "Claims: an effect gives a claim, a core or the province",
  improve: "Built up: an effect develops or builds in it", mention: "Mentioned: named in any other way" };

// what's remembered between visits: how you like to view the atlas (not choices about one country)
const store = {
  get(k, d) { try { const v = localStorage.getItem("ma." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ma." + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const S = {
  meta: null, countries: {}, prov: new Map(), names: {}, series: {}, heat: {}, search: null, formables: {},
  filt: { kinds: new Set(store.get("filt", {}).kinds || []), cg: store.get("filt", {}).cg || "", rl: store.get("filt", {}).rl || "" },
  cache: new Map(), mode: store.get("mode", "trees"), tag: null, mission: null, shown: [], byKey: new Map(),
  hl: new Map(),        // province id -> 1 hold, 2 claim, 3 improve, 4 mention, 5 pulse
  areaProv: new Map(),  // area/region/superregion/continent key -> [ids]
  phases: [], phaseOn: new Map(), phaseMenu: false, tab: store.get("tab", "tree"), footprint: !!store.get("footprint", false),
  kindsOn: new Set(store.get("kinds", KINDS)),
};

// ---------------------------------------------------------------------------------------------------------------
// loc text: §Y colours §!, £icons£, [Scripted.Text], $VARS$
function fmt(text) {
  if (!text) return "";
  let out = "", open = 0;
  const c = S.countries[S.tag];  // the engine's own scripted text, for the open country
  if (c) text = String(text)
    .replace(/\[(?:Root|ROOT|This|THIS)(?:\.Country)?\.Get(Name|UsableName|LongName|Adjective)\]/g, (m, w) => (w === "Adjective" ? c.adj : c.n) || m)
    .replace(/\[(?:Root|ROOT|This|THIS)\.Capital\.Get(?:Capital)?Name\]/g, (m) => S.prov.get(c.cap)?.name || m);
  const s = esc(text);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "§" && i + 1 < s.length) {
      const k = s[i + 1];
      if (k === "!") { if (open) { out += "</span>"; open--; } }
      else { out += `<span class="c-${k}">`; open++; }
      i++; continue;
    }
    out += c;
  }
  while (open--) out += "</span>";
  return out
    // the game's inline icons: the few that carry meaning, as signs; the rest sit beside words that say it
    .replace(/£([A-Za-z0-9_]+)£?/g, (m, k) => LOC_ICON[k.toLowerCase()] || "")
    // what the game fills in as it runs, in words: [Root.GetMagesName] "Mages", [Root.Heir.GetName] "heir"
    .replace(/\[([^\]]+)\]/g, (m, v) => `<span class="loc-var" title="${DEBUG ? v : "Filled in by the game"}">${locWords(v)}</span>`)
    .replace(/\$([A-Za-z0-9_|]+)\$/g, (m, v) => `<span class="loc-var" title="${DEBUG ? v : "Filled in by the game"}">${v.split("|")[0].toLowerCase().replace(/_/g, " ")}</span>`)
    .replace(/\\n|\n/g, "<br>");
}
const SCOPE_WORD = { THIS: "this", FROM: "the other country", FROMFROM: "the country before it", PREV: "the one above",
  PREVPREV: "the one above that", OWNER: "its owner", CONTROLLER: "its controller", EMPEROR: "the emperor", CAPITAL: "the capital" };
const LOC_ICON = { yes: '<span class="loc-icon yes">✓</span>', no: '<span class="loc-icon no">✗</span>',
  adm: '<span class="loc-icon">ADM</span>', dip: '<span class="loc-icon">DIP</span>', mil: '<span class="loc-icon">MIL</span>' };
const LOC_SCOPE = { Monarch: "ruler", Heir: "heir", Consort: "consort", Capital: "capital", Owner: "owner", Overlord: "overlord",
  Emperor: "emperor", Religion: "religion", Culture: "culture", Dynasty: "dynasty", Location: "province", Province: "province" };
function locWords(v) {
  const parts = v.split(".").filter((p) => !/^(Root|ROOT|This|THIS|From|FROM|Prev|PREV|Country|Owner)$/.test(p));
  const get = parts.pop() || "";
  const what = get.replace(/^Get/, "").replace(/Name$/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
  const scope = parts.map((p) => LOC_SCOPE[p] || p.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()).join(" ");
  if (!what || /^(Usable|Long|Short)?$/.test(what)) return scope ? `the ${scope}` : "this country";
  if (what === "Adjective") return scope ? `${scope} adjective` : "its adjective";
  return scope ? `the ${scope}'s ${what.toLowerCase()}` : what;
}
function stripCodes(s) { return String(s || "").replace(/§./g, ""); }

// a country's series: its own (non-generic) at the start, the continuations, the generic ones
function ownBase(c) { return c.s.filter((k) => !S.series[k]?.generic); }
function ownCont(c) { return c.cn.filter(([k]) => !S.series[k]?.generic); }
function hasOwnTree(t) { const c = S.countries[t]; return !!c && (ownBase(c).length > 0 || ownCont(c).length > 0); }
// the list is of countries with a tree of their own (and adventurers); with a magic filter on, also those whose
// magic of that kind is their only content of their own (Kanolowele's Volcanic Armoury, Haless's chi magic)
function magicKinds(c) { return [c.mg?.some((r) => r[0] === "p") && "project", c.mg?.some((r) => r[0] === "l") && "spells"].filter(Boolean); }
function listed(t, kinds = S.filt?.kinds) {
  const c = S.countries[t];
  return !!c && (hasOwnTree(t) || !!c.adv || magicKinds(c).some((k) => kinds?.has(k)) || (!!c.ds?.length && !!kinds?.has("disaster")));
}
// how many missions a country's own tree holds at one time: a range when later trees exclude each other (build.py
// _mission_range); a country with only the generic missions, those
function missionRange(t) {
  const c = S.countries[t];
  if (c.mr?.[1]) return c.mr;
  const g = c.s.reduce((a, k) => a + (S.series[k]?.n || 0), 0);
  return [g, g];
}
function shownCount(t) { return hasOwnTree(t) ? missionRange(t)[1] : 0; }
// the count as shown: a range when later trees exclude each other; never from 0 (a formable whose missions all come
// from the country it's formed from: just the most); "–" for a country with only the generic missions
// a short tooltip, quicker than the browser's (≈1 s, not settable): anything under `root` with data-tip shows it
// 200 ms after the pointer settles on it, beside it, and hides as the pointer leaves
function quickTips(root, at = "beside") {
  let timer = 0, cur = null;
  const hide = () => { clearTimeout(timer); cur = null; $("#tooltip").hidden = true; $("#tooltip").classList.remove("quick"); };
  root.addEventListener("mouseover", (e) => {
    const el = e.target.closest("[data-tip]");
    if (el === cur) return;
    hide();
    if (!el || !root.contains(el)) return;
    cur = el;
    timer = setTimeout(() => {
      const tip = $("#tooltip"), r = el.getBoundingClientRect();
      tip.innerHTML = ""; tip.classList.add("quick"); tip.append(el.dataset.tip); tip.hidden = false;
      if (at === "below") {
        tip.style.left = Math.max(8, Math.min(r.left + r.width / 2 - tip.offsetWidth / 2, window.innerWidth - tip.offsetWidth - 8)) + "px";
        tip.style.top = r.bottom + 6 + "px";
      } else {
        tip.style.left = Math.min(r.right + 8, window.innerWidth - tip.offsetWidth - 8) + "px";
        tip.style.top = Math.max(8, r.top + r.height / 2 - tip.offsetHeight / 2) + "px";
      }
    }, 200);
  });
  root.addEventListener("mouseleave", hide);
  root.addEventListener("scroll", hide, true);
}
// what a list's number means, in a few words (its tooltip)
function countTip(t) {
  if (!hasOwnTree(t)) return "Generic missions only";
  const [lo, hi] = missionRange(t);
  return `${lo === hi || !lo ? hi : `${lo}–${hi}`} missions`;
}
function countText(t) {
  if (!hasOwnTree(t)) return "–";
  const [lo, hi] = missionRange(t);
  return lo === hi || !lo ? String(hi) : `${lo}–${hi}`;
}

// ---------------------------------------------------------------------------------------------------------------
// the map
const M = {
  W: 0, H: 0, ids: null, border: null, off: null, offCtx: null, img: null, buf: null,
  canvas: null, ctx: null, scale: 1, x: 0, y: 0, maxId: 0,
  owner: null, kind: null, tagIdx: [], tagOf: new Map(),
};

function rgba(r, g, b) { return (255 << 24) | (b << 16) | (g << 8) | r; }
function unpack(c) { return [c & 255, (c >> 8) & 255, (c >> 16) & 255]; }
function shade(c, f) { const [r, g, b] = unpack(c); return rgba(Math.min(255, r * f) | 0, Math.min(255, g * f) | 0, Math.min(255, b * f) | 0); }
function mix(c, d, t) { const a = unpack(c), b = unpack(d); return rgba(a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t | 0, a[2] + (b[2] - a[2]) * t | 0); }

const COL = {
  sea: rgba(42, 79, 110), blank: rgba(138, 134, 126), lake: rgba(61, 106, 140), waste: rgba(78, 72, 64), empty: rgba(200, 189, 159),
  generic: rgba(150, 138, 112), none: rgba(122, 114, 98),
  k: [0, rgba(255, 120, 60), rgba(255, 214, 64), rgba(110, 200, 120), rgba(150, 190, 230), rgba(255, 255, 255)],
};

function basePalette() {
  const pal = new Uint32Array(M.maxId + 1);
  // ambitions: colour by rank among wanted provinces, so a few hot spots don't wash out the rest
  if (S.mode === "heat" && !S.heatRank) {
    // (a count shared by many provinces shares a shade: the share of wanted provinces wanted by as many or fewer)
    const vals = Object.values(S.heat).sort((a, b) => a - b), at = new Map();
    vals.forEach((v, i) => at.set(v, (i + 1) / vals.length));
    S.heatRank = new Map(Object.entries(S.heat).map(([id, v]) => [+id, at.get(v)]));
  }
  for (let id = 0; id <= M.maxId; id++) {
    const k = M.kind[id];
    if (k === 1 || k === 0) { pal[id] = COL.sea; continue; }
    if (k === 2) { pal[id] = COL.lake; continue; }
    if (k === 3) { pal[id] = COL.waste; continue; }
    const p = S.prov.get(id);
    if (S.mode === "blank") { pal[id] = COL.blank; continue; }
    if (S.mode === "regions") { pal[id] = p?.region || p?.area ? hashColor(p.region || p.area, 0.42, 0.58) : COL.empty; continue; }
    if (S.mode === "culture") { pal[id] = p?.cgroup ? hashColor(p.cgroup, 0.5, 0.5, p.culKey) : COL.empty; continue; }
    if (S.mode === "religion") { const r = S.religions[p?.relKey]; pal[id] = r ? rgba(...r.c) : COL.empty; continue; }
    if (S.mode === "goods") { const g = S.goods[p?.good]; pal[id] = g ? rgba(...g) : COL.empty; continue; }
    if (S.mode === "dev") { pal[id] = p?.dev ? rampColor(DEV_RAMP, devShade(p.dev)) : COL.empty; continue; }
    const t = M.tagIdx[M.owner[id]];
    if (S.mode === "heat") {
      const x = S.heatRank.get(id);
      pal[id] = x ? heatColor(Math.pow(x, 1.6)) : rgba(70, 64, 56);
      continue;
    }
    if (!t) { pal[id] = COL.empty; continue; }
    const c = S.countries[t];
    const col = c ? rgba(...c.c) : COL.none;
    const shown = listed(t) && (!filtering() || passes(t));
    if (S.mode === "political") pal[id] = col;
    else if (!shown) pal[id] = c && c.s.length ? COL.generic : COL.none;
    else if (S.mode === "releases") { const i = releaseOf(c); pal[id] = i == null ? COL.generic : rgba(...hexRgb(REL_COLORS[i % REL_COLORS.length])); }
    else if (S.mode === "size") pal[id] = hasOwnTree(t) ? rampColor(SIZE_RAMP, sizeShade(t)) : COL.generic;
    else pal[id] = col;
  }
  return pal;
}

// a stable colour per key: golden-ratio hues; a second key (a culture in its group) shifts the shade
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function hsl(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return rgba(f(0), f(8), f(4));
}
const hueCache = new Map();
function hashColor(key, s, l, sub) {
  if (!hueCache.has(key)) hueCache.set(key, (hashStr(key) * 0.618033988749895) % 1);
  const h = hueCache.get(key);
  if (!sub) return hsl(h, s, l);
  const x = hashStr(sub);
  return hsl((h + ((x % 7) - 3) * 0.012 + 1) % 1, s + ((x >> 3) % 5 - 2) * 0.06, l + ((x >> 6) % 7 - 3) * 0.045);
}

// the shaded modes' ramps, low to high: Ambitions (wanted), Releases (old to new), Tree size (few to many)
const HEAT_RAMP = [[40, 30, 60], [120, 60, 130], [220, 90, 70], [250, 190, 70], [255, 250, 200]];
// Releases: one colour per release, newest first (meta.releases' order); 13 hues as far apart as a map allows,
// checked for colour-blind and normal-vision separation between neighbours in the list. The key names each.
const REL_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#7c5cf0", "#b8233a", "#2a9fc4",
  "#b4652e", "#86a321", "#a3487a", "#a58be0"];
const hexRgb = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
// Development: red (little) to green (much)
const DEV_RAMP = [[150, 38, 34], [208, 92, 48], [228, 182, 72], [150, 190, 76], [52, 140, 66]];
// a province's development on the ramp: from the least to the 95th percentile (the few richest cities don't
// wash out the rest; past it, the top colour)
function devShade(d) {
  if (!S.devEnds) {
    const all = [...S.prov.values()].map((p) => p.dev).filter((x) => x > 0).sort((a, b) => a - b);
    S.devEnds = [all[0] || 0, all[Math.floor(all.length * 0.95)] || 1];
  }
  const [lo, hi] = S.devEnds;
  return hi > lo ? (d - lo) / (hi - lo) : 1;
}
const SIZE_RAMP = [[44, 54, 40], [70, 104, 58], [120, 156, 70], [198, 196, 90], [252, 240, 170]];
function rampColor(stops, x) {
  const p = Math.max(0, Math.min(1, x)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)), f = p - i;
  const a = stops[i], b = stops[i + 1];
  return rgba(a[0] + (b[0] - a[0]) * f | 0, a[1] + (b[1] - a[1]) * f | 0, a[2] + (b[2] - a[2]) * f | 0);
}
function heatColor(x) { return rampColor(HEAT_RAMP, x); }
const rampCss = (stops) => `linear-gradient(90deg, ${stops.map((c) => `rgb(${c.join(",")})`).join(", ")})`;
// Releases: the newest release that brought or reworked its tree (its index in meta.releases, newest first); with a
// release chosen, that one (every country shown has it)
function releaseOf(c) {
  if (!c.rl?.length) return null;
  const f = S.filt.rl ? S.meta.releases.indexOf(S.filt.rl) : -1;
  return f >= 0 && c.rl.some(([j]) => j === f) ? f : Math.min(...c.rl.map(([j]) => j));
}
// Tree size: a country's rank by its most missions at once, among those with a tree of their own (a few huge trees
// don't wash out the rest)
function sizeShade(t) {
  if (!S.sizeRank) {
    const all = Object.keys(S.countries).filter(hasOwnTree).map((x) => [x, shownCount(x)]).sort((a, b) => a[1] - b[1]);
    S.sizeRank = new Map(all.map(([x], i) => [x, all.length > 1 ? i / (all.length - 1) : 1]));
    S.sizeEnds = [all[0]?.[1] || 0, all.at(-1)?.[1] || 0];
  }
  return S.sizeRank.get(t) ?? 0;
}
// the key in the map's corner for a shaded mode: its ramp, what the two ends mean, grey for none
function legend() {
  const box = $("#legend");
  const rel = S.meta?.releases || [];
  if (S.mode === "size") sizeShade("");
  const ms = (n) => `${n} mission${n === 1 ? "" : "s"}`;
  box.innerHTML = "";
  if (S.mode === "releases" && rel.length) {
    // one row per release: its colour, its name, how many countries' trees it brought or reworked (with the other
    // filters: what a click shows); a click narrows the list and the map to it (the release filter), again to let go
    const n = new Map();
    for (const t of Object.keys(S.countries)) {
      const c = S.countries[t];
      if (!listed(t) || !passes(t, "rl")) continue;
      for (const [i] of c.rl || []) n.set(i, (n.get(i) || 0) + 1);
    }
    box.hidden = false;
    box.append(h("div", { class: "lg-t" }, "Releases", h("span", { class: "lg-sub" }, "newest first")),
      h("div", { class: "lg-rows" }, rel.map((name, i) => h("button", { class: "lg-row" + (S.filt.rl === name ? " on" : ""),
        title: S.filt.rl === name ? "Show every release again" : `Show only ${name}'s countries`,
        onclick: () => { S.filt.rl = S.filt.rl === name ? "" : name; filtersChanged(); legend(); } },
        h("i", { style: `background:${REL_COLORS[i % REL_COLORS.length]}` }), h("span", { class: "lg-n" }, name), h("span", { class: "lg-c" }, n.get(i) || 0)))),
      h("div", { class: "lg-none" }, h("i", { style: "background:rgb(150,138,112)" }), "No release listed for its tree"));
    return;
  }
  if (S.mode === "goods") {
    // one row per trade good, most provinces first, with how many provinces produce it
    const n = new Map();
    for (const p of S.prov.values()) if (p.good && S.goods[p.good] && p.kind === "L") n.set(p.good, (n.get(p.good) || 0) + 1);
    box.hidden = false;
    box.append(h("div", { class: "lg-t" }, "Trade goods", h("span", { class: "lg-sub" }, "provinces")),
      h("div", { class: "lg-rows lg-scroll" }, [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g, k]) =>
        h("div", { class: "lg-row" }, h("i", { style: `background:rgb(${S.goods[g].join(",")})` }), h("span", { class: "lg-n" }, g), h("span", { class: "lg-c" }, k)))));
    return;
  }
  if (S.mode === "dev") devShade(0);
  const L = { heat: ["Ambitions", HEAT_RAMP, "Least wanted", "Most wanted", "Wanted by none of the trees", "70,64,56"],
    dev: ["Development", DEV_RAMP, `${S.devEnds?.[0] ?? 0}`, `${S.devEnds?.[1] ?? 0} or more`, "Uncolonized", "200,189,159"],
    size: ["Tree size", SIZE_RAMP, ms(S.sizeEnds?.[0] ?? 0), ms(S.sizeEnds?.[1] ?? 0), "Only the generic missions", "150,138,112"] }[S.mode];
  box.hidden = !L;
  if (!L) return;
  box.append(h("div", { class: "lg-t" }, L[0]), h("div", { class: "lg-bar", style: `background:${rampCss(L[1])}` }),
    h("div", { class: "lg-ends" }, h("span", {}, L[2]), h("span", {}, L[3])),
    h("div", { class: "lg-none" }, h("i", { style: `background:rgb(${L[5]})` }), L[4]));
}

let lastHL = new Map(), lastKey = "";
function render(full = false) {
  // what changed since the last frame: a whole repaint for a new mode or selection, else only the bounding box of
  // the provinces whose highlight changed (Anbennar's map is 11 M pixels)
  if (!M.img) return;
  const key = `${S.mode}|${S.tag}|${filterKey()}`;
  let rect = null;
  if (!full && key === lastKey) {
    const changed = new Set();
    for (const [id, v] of S.hl) if (lastHL.get(id) !== v) changed.add(id);
    for (const [id, v] of lastHL) if (S.hl.get(id) !== v) changed.add(id);
    if (!changed.size) { lastHL = new Map(S.hl); return draw(); }
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (const id of changed) { const p = S.prov.get(id); if (!p) continue; x0 = Math.min(x0, p.bb[0]); y0 = Math.min(y0, p.bb[1]); x1 = Math.max(x1, p.bb[2]); y1 = Math.max(y1, p.bb[3]); }
    if (x1 < 0) { lastHL = new Map(S.hl); return draw(); }
    rect = [Math.max(0, x0 - 2), Math.max(0, y0 - 2), Math.min(M.W - 1, x1 + 2), Math.min(M.H - 1, y1 + 2)];
  }
  lastKey = key; lastHL = new Map(S.hl);
  const pal = basePalette();
  // highlight states recolour whole provinces; stripes keep the owner visible under them
  const hlState = new Uint8Array(M.maxId + 1);
  for (const [id, v] of S.hl) if (id <= M.maxId) hlState[id] = v;
  const { W, ids, buf } = M;
  const border = borderFor(S.mode);
  const provB = new Uint32Array(pal.length), ctyB = new Uint32Array(pal.length);
  for (let i = 0; i < pal.length; i++) { provB[i] = shade(pal[i], 0.82); ctyB[i] = shade(pal[i], 0.35); }
  const selIdx = S.tag ? (M.tagOf.get(S.tag) ?? -1) : -1;
  const gold = rgba(255, 214, 90);
  const [rx0, ry0, rx1, ry1] = rect || [0, 0, W - 1, M.H - 1];
  for (let y = ry0; y <= ry1; y++) {
    const row = y * W;
    for (let x = rx0; x <= rx1; x++) {
      const i = row + x, id = ids[i];
      let c;
      const b = border[i];
      const st = hlState[id];
      if (st) {
        const hc = COL.k[st];
        c = ((x + y) >> 2) & 1 ? hc : mix(pal[id], hc, st >= 3 && st < 5 ? 0.4 : 0.55);
        if (b === 2) c = shade(c, 0.4); else if (b === 1) c = shade(c, 0.8);
      } else {
        c = b === 2 ? ctyB[id] : b === 1 ? provB[id] : pal[id];
        if (selIdx > 0 && M.owner[id] === selIdx) c = b === 2 ? gold : shade(c, 1.15);
      }
      buf[i] = c;
    }
  }
  if (rect) M.offCtx.putImageData(M.img, 0, 0, rx0, ry0, rx1 - rx0 + 1, ry1 - ry0 + 1);
  else M.offCtx.putImageData(M.img, 0, 0);
  draw();
}

// borders: 2 between groups (countries; in the map modes, regions, cultures or religions) and at the coast, 1 between
// provinces; computed once per kind of group
const borderCache = new Map();
function borderFor(mode) {
  const by = mode === "regions" ? "region" : mode === "culture" ? "culKey" : mode === "religion" ? "relKey" : mode === "goods" ? "good" : "owner";
  if (borderCache.has(by)) return borderCache.get(by);
  let grp = M.owner;
  if (by !== "owner") {
    const idx = new Map();
    grp = new Uint32Array(M.maxId + 1);
    for (const [id, p] of S.prov) { const k = p[by] || ""; if (!idx.has(k)) idx.set(k, idx.size + 1); grp[id] = k ? idx.get(k) : 0; }
  }
  const W = M.W, H = M.H, ids = M.ids, kind = M.kind;
  const border = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, a = ids[i];
      const r = x + 1 < W ? ids[i + 1] : a, d = y + 1 < H ? ids[i + W] : a;
      if (a !== r || a !== d) {
        const groupDiff = (a !== r && grp[a] !== grp[r]) || (a !== d && grp[a] !== grp[d]);
        const waterDiff = (kind[a] <= 2) !== (kind[r] <= 2) || (kind[a] <= 2) !== (kind[d] <= 2);
        border[i] = groupDiff || waterDiff ? 2 : (kind[a] <= 2 ? 0 : 1);
        if (border[i] === 2 && x + 1 < W && a !== r) border[i + 1] = Math.max(border[i + 1], 1);
      }
    }
  }
  borderCache.set(by, border);
  return border;
}

function draw() {
  const { ctx, canvas } = M;
  if (!ctx || !M.off) return;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#2a4f6e";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // the world wraps east–west: keep the offset within one map width and draw a copy wherever one shows; north and
  // south it stops at the map's edges (no empty sea past the poles once the map is as tall as the view)
  if (M.scale < canvas.height / dpr / M.H) M.scale = canvas.height / dpr / M.H;
  const vw = canvas.width / dpr, vh = canvas.height / dpr, mw = M.W * M.scale, mh = M.H * M.scale;
  M.x = ((M.x % mw) + mw) % mw - mw;
  M.y = mh >= vh ? Math.min(0, Math.max(vh - mh, M.y)) : (vh - mh) / 2;
  ctx.setTransform(M.scale * dpr, 0, 0, M.scale * dpr, M.x * dpr, M.y * dpr);
  ctx.imageSmoothingEnabled = M.scale < 1.5;
  for (let k = 0; k * mw + M.x < vw; k++) ctx.drawImage(M.off, k * M.W, 0);
  drawLabels(dpr);
}

let labelOrder = null, regionLabels = null;
// the screen offsets of the map's copies across the view (the world wraps east–west)
function copies(vw) { const out = []; for (let k = 0; k * M.W * M.scale + M.x < vw; k++) out.push(k * M.W * M.scale); return out; }
// the opening view: the map as tall as the view (no sea past the poles), centred on the countries with trees
function home(animate = true) {
  const v = viewSize();
  let sx = 0, n = 0;
  for (const [t, c] of Object.entries(S.countries)) if (c.lp && c.alive && listed(t)) { sx += c.lp[0] * c.lp[2]; n += c.lp[2]; }
  const cx = n ? sx / n : M.W / 2, s = minScale();
  moveTo(s, v.w / 2 - cx * s, (v.h - M.H * s) / 2, animate);
}
function drawLabels(dpr) {
  const { ctx } = M;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (S.mode === "culture" || S.mode === "religion" || S.mode === "blank") return;
  if (S.mode === "regions") return drawRegionLabels(dpr);
  // biggest countries first; a label that would overlap one already drawn is skipped
  if (!labelOrder) labelOrder = Object.entries(S.countries).filter(([, c]) => c.lp && c.alive).sort((a, b) => b[1].lp[2] - a[1].lp[2]);
  const boxes = [];
  const vw = M.canvas.width / dpr, vh = M.canvas.height / dpr;
  for (const [t, c] of labelOrder) for (const off of copies(vw)) {
    const own = listed(t);
    if (["trees", "releases", "size"].includes(S.mode) && (!own || !passes(t))) continue;
    const size = Math.sqrt(c.lp[2]) * 0.22 * M.scale;
    if (size < 10) continue;
    const fs = Math.min(size, 26);
    const sx = c.lp[0] * M.scale + M.x + off, sy = c.lp[1] * M.scale + M.y;
    if (sx < -100 || sy < -50 || sx > vw + 100 || sy > vh + 50) continue;
    ctx.font = `${own ? 600 : 400} ${fs}px "Iowan Old Style", Palatino, Georgia, serif`;
    const w = ctx.measureText(c.n).width, box = [sx - w / 2 - 2, sy - fs / 2, sx + w / 2 + 2, sy + fs / 2];
    if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    boxes.push(box);
    ctx.lineWidth = Math.max(2, fs / 6);
    ctx.strokeStyle = "rgba(10,8,6,.85)";
    ctx.fillStyle = t === S.tag ? "#ffe9a8" : own ? "#fff3cf" : "#e6dcc6";
    ctx.strokeText(c.n, sx, sy);
    ctx.fillText(c.n, sx, sy);
  }
}

function drawRegionLabels(dpr) {
  const { ctx } = M;
  if (!regionLabels) {
    const acc = new Map();
    for (const p of S.prov.values()) {
      if (p.kind !== "L" || !p.region) continue;
      const w = Math.max(1, (p.bb[2] - p.bb[0]) * (p.bb[3] - p.bb[1]));
      const a = acc.get(p.region) || [0, 0, 0];
      a[0] += p.c[0] * w; a[1] += p.c[1] * w; a[2] += w; acc.set(p.region, a);
    }
    regionLabels = [...acc.entries()].map(([k, a]) => [S.names[k] || k, a[0] / a[2], a[1] / a[2], a[2]]).sort((a, b) => b[3] - a[3]);
  }
  const boxes = [], vw = M.canvas.width / dpr, vh = M.canvas.height / dpr;
  for (const [n, x, y, w] of regionLabels) for (const off of copies(vw)) {
    const fs = Math.min(22, Math.sqrt(w) * 0.085 * M.scale);
    if (fs < 8) continue;
    const sx = x * M.scale + M.x + off, sy = y * M.scale + M.y;
    if (sx < -100 || sy < -50 || sx > vw + 100 || sy > vh + 50) continue;
    ctx.font = `600 ${fs}px "Iowan Old Style", Palatino, Georgia, serif`;
    const tw = ctx.measureText(n).width, box = [sx - tw / 2 - 2, sy - fs / 2, sx + tw / 2 + 2, sy + fs / 2];
    if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    boxes.push(box);
    ctx.lineWidth = Math.max(2, fs / 6); ctx.strokeStyle = "rgba(10,8,6,.8)"; ctx.fillStyle = "#fff3cf";
    ctx.strokeText(n, sx, sy); ctx.fillText(n, sx, sy);
  }
}

// the furthest out the map zooms: as tall as its pane (no sea past the poles)
const minScale = () => viewSize().h / M.H;
function viewSize() { const r = M.canvas.getBoundingClientRect(); return { w: Math.max(100, r.width), h: Math.max(100, r.height) }; }

function fit(x0, y0, x1, y1, animate = true, maxScale = 3) {
  const v = viewSize();
  const pad = Math.min(60, v.w / 8);
  const s = Math.max(minScale(), Math.min(maxScale, Math.min((v.w - pad * 2) / Math.max(20, x1 - x0), (v.h - pad * 2) / Math.max(20, y1 - y0))));
  moveTo(s, v.w / 2 - ((x0 + x1) / 2) * s, v.h / 2 - ((y0 + y1) / 2) * s, animate);
}

function moveTo(s, tx, ty, animate = true) {
  const v = viewSize(), cur = (v.w / 2 - M.x) / M.scale, want = (v.w / 2 - tx) / s;  // map x at the view's centre
  tx -= Math.round((cur - want) / M.W) * M.W * s;
  if (!animate) { M.scale = s; M.x = tx; M.y = ty; draw(); return; }
  const from = { s: M.scale, x: M.x, y: M.y }, t0 = performance.now(), dur = 450;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    M.scale = from.s + (s - from.s) * e; M.x = from.x + (tx - from.x) * e; M.y = from.y + (ty - from.y) * e;
    draw();
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function bboxOf(ids) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, n = 0;
  for (const id of ids) {
    const p = S.prov.get(id);
    if (!p) continue;
    x0 = Math.min(x0, p.bb[0]); y0 = Math.min(y0, p.bb[1]); x1 = Math.max(x1, p.bb[2]); y1 = Math.max(y1, p.bb[3]); n++;
  }
  return n ? [x0, y0, x1, y1] : null;
}
// bring provinces into view at the current zoom: pan only, and only when they're out of view
function panTo(ids) {
  const b = bboxOf(ids);
  if (!b) return;
  const v = viewSize();
  const mw = M.W * M.scale, bx = ((b[0] + b[2]) / 2) * M.scale + M.x;
  const cx = bx + Math.round((v.w / 2 - bx) / mw) * mw, cy = ((b[1] + b[3]) / 2) * M.scale + M.y;  // its nearest copy
  const m = 40;
  if (cx > m && cx < v.w - m && cy > m && cy < v.h - m) return;
  const tx = M.x + (v.w / 2 - cx), ty = M.y + (v.h / 2 - cy);
  const from = { x: M.x, y: M.y }, t0 = performance.now(), dur = 400;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    M.x = from.x + (tx - from.x) * e; M.y = from.y + (ty - from.y) * e;
    draw();
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// centre provinces in the view at the current zoom; fully zoomed out (the map exactly as tall as the view, so it
// can't move up or down) zoom in a step first, so they can be centred
function centreOn(ids) {
  const b = bboxOf(ids);
  if (!b) return;
  const v = viewSize(), s = Math.max(M.scale, minScale() * 1.8);
  moveTo(s, v.w / 2 - ((b[0] + b[2]) / 2) * s, v.h / 2 - ((b[1] + b[3]) / 2) * s);
}
function fitProvinces(ids, maxScale) { const b = bboxOf(ids); if (b) fit(...b, true, maxScale); }
// only move the map when the provinces are mostly out of view
function revealProvinces(ids) {
  const b = bboxOf(ids);
  if (!b) return;
  const v = viewSize();
  const mw = M.W * M.scale, near = Math.round((v.w / 2 - ((b[0] + b[2]) / 2) * M.scale - M.x) / mw) * mw;  // nearest copy
  const sx0 = b[0] * M.scale + M.x + near, sy0 = b[1] * M.scale + M.y, sx1 = b[2] * M.scale + M.x + near, sy1 = b[3] * M.scale + M.y;
  const visW = Math.max(0, Math.min(sx1, v.w) - Math.max(sx0, 0)), visH = Math.max(0, Math.min(sy1, v.h) - Math.max(sy0, 0));
  const area = Math.max(1, (sx1 - sx0) * (sy1 - sy0));
  if ((visW * visH) / area < 0.6) fit(...b);
}

function idAt(clientX, clientY) {
  const r = M.canvas.getBoundingClientRect();
  let mx = Math.floor((clientX - r.left - M.x) / M.scale), my = Math.floor((clientY - r.top - M.y) / M.scale);
  if (my < 0 || my >= M.H) return 0;
  mx = ((mx % M.W) + M.W) % M.W;
  return M.ids[my * M.W + mx];
}

function setupMap() {
  const canvas = (M.canvas = $("#map"));
  M.ctx = canvas.getContext("2d");
  const resize = () => {
    const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    canvas.width = r.width * dpr; canvas.height = r.height * dpr;
    draw();
  };
  new ResizeObserver(resize).observe(canvas);
  let drag = null, moved = false;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, ox: M.x, oy: M.y }; moved = false; canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; canvas.classList.add("dragging"); }
      M.x = drag.ox + dx; M.y = drag.oy + dy; draw(); $("#map-tip").hidden = true; return;
    }
    hover(e);
  });
  canvas.addEventListener("pointerup", (e) => {
    canvas.classList.remove("dragging");
    if (drag && !moved) click(e);
    drag = null;
  });
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    $("#map-tip").hidden = true;
    const id = idAt(e.clientX, e.clientY), p = S.prov.get(id);
    if (!p || p.kind === "S" || p.kind === "K") { $("#provcard").hidden = true; return; }
    provinceCard(id, e);
  });
  canvas.addEventListener("pointerleave", () => { $("#map-tip").hidden = true; });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const f = Math.exp(-e.deltaY * 0.0015), ns = Math.min(24, Math.max(minScale(), M.scale * f));
    M.x = px - (px - M.x) * (ns / M.scale); M.y = py - (py - M.y) * (ns / M.scale); M.scale = ns; draw();
  }, { passive: false });
  const zoom = (f) => { const v = viewSize(); const ns = Math.min(24, Math.max(minScale(), M.scale * f));
    M.x = v.w / 2 - (v.w / 2 - M.x) * (ns / M.scale); M.y = v.h / 2 - (v.h / 2 - M.y) * (ns / M.scale); M.scale = ns; draw(); };
  $("#zoom-in").onclick = () => zoom(1.5);
  $("#zoom-out").onclick = () => zoom(1 / 1.5);
  $("#zoom-fit").onclick = () => home();
}

function hover(e) {
  const id = idAt(e.clientX, e.clientY);
  const tip = $("#map-tip");
  if (!$("#provcard").hidden) { tip.hidden = true; return; }
  const p = S.prov.get(id);
  if (!p || p.kind === "S" || p.kind === "K") { tip.hidden = true; return; }
  const c = p.owner ? S.countries[p.owner] : null;
  const own = p.owner && hasOwnTree(p.owner);
  const modeLine = S.mode === "culture" ? `<span class="hi">${esc(p.cul || "No culture")}</span> <span class="sub">${esc(S.names[p.cgroup] || "")}</span><br>`
    : S.mode === "religion" ? `<span class="hi">${esc(p.rel || "No religion")}</span> <span class="sub">${esc(S.religions[p.relKey]?.g ? S.names[S.religions[p.relKey].g] || S.religions[p.relKey].g.replace(/_/g, " ") : "")}</span><br>`
    : S.mode === "regions" ? `<span class="hi">${esc(S.names[p.region] || "")}</span> <span class="sub">${esc(S.names[p.superregion] || "")}</span><br>`
    : S.mode === "goods" && p.good ? `<span class="hi">${esc(p.good)}</span><br>`
    : S.mode === "dev" && p.dev ? `<span class="hi">${p.dev} development</span><br>`
    : S.mode === "releases" && c?.rl?.length ? `<span class="hi">${c.rl.slice().sort((a, b) => a[0] - b[0]).map(([i, k]) => esc(S.meta.releases[i]) + (k === "r" ? " <span class=\"sub\">(rework)</span>" : "")).join(" · ")}</span><br>` : "";
  const fp = S.footprint && S.fpIndex?.get(id);
  tip.innerHTML = `<b>${esc(p.name)}</b>${DEBUG ? ` <span class="sub">#${id}</span>` : ""}<br>` + modeLine +
    `<span class="sub">${esc([S.names[p.area], S.names[p.region]].filter(Boolean).join(", "))}</span><br>` +
    (c ? `${esc(c.n)} ${own ? `· <span class="hi">${countText(p.owner)} missions</span>` : c.s.length ? "· generic missions" : "· no missions"}` : p.kind === "W" ? "Wasteland" : "Uncolonized") +
    (fp ? `<div class="fp">${fp.slice(0, 8).map((x) => `<div><span class="sw ${x.kind}"></span>${fmt(stripCodes(x.t))} <span class="sub">${KIND_WORD[x.kind]}</span></div>`).join("")}${fp.length > 8 ? `<div class="sub">+${fp.length - 8} more</div>` : ""}</div>` :
      S.heat[id] ? `<br><span class="sub">Wanted by ${S.heat[id]} countr${S.heat[id] > 1 ? "ies" : "y"} · right-click for which</span>` : "");
  tip.hidden = false;
  const r = $("#map-wrap").getBoundingClientRect();
  tip.style.left = Math.max(4, Math.min(e.clientX - r.left + 16, r.width - tip.offsetWidth - 8)) + "px";
  const below = e.clientY - r.top + 16;
  tip.style.top = (below + tip.offsetHeight > r.height - 8 ? Math.max(4, e.clientY - r.top - tip.offsetHeight - 12) : below) + "px";
}

function click(e) {
  $("#provcard").hidden = true;
  const id = idAt(e.clientX, e.clientY);
  const p = S.prov.get(id);
  if (!p || !p.owner || !S.countries[p.owner]) return;
  if (p.owner !== S.tag) location.hash = `#${p.owner}`;
}

// ---------------------------------------------------------------------------------------------------------------
// province card (right click): who wants this province, and what for
function seriesOwners() {
  if (!S.seriesOwners) {
    S.seriesOwners = new Map();
    const add = (k, t) => { if (!S.seriesOwners.has(k)) S.seriesOwners.set(k, []); S.seriesOwners.get(k).push(t); };
    for (const [t, c] of Object.entries(S.countries)) {
      for (const k of ownBase(c)) add(k, t);
      for (const [k] of ownCont(c)) add(k, t);
    }
  }
  return S.seriesOwners;
}
async function namedBy() {
  if (!S.namedBy) [S.namedBy, S.search] = await Promise.all([json("data/named_by.json"), S.search || json("data/search.json")]);
  return S.namedBy;
}

// a series no country has a tree with: generic, or only possible (and for whom)
function seriesLabel(k) {
  if (S.series[k]?.generic) return "Generic missions";
  if (!S.maybeOwners) {
    S.maybeOwners = new Map();
    for (const [t, c] of Object.entries(S.countries)) for (const x of c.m) { if (!S.maybeOwners.has(x)) S.maybeOwners.set(x, []); S.maybeOwners.get(x).push(t); }
  }
  const m = S.maybeOwners.get(k) || [];
  if (m.length === 1) return `Maybe ${S.countries[m[0]]?.n || m[0]}`;
  if (m.length) return `Possible for ${m.length} countries`;
  return "No country at the start";
}

async function provinceCard(id, e) {
  // name; where; the owner (a chip, always); how many missions want to own it, claim it, build it up, mention it
  // (each mission once); how many countries want it (as the Ambitions map counts: own or claim, their own trees);
  // then every country with a mission naming it, each with its missions in full (a tree several countries share is
  // under each of them), and the trees nobody has at the start after them
  const p = S.prov.get(id);
  const card = $("#provcard");
  const nb = (await namedBy())[id] || [];
  const owners = seriesOwners();
  const groups = new Map();
  const per = [0, 0, 0, 0];
  for (const [i, rank] of nb) {
    const [s, k, t] = S.search[i];
    per[rank]++;
    const os = owners.get(s) || [];
    for (const g of os.length ? os : [`~${s}`]) {
      if (!groups.has(g)) groups.set(g, { tag: os.length ? g : null, items: [], label: os.length ? null : seriesLabel(s) });
      groups.get(g).items.push({ s, k, t, kind: KINDS[rank] });
    }
  }
  for (const g of groups.values()) g.items.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const wanting = [...groups.values()].filter((g) => g.tag && g.items.some((x) => x.kind === "hold" || x.kind === "claim")).length;
  const c = p.owner ? S.countries[p.owner] : null;
  const n = (k, one, many, what) => h("div", { class: "pc-n" }, h("span", { class: `sw ${k}` }),
    `${per[KINDS.indexOf(k)] || "No"} mission${per[KINDS.indexOf(k)] === 1 ? ` ${one}` : `s ${many}`} ${what}`);
  card.innerHTML = "";
  add(card,
    h("div", { class: "pc-h" },
      h("div", {}, h("h3", {}, p.name),
        h("div", { class: "sub" }, [S.names[p.area], S.names[p.region], S.names[p.superregion]].filter(Boolean).join(" · "))),
      h("button", { class: "xbtn sm", title: "Close (Esc)", "aria-label": "Close", onclick: () => (card.hidden = true) }, "✕")),
    h("div", { class: "pc-own" }, c ? countryChip(p.owner) : h("span", { class: "sub" }, p.kind === "W" ? "Wasteland" : "Uncolonized")),
    h("div", { class: "pc-counts" },
      n("hold", "wants", "want", "to own it"), n("claim", "claims", "claim", "it"),
      per[2] ? n("improve", "builds", "build", "it up") : null, n("mention", "mentions", "mention", "it"),
      h("div", { class: "sub" }, wanting ? `Wanted by ${wanting} countr${wanting === 1 ? "y" : "ies"}, to own or claim` : "Wanted by no country")),
    // by country name; trees nobody has at the start after them
    ...[...groups.values()].sort((a, b) => !a.tag - !b.tag || (a.tag ? (S.countries[a.tag]?.n || a.tag).localeCompare(S.countries[b.tag]?.n || b.tag) : a.label.localeCompare(b.label)))
      .map((g) => h("div", { class: "grp" + (g.tag && g.tag === S.tag ? " cur" : "") },
      h("div", { class: "grp-h" + (g.tag ? " go" : ""), onclick: () => g.tag && (location.hash = `#${g.tag}`) },
        g.tag ? flagImg(g.tag) : null, g.tag ? S.countries[g.tag]?.n || g.tag : g.label),
      ...g.items.map((it) => h("div", { class: "m" + (g.tag ? " go" : ""), title: KIND_TIP[it.kind], onclick: () => g.tag && (location.hash = `#${g.tag}/${it.k}`) },
        h("span", { class: `sw ${it.kind}` }), h("span", { html: fmt(it.t) }), h("span", { class: "kw" }, KIND_WORD[it.kind]))))),
  );
  card.hidden = false;
  card.scrollTop = 0;
  const cur = $(".grp.cur", card);  // the open country's missions, in the middle of the list
  if (cur) card.scrollTop = cur.offsetTop - card.clientHeight / 2 + Math.min(cur.offsetHeight, card.clientHeight) / 2;
  const r = $("#map-wrap").getBoundingClientRect();
  card.style.left = Math.max(8, Math.min(e.clientX - r.left + 12, r.width - 350)) + "px";
  card.style.top = Math.max(8, Math.min(e.clientY - r.top - 20, r.height - card.offsetHeight - 8)) + "px";
  pulse([id], true); setTimeout(() => pulse([id], false), 700);
}

// ---------------------------------------------------------------------------------------------------------------
// the sidebar: continents → subcontinents → countries, narrowed by the filters (what kind of country, its culture)
const KIND_CHIPS = [["start", "At start", "On the map at the start"], ["form", "Formable", "A country can change into it"],
  ["made", "Released", "Released or created by another country"],
  ["adv", "Adventurer", "Anbennar's adventurers: bands that spawn, or start, in contested lands"],
  ["spawn", "Spawned", "Founded by an event on a province: adventurers that set out, and Aelantir's colonial ventures"],
  ["into", "Can form", "Can change into another country (a formable)"],
  ["project", "Magic project", "Has a unique magic project (from the start or later)"],
  ["spells", "Spell list", "Has a spell list of its own: Magical Traditions (from the start or later)"],
  ["disaster", "Disasters", "Can face a disaster of its own, beyond everyone's (civil war, estate coups…)"]];
function kindsOf(c) {
  return [c.alive && "start", c.form && "form", c.made && "made", c.adv && !c.adv.colony && "adv", c.adv && !c.alive && "spawn",
    c.into?.length && "into", ...magicKinds(c), c.ds?.length && "disaster"].filter(Boolean);
}
// the selects: what each narrows by, a country's values for it, and each value's name. Release: the community
// missions site's releases (build: meta.releases), a country's being those that brought or reworked its tree
const SELECTS = [
  { k: "cg", all: "All cultures", aria: "Culture group", of: (c) => (c.cg ? [c.cg] : []), name: (g) => S.names[g] || g,
    order: (a, b) => (S.names[a] || a).localeCompare(S.names[b] || b) },
  { k: "rl", all: "All releases", aria: "Release", of: (c) => (c.rl || []).map(([i]) => S.meta.releases?.[i]).filter(Boolean),
    name: (r) => r, order: (a, b) => S.meta.releases.indexOf(a) - S.meta.releases.indexOf(b), when: () => !!S.meta?.releases?.length },
];
function filtering() { return S.filt.kinds.size > 0 || SELECTS.some((x) => !!S.filt[x.k]); }
function passes(t, skip = "") {
  const c = S.countries[t], f = S.filt;
  if (!c) return false;
  if (skip === "all") return true;
  if (skip !== "kinds" && f.kinds.size) {  // every chip on: each narrows further
    const ks = kindsOf(c);
    for (const k of f.kinds) if (!ks.includes(k)) return false;
  }
  for (const x of SELECTS) if (skip !== x.k && f[x.k] && !x.of(c).includes(f[x.k])) return false;
  return true;
}
function filterKey() { return [...S.filt.kinds].sort().join(",") + "|" + SELECTS.map((x) => S.filt[x.k]).join("|"); }

function setupFilters() {
  const btn = $("#filter-btn"), box = $("#filters");
  if (S.filt.kinds.delete("magic")) S.filt.kinds.add("project").add("spells");  // (one chip before: both now)
  for (const k of [...S.filt.kinds]) if (!KIND_CHIPS.some(([x]) => x === k)) S.filt.kinds.delete(k);
  btn.onclick = () => { box.hidden = !box.hidden; btn.setAttribute("aria-expanded", String(!box.hidden)); };
  const sels = $("#f-sels");
  for (const x of SELECTS) {
    if (x.when && !x.when()) { S.filt[x.k] = ""; continue; }
    sels.append(h("span", { class: "selw" },
      h("select", { id: `f-${x.k}`, class: "select", "aria-label": x.aria, onchange: (e) => { S.filt[x.k] = e.target.value; filtersChanged(); } }),
      h("button", { id: `f-${x.k}-x`, class: "sel-x", title: x.all, "aria-label": `Clear: ${x.all.toLowerCase()}`, hidden: true,
        onclick: () => { S.filt[x.k] = ""; filtersChanged(); } }, "✕")));
  }
  filterControls();
}
function filtersChanged() {
  store.set("filt", { kinds: [...S.filt.kinds], cg: S.filt.cg, rl: S.filt.rl });
  filterControls();
  buildBrowse();
  if (S.tag) revealInBrowse(S.tag, false);
  $("#search").dispatchEvent(new Event("input"));
  labelOrder = null;
  render(true);
  legend();
}
function filterControls() {
  // each control counts what it would show, given the other filters (faceted counts)
  const own = Object.keys(S.countries).filter((t) => listed(t));
  const chips = $("#f-kinds");
  chips.innerHTML = "";
  // a chip's count: what it would show added to the chips on (each narrows), with the selects; its width: as many
  // digits as its count with no filter at all (the most it can be), so chips never move as counts change
  const count = (want, skip) => Object.keys(S.countries).filter((t) => listed(t, want) && passes(t, skip)
    && [...want].every((x) => kindsOf(S.countries[t]).includes(x))).length;
  S.chipMax ||= Object.fromEntries(KIND_CHIPS.map(([k]) => [k, count(new Set([k]), "all")]));
  for (const [k, label, tip] of KIND_CHIPS) {
    const n = count(new Set([...S.filt.kinds, k]), "kinds");
    const on = S.filt.kinds.has(k);
    chips.append(h("button", { class: "tog" + (!on && !n ? " none" : ""), "aria-pressed": String(on), title: tip,
      onclick: () => { on ? S.filt.kinds.delete(k) : S.filt.kinds.add(k); filtersChanged(); } }, label,
      h("span", { class: "n" }, h("span", {}, n), h("span", { class: "ghost", "aria-hidden": "true" }, S.chipMax[k]))));
  }
  for (const x of SELECTS) {
    const sel = $(`#f-${x.k}`);
    if (!sel) continue;
    const counts = new Map();
    for (const t of own) if (passes(t, x.k)) for (const v of x.of(S.countries[t])) counts.set(v, (counts.get(v) || 0) + 1);
    const cur = S.filt[x.k];
    sel.innerHTML = "";
    sel.append(h("option", { value: "" }, x.all));
    // (the chosen one without its count: the closed select has little room, and the list says how many)
    for (const [v, n] of [...counts.entries()].sort((a, b) => x.order(a[0], b[0]))) sel.append(h("option", { value: v }, v === cur ? x.name(v) : `${x.name(v)} (${n})`));
    if (cur && !counts.has(cur)) sel.append(h("option", { value: cur }, x.name(cur)));
    sel.value = cur;
    sel.classList.toggle("on", !!cur);
    sel.title = cur ? x.name(cur) : x.all;
    $(`#f-${x.k}-x`).hidden = !cur;
  }
  // the button lights up while filters are on (no count: its width never changes)
  const on = [...[...S.filt.kinds].map((k) => KIND_CHIPS.find((x) => x[0] === k)?.[1]), ...SELECTS.filter((x) => S.filt[x.k]).map((x) => x.name(S.filt[x.k]))];
  $("#filter-btn").classList.toggle("on", on.length > 0);
  $("#filter-btn").title = on.length ? `Filters on: ${on.join(", ")}` : "Narrow the list, the search and the Missions map by kind of country, culture and release";
}

function buildBrowse() {
  const box = $("#browse");
  box.innerHTML = "";
  const all = Object.entries(S.countries).filter(([t]) => listed(t));
  const entries = all.filter(([t]) => passes(t));
  if (filtering()) {
    box.append(h("div", { class: "fsum" }, `${entries.length} of ${all.length} countries shown`,
      h("button", { class: "link", onclick: () => { S.filt.kinds.clear(); for (const x of SELECTS) S.filt[x.k] = ""; filtersChanged(); } }, "Clear filters")));
  }
  const openAll = filtering() && entries.length <= 40;
  // (the full name on the name and its note, which may be cut short; the number has its own tip)
  const row = (t, c, why) => h("div", { class: "cr" + (c.alive ? "" : " later"), "data-tag": t, onclick: () => (location.hash = `#${t}`) },
    flagImg(t), h("span", { class: "nm", title: `${c.n}${DEBUG ? ` (${t})` : ""}${why ? " · " + why : ""}` }, c.n),
    why ? h("span", { class: "why", title: why }, why) : null, h("span", { class: "n", "data-tip": countTip(t) }, countText(t)));
  const group = (label, n, kids, cls = "") => {
    const g = h("div", { class: "grp " + cls + (openAll ? " open" : "") },
      h("div", { class: "gh", onclick: () => g.classList.toggle("open") }, h("span", { class: "car" }, "▶"), label,
        h("span", { class: "n", "data-tip": `${n} ${n === 1 ? "country" : "countries"} in ${label}${filtering() ? ", with the filters on" : ""}` }, n)),
      h("div", { class: "gb" }, kids));
    return g;
  };
  const byMissions = (a, b) => shownCount(b[0]) - shownCount(a[0]) || a[1].n.localeCompare(b[1].n);
  const conts = new Map();
  for (const [t, c] of entries) {
    const [cont, sup] = c.geo || [];
    const ck = cont || "~", sk = sup || (cont ? "" : "~");
    if (!conts.has(ck)) conts.set(ck, new Map());
    const subs = conts.get(ck);
    if (!subs.has(sk)) subs.set(sk, []);
    subs.get(sk).push([t, c]);
  }
  const nameOf = (k) => k === "~" ? "Elsewhere" : S.names[k] || k.replace(/_/g, " ");
  // with a release chosen, a tree it reworked (rather than brought) says so
  const ri = S.filt.rl ? S.meta.releases?.indexOf(S.filt.rl) : -1;
  const why = (t, c) => [ri >= 0 && c.rl?.some(([i, k]) => i === ri && k === "r") ? "reworked" : "", laterText(t, c)].filter(Boolean).join(" · ");
  const rows = (list) => list.sort(byMissions).map(([t, c]) => row(t, c, why(t, c)));
  const contList = [...conts.entries()].map(([ck, subs]) => [ck, subs, [...subs.values()].reduce((a, l) => a + l.length, 0)])
    .sort((a, b) => (a[0] === "~") - (b[0] === "~") || b[2] - a[2]);
  for (const [ck, subs, n] of contList) {
    // countries spanning a continent (no one subcontinent) sit directly under it, after its subcontinents
    const direct = rows(subs.get("") || []);
    const named = [...subs.entries()].filter(([sk]) => sk !== "");
    const subGroups = named.sort((a, b) => (a[0] === "~") - (b[0] === "~") || b[1].length - a[1].length)
      .map(([sk, list]) => group(nameOf(sk), list.length, rows(list)));
    box.append(group(nameOf(ck), n, named.length === 1 && !direct.length ? rows([...subs.values()][0]) : [...subGroups, ...direct], "top-level"));
  }
  if (!entries.length) box.append(h("div", { class: "fsum empty" }, "No country matches these filters."));
}

// a country not on the map at the start: how it gets there, in a few words
function laterText(t, c) {
  if (c.alive) return "";
  if (c.adv?.where?.length) return `spawns in ${S.names[c.adv.where[0]] || c.adv.where[0]}`;
  // the panel's first route and its first country (build.py: countries[t].from)
  const [rel, by, , n = 1] = c.from || [];
  const who = n > 1 ? `${n} countries` : by ? S.countries[by]?.n || by : "";
  if (rel === "becomes") return `from ${who}`;
  if (rel === "creates") return `released by ${who}`;
  return c.form ? "formable" : c.made ? "released" : "not at start";
}

function revealInBrowse(tag, scroll = true) {
  $$("#browse .cr.sel").forEach((e) => e.classList.remove("sel"));
  const el = $$(`#browse .cr[data-tag="${tag}"]`)[0];
  if (!el) return;
  el.classList.add("sel");
  for (let g = el.closest(".grp"); g; g = g.parentElement.closest(".grp")) g.classList.add("open");
  if (scroll) el.scrollIntoView({ block: "nearest" });
}

// ---------------------------------------------------------------------------------------------------------------
// the tree: the game's mission view. A 104 x 152 slot per mission, columns by slot, rows by position.
const CW = 104, CH = 152;
const TOP = () => (DEBUG ? 18 : 8) + (S.phases.length ? 38 : 0);  // room for the "Unlocked missions" pill

async function loadSeries(keys) {
  return Promise.all(keys.map(async (k) => {
    if (!S.cache.has(k)) S.cache.set(k, json(`data/series/${fileKey(k)}.json`).catch(() => null));
    return S.cache.get(k);
  }));
}

async function openCountry(tag, missionKey = null) {
  const c = S.countries[tag];
  if (!c) return;
  const sameCountry = S.tag === tag;
  S.tag = tag;
  if (!sameCountry) { S.phaseOn = new Map(); S.phaseMenu = false; closeWin("mission"); }
  if (missionKey) setTab("tree");
  $("#panel").hidden = false; $("#split-panel").hidden = false;
  $("#flag").onerror = () => { $("#flag").style.visibility = "hidden"; };
  if (c.nf) { $("#flag").removeAttribute("src"); $("#flag").style.visibility = "hidden"; }
  else { $("#flag").src = `flags/${tag}.png`; $("#flag").style.visibility = "visible"; }
  $("#country-name").textContent = c.n;
  const base = ownBase(c), cont = c.cn.filter(([k]) => !S.series[k]?.generic || DEBUG);
  const generic = c.s.filter((k) => S.series[k]?.generic);
  const showGeneric = (DEBUG && $("#show-generic").checked) || (base.length === 0 && cont.length === 0);
  const showMaybe = DEBUG && $("#show-maybe").checked;
  const keys = [...base, ...(showGeneric ? generic : []), ...cont.map((x) => x[0]), ...(showMaybe ? c.m : [])];
  const nm = listed(tag) && shownCount(tag) ? countText(tag) : "";  // the same count as the sidebar and the map
  $("#country-sub").innerHTML = [esc(DEBUG ? tag : ""), esc(c.cul), esc(c.rel), esc(c.gov),
    `<b>${nm ? `${nm} missions` : "generic missions only"}</b>`].filter(Boolean).join(" · ");
  const data = (await loadSeries([...new Set(keys)])).filter(Boolean);
  if (S.tag !== tag) return;
  const byK = new Map(data.map((d) => [d.k, d]));
  const contOf = new Map(cont.map(([k, l, via]) => [k, { l, via }]));
  S.all = data.map((d) => ({ ...d, cont: contOf.get(d.k) || null, maybe: showMaybe && c.m.includes(d.k) && !c.s.includes(d.k) && !contOf.has(d.k) }));
  // phases: the continuations, grouped by what unlocks them
  const ph = new Map();
  for (const [k, l, via] of cont) { if (!byK.has(k)) continue; if (!ph.has(l)) ph.set(l, { l, via, keys: [] }); ph.get(l).keys.push(k); }
  S.phases = [...ph.values()];
  if (!S.phaseOn.size) defaultPhases();
  if (missionKey) { const ph2 = S.phases.find((p) => p.keys.some((k) => byK.get(k)?.missions.some((m) => m.k === missionKey))); if (ph2 && !S.phaseOn.get(ph2.l)) togglePhase(ph2.l, true, false); }
  applyPhases();
  countryInfo(tag);
  magicInfo(tag);
  disastersInfo(tag);
  relationsInfo(tag);
  settleTab();
  originSummary(tag);
  revealInBrowse(tag);
  if (!sameCountry) {
    if (!S.footprint) clearHL();
    // the zoom stays as it is; the map only pans when the country is out of view
    panTo(countryPlace(tag));
  }
  labelOrder = null;
  render(true);
  if (missionKey) showMission(missionKey);
  else closeDetail(false);
}

// which series a set of phases shows: the start's, minus those a phase replaces (same slot, same rows)
function occupancy(list) {
  const occ = new Map();
  for (const s of list) for (const m of s.missions) occ.set(`${s.slot || 1}:${m.pos}`, s.k);
  return occ;
}
function collides(s, occ) { return s.missions.some((m) => occ.has(`${s.slot || 1}:${m.pos}`)); }
function defaultPhases() {
  // later missions are spoilers: hidden until asked for. A tree that is nothing but later parts (a formable whose
  // missions all come with forming it) shows those that fit together, or it would be empty
  const start = S.all.filter((s) => !s.cont && !s.generic);
  const occ = occupancy(S.all.filter((s) => !s.cont));
  for (const p of S.phases) {
    const ss = S.all.filter((s) => p.keys.includes(s.k));
    const fits = !start.length && !ss.some((s) => collides(s, occ));
    S.phaseOn.set(p.l, fits);
    if (fits) for (const [k, v] of occupancy(ss)) occ.set(k, v);
  }
}
function setPhases(on) {
  // all on: each in turn, a later one winning where two replace each other. When that changes nothing (they're
  // already as on as they can be), the second click turns them all off
  const before = S.phases.map((p) => !!S.phaseOn.get(p.l));
  if (on) for (const p of S.phases) togglePhase(p.l, true, false);
  if (!on || S.phases.every((p, i) => !!S.phaseOn.get(p.l) === before[i])) for (const p of S.phases) S.phaseOn.set(p.l, false);
  applyPhases();
  if (S.mission && !S.byKey.has(S.mission)) location.hash = `#${S.tag}`;
}
function togglePhase(l, on, relayout = true) {
  S.phaseOn.set(l, on);
  if (on) {  // a phase switched on turns off the phases it collides with
    const mine = S.all.filter((s) => S.phases.find((p) => p.l === l)?.keys.includes(s.k));
    const occ = occupancy(mine);
    for (const p of S.phases) if (p.l !== l && S.phaseOn.get(p.l) && S.all.some((s) => p.keys.includes(s.k) && collides(s, occ))) S.phaseOn.set(p.l, false);
  }
  if (relayout) { applyPhases(); if (S.mission && !S.byKey.has(S.mission)) location.hash = `#${S.tag}`; else if (S.mission) markSel(S.mission); }
}
function applyPhases() {
  const on = S.phases.filter((p) => S.phaseOn.get(p.l)).flatMap((p) => p.keys);
  const phased = S.all.filter((s) => on.includes(s.k));
  const occ = occupancy(phased);
  S.shown = [...S.all.filter((s) => !s.cont && !collides(s, occ)), ...phased];
  layoutTree();
  phaseBar();
  if (S.footprint) setFootprint(true);
}
function phaseBar() {
  // the missions the tree unlocks later (a choice, a formed tag): spoilers, each revealed on demand
  const bar = $("#phases");
  const focused = $$(".trow", bar).indexOf(document.activeElement);
  const scrolled = $(".menu", bar)?.scrollTop || 0;  // (rebuilt on every toggle: kept where it was, not jumping)
  bar.innerHTML = "";
  bar.hidden = !S.phases.length;
  if (!S.phases.length) return;
  const startKeys = S.all.filter((s) => !s.cont);
  const nOn = S.phases.filter((p) => S.phaseOn.get(p.l)).length;
  add(bar, h("button", { class: "btn float" + (S.phaseMenu ? " on" : ""), "aria-expanded": String(S.phaseMenu), title: "Parts of the tree unlocked later in the game",
    onclick: (e) => { e.stopPropagation(); S.phaseMenu = !S.phaseMenu; phaseBar(); } },
    "Unlocked missions", h("span", { class: "n" }, nOn ? `${nOn} of ${S.phases.length}` : `${S.phases.length} hidden`), h("span", { class: "caret" })));
  if (!S.phaseMenu) return;
  const row = (checked, label, n, act, cls = "") => h("div", {
    class: "trow" + cls, role: "checkbox", tabindex: "0", "aria-checked": checked,
    onclick: (e) => { e.stopPropagation(); act(); },
    onkeydown: (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); act(); } },
  }, h("span", { class: "box" }), label, h("span", { class: "n" }, n));
  const rows = S.phases.map((p) => {
    const on = !!S.phaseOn.get(p.l);
    const mine = S.all.filter((s) => p.keys.includes(s.k));
    const n = mine.reduce((a, s) => a + s.missions.length, 0);
    const replaces = startKeys.some((s) => collides(s, occupancy(mine)));
    const el = row(String(on), h("span", { html: fmt(p.l) }), `${n} mission${n === 1 ? "" : "s"}${replaces ? " · swaps" : ""}`, () => togglePhase(p.l, !on));
    el.title = (replaces ? "Replaces part of the start's tree" : "") + (DEBUG ? "\n" + p.keys.join("\n") : "");
    el.addEventListener("mouseenter", () => glowSeries(p.keys, true));
    el.addEventListener("mouseleave", () => glowSeries(p.keys, false));
    return el;
  });
  const total = S.all.filter((s) => s.cont).reduce((a, s) => a + s.missions.length, 0);
  const all = S.phases.length > 1 ? row(nOn === 0 ? "false" : nOn === S.phases.length ? "true" : "mixed", "All unlocked missions", `${total} missions`,
    () => setPhases(nOn !== S.phases.length), " all") : null;
  if (all && nOn && nOn < S.phases.length) all.title = "Some unlocked missions replace each other, so not all can show at once";
  const menu = h("div", { class: "menu", role: "group", "aria-label": "Unlocked missions", onclick: (e) => e.stopPropagation() }, all, rows);
  add(bar, menu);
  menu.scrollTop = scrolled;
  if (focused >= 0) $$(".trow", bar)[focused]?.focus({ preventScroll: true });
}
function glowSeries(keys, on) { for (const [, v] of S.byKey) v.el.classList.toggle("chain", on && keys.includes(v.s.k)); }

const TABS = ["tree", "origins", "magic", "disasters", "relations"];
function setTab(t) {
  S.tab = t;
  store.set("tab", t);
  showTab(t);
}
function showTab(t) {
  for (const b of $$("#panel-tabs button")) b.setAttribute("aria-selected", String(b.dataset.tab === t));
  for (const x of TABS) $(`#tab-${x}`).hidden = x !== t;
}
// a tab with nothing for this country is greyed out, never gone; the preferred tab shows when it has something
function tabState(key, has, title) {
  const b = $(`#panel-tabs [data-tab="${key}"]`);
  b.setAttribute("aria-disabled", String(!has));  // (not `disabled`: a disabled button gets no pointer, so no tip)
  b.dataset.tip = title;
  b.title = "";
}
const tabOff = (b) => !b || b.getAttribute("aria-disabled") === "true";
function settleTab() { showTab(tabOff($(`#panel-tabs [data-tab="${S.tab}"]`)) ? "tree" : S.tab); }

// where a country is on the map: what it owns (its capital, if it's huge), else where it spawns, its capital, its region
function countryPlace(tag) {
  const c = S.countries[tag], ids = ownedBy(tag);
  const where = ids.length ? (ids.length > 400 ? [c.cap] : ids)
    : c.adv?.where?.length ? c.adv.where.flatMap((k) => S.areaProv.get(k) || [])
    : c.cap && S.prov.get(c.cap) ? [c.cap] : S.areaProv.get(c.geo?.[2] || c.geo?.[1]) || [];
  return where.filter(Boolean);
}

// one word under the name for a country not on the map at the start (the Origins tab, just below, says how)
// and, for a tree several countries share (the Orcs', the Xiaken), whose it also is
function originSummary(tag) {
  const c = S.countries[tag], el = $("#country-origin");
  const word = c.adv ? (c.adv.colony ? "Spawned" : "Adventurer") : c.alive ? "" : c.form ? "Formable" : c.made ? "Released" : "Not on the map at the start";
  const parts = word ? [h("span", {}, word)] : [];
  for (const [name, at, later] of c.shared || []) {
    const n = at.length + later.length;
    parts.push(h("span", {}, `Shares the ${name} tree with `,
      h("button", { class: "link", title: "Who else has it", onclick: () => openShared(tag, name, at, later) }, `${n} other${n === 1 ? "" : "s"}`)));
  }
  el.innerHTML = "";
  parts.forEach((p, i) => add(el, i ? h("span", { class: "sep" }, " · ") : null, p));
}
function openShared(tag, name, at, later) {
  const chips = (l) => h("div", { class: "chips" }, l.map((t) => countryChip(t)));
  openWin(`shared:${name}`, `The ${name} tree`, h("div", { class: "parch" },
    h("p", { class: "muted" }, `${S.countries[tag]?.n || tag} shares these missions with:`),
    at.length ? pRow("At the start", chips(at)) : null,
    later.length ? pRow("Later", chips(later)) : null), { kind: "Shared tree", w: 420, h: 320 });
}

// the Paths tab: how a country comes to be (Comes from) and what it leads to (Leads to), a sentence per way in or
// out, composed by the build (paths.py, data/paths.json) as tokens: words, country and place chips (a size down, in the
// text), event / decision / mission links; what a way needs is folded under its sentence.
// an event opens when it has a page (data/event_pages.json) or comes with the series it's named in; else it's text
const hasEvent = (id, s = null) => s?.events?.[id]?.raw !== undefined || !!S.evPages?.has(id);
const evRef = (id, n) => h("span", hasEvent(id) ? { class: "ref", tabindex: "0", title: DEBUG ? id : "Open the event", onclick: () => openEvent(id) } : { class: "what", title: DEBUG ? id : "" },
  n ? h("span", { html: fmt(stripCodes(n)) }) : h("i", {}, "an untitled event"));
const decRef = (key, n) => h("span", { class: "ref", tabindex: "0", title: DEBUG ? key : "Open the decision", onclick: () => openDecision(key), html: fmt(n || key) });
const misRef = (key, n, who) => who
  ? h("span", { class: "ref", tabindex: "0", title: `Open the mission in ${S.countries[who]?.n || who}'s tree`, onclick: () => (location.hash = `#${who}/${key}`), html: fmt(n) })
  : h("span", { class: "what", html: fmt(n) });
const provChip = (id) => S.prov.has(id) ? placeChip(S.prov.get(id).name, [id], 4)
  : h("span", { class: "what", title: DEBUG ? `#${id}` : "" }, "a province off the map");  // (a scope the mod keeps out of sight)
const scopeChip = (k) => placeChip(S.names[k] || k, S.areaProv.get(k) || []);
const placeOf = ([kind, key]) => (kind === "prov" ? provChip(key) : scopeChip(key));
function pathToken(t) {
  if (typeof t === "string") return t;
  if (t.c) return countryChip(t.c, t.o || null, t.tip || "");
  if (t.p !== undefined) return provChip(t.p);
  if (t.a) return scopeChip(t.a);
  if (t.e) return evRef(t.e, t.n);
  if (t.d) return decRef(t.d, t.n);
  if (t.m) return misRef(t.m, t.n, t.w);
  if (t.b !== undefined) return h("b", {}, t.b);
  return h("i", {}, t.i);
}
function pathFold(f) {
  return disclose(f.l, f.tree ? renderTree(f.tree, { s: {} }, "trigger")
    : h("div", { class: "path-all" }, f.rows.map((r) => h("div", {}, r.map(pathToken)))));
}
function pathLine(l) {
  return h("div", { class: "path-line" }, h("p", {}, l.w.map(pathToken)), (l.f || []).map(pathFold));
}
function countryInfo(tag) {
  const box = $("#country-info");
  box.innerHTML = "";
  const c = S.countries[tag], p = S.paths[tag] || {};
  for (const [title, lines] of [["Comes from", p.in], ["Leads to", p.out], ["Creates subjects", p.subj], ["Releases", p.rel]]) {
    if (lines?.length) box.append(h("div", { class: "o-sec" }, h("div", { class: "p-label" }, title), lines.map(pathLine)));
  }
  if (DEBUG) {  // a player hopping to an existing tag: only for checking
    const sw = (S.formables[tag] || []).filter((o) => o.rel === "switch");
    if (sw.length) box.append(h("div", { class: "o-sec" }, h("div", { class: "p-label" }, "Played from (debug)"), sw.map(originRow)));
  }
  const has = box.children.length > 0;
  tabState("origins", has, has ? "How it comes to be, and what it leads to"
    : c.alive ? "On the map at the start, and leads to nothing else" : "Not on the map at the start");
}

// ---------------------------------------------------------------------------------------------------------------
// the Magic tab (build: magic): its unique magic projects and spell lists. A project: what it is, then each level
// (what it needs, what it gives, the event it opens with, the ones along the way), then who has it. A spell list:
// how it comes, then each spell (school, level and mana, what it does; when it can be cast, its story folded)
async function magicInfo(tag) {
  // a card per project or spell list: first who gets it and how (a sentence composed by the build: magic.py's
  // `sentence`), then what it does in the mod's own words, then each level (what it needs, folded; the reward and
  // its choice, what the options share said once; the events along the way, folded), the conditions and the story
  // folded last. A spell list: the same sentence, then each spell.
  const c = S.countries[tag], box = $("#magic-info");
  box.innerHTML = "";
  const rows = c.mg || [];
  tabState("magic", !!rows.length, rows.length ? "Its unique magic: projects and spell lists" : "No unique magic");
  if (!rows.length) return;
  S.magic ||= json("data/magic.json").catch(() => ({ p: {}, l: {}, s: {} }));
  const all = await S.magic;
  if (S.tag !== tag) return;
  const ctx = { s: all.s || {} };
  const tree = (t, fold = 3) => renderTree(t, ctx, "effect", 0, fold);
  const cond = (t) => renderTree(t, ctx, "trigger", 0, 3);
  const ev = (e, t) => eventChip(e, t ?? all.s?.events?.[e]?.t);
  const said = (say) => say ? h("div", { class: "path-line mg-say" }, h("p", {}, say.w.map(pathToken)), (say.f || []).map(pathFold)) : null;
  const along = (lst, label) => lst?.length ? disclose(label(lst.length),
    h("div", { class: "mg-chips" }, lst.map(([pct, e]) => h("span", { class: "mg-at" }, pct != null ? h("span", { class: "dim" }, `${pct}%`) : null, ev(e))))) : null;
  for (const [kind, key, , , say] of rows) {
    if (kind === "p" && all.p?.[key]) add(box, projectCard(all.p[key], say));
    if (kind === "l" && all.l?.[key]) add(box, listCard(all.l[key], say));
  }

  function projectCard(p, say) {
    // the project: who gets it (the sentence), what it is (the mod's text), what it asks of every level and who can,
    // folded; then each level: what it gives first, then its needs and its events (in the order they come), folded
    const n = p.lv || 1;
    const levels = [];
    for (let i = 0; i < n; i++) {
      const gives = p.give?.[i] || [], gate = p.gate?.[i] || [];
      levels.push(h("div", { class: "mg-lv" },
        h("div", { class: "mg-lvn", title: n > 1 ? `Level ${i + 1} of ${n}` : "Its one level" }, n > 1 ? String(i + 1) : "✦"),
        h("div", { class: "mg-lvb" },
          gives.map((g) => give(g, gives.length > 1)),
          h("div", { class: "mg-more" },
            gate.length ? disclose("Needs", cond(gate)) : null,
            events(p.start?.[i], p.along?.[i], gives)))));
    }
    return h("div", { class: "o-sec mg" },
      h("div", { class: "p-label" }, h("span", { html: fmt(p.n) })),
      said(say),
      p.look ? h("div", { class: "mg-look", html: fmt(p.look) }) : null,
      h("div", { class: "mg-more" },
        p.all?.length ? disclose("Every level needs", cond(p.all)) : null,
        p.along_all?.length ? events(null, p.along_all, [], "Events at any level") : null,
        p.who?.length ? disclose("Who can", cond(p.who)) : null,
        p.d ? disclose("Story", h("div", { class: "d-desc", html: fmt(p.d) })) : null),
      p.each?.length ? h("div", { class: "mg-each" }, h("div", { class: "mg-lvt" }, "Every level gives"), p.each.map((g) => give(g, false))) : null,
      ...levels);
  }
  // what a level gives: its reward event's effects (the event named above them only when there are several)
  function give(g, named) {
    return h("div", { class: "mg-give" }, named ? ev(g.e, g.t) : null, g.c?.length ? tree(g.c, 2) : null);
  }
  // a level's events, in the order they come: as work begins, at points of progress, as it completes
  function events(start, along, gives, label = null) {
    const rows = [];
    if (start) rows.push(["When work begins", start]);
    for (const [pct, e] of along || []) rows.push([pct != null ? `At ${pct}% progress` : "Along the way", e]);
    for (const g of gives) rows.push(["When it completes", g.e]);
    if (!rows.length) return null;
    return disclose(label || `Its events (${rows.length})`, h("ol", { class: "mg-evs" },
      rows.map(([when, e]) => h("li", {}, h("span", { class: "dim" }, when), ev(e)))));
  }
  function listCard(l, say) {
    return h("div", { class: "o-sec mg" },
      h("div", { class: "p-label" }, h("span", { html: fmt(l.n) })),
      said(say),
      l.gain ? h("div", { class: "mg-look", html: fmt(l.gain) }) : null,
      h("div", { class: "mg-spells" }, l.spells.map((sp) => h("div", { class: "mg-spell" },
        h("div", { class: "mg-sph" }, h("b", { html: fmt(sp.n) }),
          h("span", { class: "mg-school" }, [cap(sp.school), sp.lv != null ? ` · level ${sp.lv}` : "", sp.mana ? ` · ${sp.mana} mana` : "", sp.war ? " · war magic" : ""].join(""))),
        sp.does?.length ? tree(sp.does) : sp.d ? h("div", { class: "d-desc", html: fmt(sp.d) }) : null,
        h("div", { class: "mg-more" },
          sp.needs?.length ? disclose("Needs", cond(sp.needs)) : null,
          sp.cast?.length ? disclose("Can be cast when", cond(sp.cast)) : null,
          sp.d && sp.does?.length ? disclose("Story", h("div", { class: "d-desc", html: fmt(sp.d) })) : null)))));
  }
}
// the Disasters tab (build: disasters.py): the disasters only it or a few countries can face, each a card (who, and
// the events it opens and closes with, as a sentence; then its story, what starts it, what builds it up, what it costs,
// how it ends and its events, folded); then those most countries can face, one line each, folded the same way
async function disastersInfo(tag) {
  // a card per disaster: its name, who can face it, and when it can happen (its conditions, a flag said as what sets
  // it: "After the event …"; composed by disasters.py); then folded: how it builds up, how it ends, what it costs,
  // its events, its story
  const c = S.countries[tag], box = $("#disasters-info");
  box.innerHTML = "";
  const rows = c.ds || [];
  S.disasters ||= json("data/disasters.json").catch(() => ({ dis: {}, s: {} }));
  const all = rows.length ? await S.disasters : { dis: {} };
  if (S.tag !== tag) return;
  tabState("disasters", rows.length > 0, rows.length ? "The disasters it can face, beyond everyone's (civil war, estate coups…)" : "No disasters of its own");
  if (!rows.length) return;
  const ctx = { s: all.s || {} };
  const cond = (t) => renderTree(t, ctx, "trigger", 0, 3);
  const ev = (e) => eventChip(e, all.s?.events?.[e]?.t);
  const say = (x) => x?.w?.length ? h("p", {}, x.w.map(pathToken)) : null;
  const prog = (d) => d.prog.some(([, t]) => t.length) ? h("div", { class: "dz-prog" }, d.prog.map(([f, t]) =>
    h("div", {}, h("span", { class: `num ${+f < 0 ? "good" : "bad"}` }, `${+f > 0 ? "+" : ""}${f}`), h("span", { class: "dim" }, " a month"),
      t.length ? [" while:", cond(t)] : null))) : null;
  const card = ([k, who]) => {
    const d = all.dis[k];
    if (!d) return null;
    const [up, end] = d.say || [];
    return h("div", { class: "dz" }, h("div", { class: "dz-n", html: fmt(d.n) }),
      h("div", { class: "path-line mg-say" }, h("p", {}, who.w.map(pathToken)), (who.f || []).map(pathFold)),
      d.standing ? h("p", { class: "dz-when" }, "It is in force from the start of the game.")
        : d.when?.length ? h("div", { class: "dz-when" }, h("div", { class: "dim" }, "It can happen when:"), cond(d.when)) : null,
      h("div", { class: "mg-more" },
        disclose("How it builds up", h("div", {}, say(up), prog(d))),
        disclose("How it ends", h("div", {}, say(end), d.end?.length ? cond(d.end) : null,
          d.stop?.length ? [h("div", { class: "dim" }, "Its progress stops building up when:"), cond(d.stop)] : null)),
        d.mod?.length ? disclose("While it lasts", renderTree(d.mod, ctx, "effect")) : null,
        d.monthly?.length || d.random?.length ? disclose("Its events", h("div", { class: "mg-chips" },
          d.monthly.map((e) => ev(e)), d.random.map(([pct, e]) => h("span", { class: "mg-at" }, h("span", { class: "dim" }, `${pct}% of months`), ev(e))))) : null,
        d.d ? disclose("Story", h("div", { class: "d-desc", html: fmt(d.d) })) : null));
  };
  box.append(h("div", { class: "o-sec" }, rows.map(card)));
}

// the Relations tab (build: relations.py): the countries its own missions deal with, then each mission that asks for
// or gives a relation (an alliance, a subject, a marriage, opinion, trust…), as a sentence, in the tree's order
function relationsInfo(tag) {
  const d = S.countries[tag].dip, box = $("#relations-info");
  box.innerHTML = "";
  tabState("relations", !!d, d ? "Whom its missions deal with: allies, subjects, rivals, wars…" : "Its missions ask for no relations");
  if (!d) return;
  // whom its missions name: ties (alliances, subjects, good opinion…), then hostilities (rivals, wars, spies…)
  const line = (lead, ts) => {
    if (!ts?.length) return null;
    const chips = (xs) => xs.flatMap((t, i) => [i ? (i === xs.length - 1 ? " and " : ", ") : "", pathToken({ c: t })]);
    if (ts.length <= 8) return h("div", { class: "path-line mg-say" }, h("p", {}, lead, chips(ts), "."));
    return h("div", { class: "path-line mg-say" }, h("p", {}, lead, chips(ts.slice(0, 1)), ` and ${ts.length - 1} other countries.`),
      pathFold({ l: `All ${ts.length}`, rows: [ts.flatMap((t, i) => [i ? ", " : "", { c: t }]).filter(Boolean)] }));
  };
  const w = d.who || {};
  box.append(h("div", { class: "o-sec" }, h("div", { class: "p-label" }, "Countries in its missions"),
    line("Ties with ", w["+"]), line("Against ", w["-"]), line("Also names ", w[""])));
  const rows = (ms) => ms.map(([, say]) => h("div", { class: "path-line rl-line" }, h("p", {}, say.w.map(pathToken)), (say.f || []).map(pathFold)));
  // its own missions as they are; each tree it continues (once formed, unlocked later) folded below them
  const own = d.sec.find(([label]) => !label), later = d.sec.filter(([label]) => label);
  box.append(h("div", { class: "o-sec" }, h("div", { class: "p-label" }, "Mission by mission"),
    h("p", { class: "dim rl-lead" }, own
      ? "What each of its missions asks of other countries, and what it gives them, from the top of its tree down."
      : "Its own tree asks nothing of other countries; the trees it can take on later do:"),
    own ? rows(own[1]) : null,
    later.map(([label, ms]) => disclose(`${label} · ${ms.length} mission${ms.length === 1 ? "" : "s"}`, rows(ms)))));
}

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : ""; }

const ORIGIN_KEY = { decision: "Decision", mission: "Mission", event: "Event", disaster: "Disaster" };
// one route: [what] · who can (countries at the start, then those formed later) · how (the events it goes through)
// · what it needs. The same pieces in every row, whatever kind of route it is.
function originRow(o) {
  const who = o.by || o.c[0]?.[0] || o.chain?.[0];  // a mission opens in its own country's tree
  const what = o.k === "event" ? eventChip(o.key, o.n)
    : o.k === "mission" && who ? h("span", { class: "ref", title: `Open the mission in ${S.countries[who]?.n || who}'s tree`, onclick: () => (location.hash = `#${who}/${o.key}`), html: fmt(o.n) })
    : h("span", { class: "what", title: DEBUG ? `${o.key} · ${o.file || ""}` : "", html: fmt(o.n) });
  const chip = ([t, n, sure]) => countryChip(t, o.req ? [n, o.req] : null,
    o.req ? `${S.countries[t]?.n || t} owns ${n} of the ${o.req} provinces it asks for` : sure ? `${S.countries[t]?.n || t} can at the start` : "");
  const nobody = !o.c.length && !o.chain?.length;
  // another country's mission (Kumarkand's, making Nanšalen into Harpylen): say whose
  const other = o.k === "mission" && o.by && !o.c.some(([t]) => t === o.by) && !o.chain?.includes(o.by);
  return pRow(ORIGIN_KEY[o.k] || o.k, what,
    other ? [h("span", { class: "dim" }, "of"), countryChip(o.by), h("span", { class: "dim" }, "for")] : null,
    o.as ? [h("span", { class: "dim" }, "after becoming"), countryChip(o.as)] : null,
    o.c.map(chip),
    // countries not on the map at the start that can, once formed or spawned
    o.chain?.length ? [h("span", { class: "dim", title: "Not on the map at the start: once formed (or spawned), they can" }, o.c.length ? "and later" : "only later"), o.chain.map((t) => countryChip(t))] : null,
    nobody ? h("span", { class: "dim" }, !o.open ? "no country at the start" : o.cond?.length ? "any country that meets it" : "any country it happens to") : null,
    o.when?.length ? disclose("When", renderTree(o.when, { s: {} }, "trigger"), true) : null,  // (what tells one decision's tags apart)
    o.via?.length ? [h("span", { class: "dim" }, "through"), o.via.map(([eid, n]) => eventChip(eid, n))] : null,
    o.cond?.length && (nobody || o.open) ? disclose("Who can", renderTree(o.cond, { s: {} }, "trigger")) : null,
    o.needs?.length ? disclose("Needs", renderTree(o.needs, { s: {} }, "trigger")) : null);
}

// the shared pieces: a labelled row on parchment, a disclosure, and the chips (one look per kind of thing)
function pRow(k, ...v) { return h("div", { class: "p-row" }, h("span", { class: "k" }, k), h("div", { class: "v" }, ...v)); }
function disclose(label, body, open = false) { return h("details", { class: "dis", open: open || null }, h("summary", {}, label), h("div", { class: "body" }, body)); }
function countryChip(t, owned = null, title = "", go = null) {
  const c = S.countries[t];
  return h("button", { class: "chip", title: title || c?.n || t, onclick: () => (location.hash = go || `#${t}`) },
    flagImg(t), h("span", {}, c?.n || t), owned ? h("span", { class: "badge" + (owned[0] ? " ok" : "") }, `${owned[0]}/${owned[1]}`) : null);
}
function eventChip(eid, title, s = null) {
  if (!hasEvent(eid, s)) return h("span", { class: "what", title: DEBUG ? eid : "" }, title ? h("span", { html: fmt(stripCodes(title)) }) : h("i", {}, "an untitled event"));
  return h("button", { class: "chip", title: "Open the event: its text, when it happens, who fires it, what it does", onclick: () => openEvent(eid, s) },
    h("span", { class: "g" }, "❡"), title ? h("span", { html: fmt(stripCodes(title)) }) : h("i", {}, "an untitled event"));
}
function placeChip(name, ids, maxScale) {
  return h("button", { class: "chip", title: "Show it on the map", onclick: () => fitProvinces(ids, maxScale),
    onmouseenter: () => pulse(ids, true), onmouseleave: () => pulse([], false) }, h("span", { class: "g place" }), h("span", {}, name));
}

function ownedBy(tag) {
  const out = [];
  for (const [id, p] of S.prov) if (p.owner === tag) out.push(id);
  return out;
}

function layoutTree() {
  tooltip(null);  // a tooltip whose mission is about to go would stay up
  const cells = $("#tree-cells"), arrowsBox = $("#tree-arrows"), tabs = $("#series-tabs");
  cells.innerHTML = ""; arrowsBox.innerHTML = ""; tabs.innerHTML = "";
  S.byKey = new Map();
  // columns: one per slot (1-5, as the game's grid), more lanes where series in a slot would overlap
  const slots = new Map();
  for (const s of S.shown) {
    const slot = Math.max(1, s.slot || 1);
    if (!slots.has(slot)) slots.set(slot, []);
    slots.get(slot).push(s);
  }
  const maxSlot = Math.max(5, ...slots.keys());
  const cols = [];
  for (let slot = 1; slot <= maxSlot; slot++) {
    const lanes = [];
    for (const s of slots.get(slot) || []) {
      const pos = new Set(s.missions.map((m) => m.pos));
      let lane = lanes.find((l) => ![...pos].some((p) => l.used.has(p)));
      if (!lane) { lane = { used: new Set(), series: [] }; lanes.push(lane); }
      pos.forEach((p) => lane.used.add(p));
      lane.series.push(s);
    }
    if (!lanes.length && slot <= 5) lanes.push({ used: new Set(), series: [] });
    lanes.forEach((l, i) => cols.push({ slot, lane: i, series: l.series }));
  }
  // rows from the first one used: a tree whose missions start lower down (Sunrise Empire's, below the later tree
  // it shares rows with) opens on them, not on empty rows
  const minPos = Math.min(...S.shown.flatMap((s) => s.missions.map((m) => m.pos)), Infinity);
  const skip = Number.isFinite(minPos) ? (minPos - 1) * CH : 0;
  const top = TOP(), rowTop = top - skip;
  let maxPos = 1;
  cols.forEach((col, ci) => {
    if (DEBUG && col.series.length) {
      const head = h("div", { class: "col-head", style: `left:${ci * CW}px;width:${CW}px;top:${top - 16}px` }, col.series.map((s) => s.k).join(" · "));
      head.title = col.series.map((s) => `${s.k} (${s.file})`).join("\n");
      cells.append(head);
    }
    for (const s of col.series) {
      for (const m of s.missions) {
        maxPos = Math.max(maxPos, m.pos);
        const x = ci * CW, y = rowTop + (m.pos - 1) * CH;
        const el = h("div", { class: "mission" + (s.maybe ? " maybe" : ""), style: `left:${x}px;top:${y}px`, "data-k": m.k }, ...missionFace(m, s));
        el.addEventListener("click", (e) => {
          location.hash = `#${S.tag}/${m.k}`;
          const tip = e.target.dataset.tip;
          if (tip) setTimeout(() => $(`.fwin[data-id="mission"] .d-sec[data-sec="${tip}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
        });
        el.addEventListener("mouseenter", () => hoverMission(m.k, true));
        el.addEventListener("mouseleave", () => hoverMission(m.k, false));
        for (const b of $$("[data-tip]", el)) {
          b.addEventListener("mouseenter", (e) => tooltip(e, m, s, b.dataset.tip));
          b.addEventListener("mouseleave", () => tooltip(null));
        }
        cells.append(el);
        S.byKey.set(m.k, { m, s, col: ci, el });
      }
    }
  });
  const W = Math.max(cols.length * CW, 5 * CW), H = rowTop + maxPos * CH;
  const tree = $("#tree");
  tree.style.width = W + "px"; tree.style.height = H + "px";
  drawArrows(arrowsBox, rowTop);
  // debug: the series, each switchable
  if (DEBUG) for (const s of S.shown) {
    const chip = h("button", { class: "tog sm" + (s.maybe ? " maybe" : ""), "aria-pressed": "true", title: `${s.file}${s.cont ? "\n" + s.cont.l : ""}` }, s.k, h("span", { class: "n" }, s.missions.length));
    chip.onclick = () => {
      const on = chip.getAttribute("aria-pressed") !== "true";
      chip.setAttribute("aria-pressed", String(on));
      for (const m of s.missions) S.byKey.get(m.k)?.el.classList.toggle("dim", !on);
    };
    tabs.append(chip);
  }
}

// requirement arrows from the game's pieces. In the game each mission slot is 104 x 152: the frame is 123 tall, the
// gap below it holds the arrows. Straight down: a vertical tile from the frame's bottom (x 46) and an arrow end into
// the slot below (x 38, y 141). Sideways: the line leaves the frame at x 60 (right) or x 4 (left, its stub at 37),
// runs across at y ~129-135 under the parent row, and turns down into the child's column at its left (x 15) or
// right (x 61) arrow end. A child further down gets a vertical run in the parent's column first.
function drawArrows(box, top) {
  const piece = (cls, x, y, w, hh, edge) => {
    const el = h("div", { class: `ar ${cls}`, style: `left:${x}px;top:${y}px` + (w ? `;width:${w}px` : "") + (hh ? `;height:${hh}px` : "") });
    el.dataset.e = edge;
    box.append(el);
  };
  for (const [k, { m, col }] of S.byKey) {
    for (const r of m.req) {
      const p = S.byKey.get(r);
      if (!p) continue;
      const pc = p.col, pr = p.m.pos, cc = col, cr = m.pos, edge = `${r}>${k}`;
      if (cr <= pr) continue;
      const X = (c) => c * CW, Y = (row) => top + (row - 1) * CH;
      const turn = Y(cr - 1);  // the gap just above the child
      if (pc === cc) {
        piece("v", X(pc) + 46, Y(pr) + 121, 0, turn + 141 - (Y(pr) + 121) + 2, edge);
        piece("end", X(pc) + 38, turn + 141, 0, 0, edge);
        continue;
      }
      const right = cc > pc;
      if (cr - 1 > pr) piece("v", X(pc) + (right ? 60 : 32), Y(pr) + 121, 0, turn + 124 - (Y(pr) + 121), edge);
      if (right) {
        piece("ro", X(pc) + 60, turn + 122, 0, 0, edge);
        for (let c = pc + 1; c < cc; c++) piece("h", X(c) - 6, turn + 127, 124, 0, edge);
        piece("ri", X(cc) - 5, turn + 127, 0, 0, edge);
        piece("end", X(cc) + 15, turn + 141, 0, 0, edge);
      } else {
        piece("lo", X(pc) + 4, turn + 122, 0, 0, edge);
        for (let c = pc - 1; c > cc; c--) piece("h", X(c) - 6, turn + 127, 124, 0, edge);
        piece("li", X(cc) + 69, turn + 125, 0, 0, edge);
        piece("end", X(cc) + 61, turn + 141, 0, 0, edge);
      }
    }
  }
}

function chain(k) {
  // every mission k depends on, and every mission depending on k
  const up = new Set(), down = new Set();
  const walkUp = (x) => { for (const r of S.byKey.get(x)?.m.req || []) if (!up.has(r)) { up.add(r); walkUp(r); } };
  const children = new Map();
  for (const [kk, v] of S.byKey) for (const r of v.m.req) { if (!children.has(r)) children.set(r, []); children.get(r).push(kk); }
  const walkDown = (x) => { for (const c of children.get(x) || []) if (!down.has(c)) { down.add(c); walkDown(c); } };
  walkUp(k); walkDown(k);
  return { up, down };
}

let hoverTimer = null;
function hoverMission(k, on) {
  const { up, down } = on ? chain(k) : { up: new Set(), down: new Set() };
  const all = new Set([...up, ...down, k]);
  for (const [kk, v] of S.byKey) v.el.classList.toggle("chain", on && all.has(kk) && kk !== k);
  const box = $("#tree-arrows");
  box.classList.toggle("hot-mode", on);
  for (const p of box.children) { const [a, b] = p.dataset.e.split(">"); p.classList.toggle("hot", on && all.has(a) && all.has(b)); }
  clearTimeout(hoverTimer);
  if (!S.mission && !S.footprint) {
    hoverTimer = setTimeout(() => {
      if (on) { const m = S.byKey.get(k)?.m; if (m) { setKinds(m.pk); render(); } }
      else { clearHL(); render(); }
    }, on ? 120 : 200);
  }
}

// a mission as the game draws it: icon, frame, the country's shield, the condition (?) and reward (medal) buttons
function missionFace(m, s) {
  return [m.icon ? h("img", { class: "icon", src: `icons/${m.icon}.png`, alt: "", loading: "lazy", onerror: (e) => e.target.classList.add("missing") }) : h("div", { class: "icon missing" }),
    h("div", { class: "frame" }),
    s.shield && !S.countries[S.tag]?.nf ? h("div", { class: "shield" }, h("img", { src: `flags/${S.tag}.png`, alt: "" })) : null,
    h("div", { class: "btn-trigger", "data-tip": "tr" }),
    h("div", { class: "btn-effect", "data-tip": "ef" }),
    h("div", { class: "t" }, h("span", { html: fmt(m.t) })),
    DEBUG ? h("div", { class: "key" }, m.k) : null];
}

// the condition (?) and reward (medal) buttons: their contents as a tooltip, as the game does
function tooltip(e, m, s, which) {
  const tip = $("#tooltip");
  if (!e) { tip.hidden = true; return; }
  const nodes = which === "tr" ? m.tr : m.ef;
  tip.innerHTML = "";
  tip.append(h("h4", {}, which === "tr" ? "Requirements" : "Effects"), nodes.length ? renderTree(nodes, { s }, which === "tr" ? "trigger" : "effect", 0, 2) : h("div", { class: "muted" }, "None"));
  tip.hidden = false;
  const r = e.target.getBoundingClientRect();
  const w = Math.min(420, window.innerWidth - 20);
  tip.style.left = Math.max(10, Math.min(r.right + 8, window.innerWidth - w - 10)) + "px";
  tip.style.top = Math.max(10, Math.min(r.top, window.innerHeight - tip.offsetHeight - 10)) + "px";
}

// ---------------------------------------------------------------------------------------------------------------
// highlights
function clearHL() { S.hl = new Map(); }
function setKinds(pk = {}, only = null) {
  S.hl = new Map();
  for (let i = KINDS.length - 1; i >= 0; i--) {
    const k = KINDS[i];
    if (only && !only.has(k)) continue;
    for (const id of pk[k] || []) S.hl.set(id, i + 1);
  }
}
let pulseRestore = null;
function pulse(ids, on) {
  if (on) {
    if (!pulseRestore) pulseRestore = new Map(S.hl);
    for (const id of ids) S.hl.set(id, 5);
  } else if (pulseRestore) { S.hl = pulseRestore; pulseRestore = null; }
  render();
}

// footprint: every province the shown tree refers to, each kind in full (a province both owned and claimed is in
// both); the map shades each by the strongest kind switched on, so switching one off shows what's beneath it
function footprintKinds() {
  const pk = Object.fromEntries(KINDS.map((k) => [k, new Set()]));
  for (const s of S.shown) for (const m of s.missions) for (const k of KINDS) for (const id of m.pk[k] || []) pk[k].add(id);
  return Object.fromEntries(KINDS.map((k) => [k, [...pk[k]]]));
}
function setFootprint(on) {
  S.footprint = on;
  store.set("footprint", on);
  S.fpIndex = null;
  if (!on || !S.tag) {
    if (S.mission) { const m = S.byKey.get(S.mission)?.m; setKinds(m?.pk); } else clearHL();
    footprintLegend(null);
    render();
    return;
  }
  const pk = footprintKinds();
  S.fpIndex = new Map();  // province -> the shown missions naming it, for the map's hover tip
  for (const s of S.shown) for (const m of s.missions) for (const k of KINDS) for (const id of m.pk[k] || []) {
    if (!S.kindsOn.has(k)) continue;
    if (!S.fpIndex.has(id)) S.fpIndex.set(id, []);
    S.fpIndex.get(id).push({ t: m.t, kind: k });
  }
  for (const l of S.fpIndex.values()) l.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  footprintLegend(pk);
  setKinds(pk, S.kindsOn);
  render();
}
function footprintLegend(pk) {
  // one row: the checkbox, then (when on) each kind with its count, switchable; the numbers keep their width
  const box = $("#footprint");
  box.className = S.footprint ? "on" : "";
  box.innerHTML = "";
  // each a box and its words: the box filled and the words lit when on, empty and dim when off
  add(box,
    h("button", { class: "fp-k master", "aria-pressed": String(!!S.footprint), onclick: () => setFootprint(!S.footprint),
      title: "Light up every province the open tree refers to, by what it wants of them. Stays on as you open other countries. (F)" },
      h("span", { class: "bx" }), "Footprint"),
    !S.footprint ? null : !pk ? h("span", { class: "note" }, "open a country")
      : KINDS.map((k) => h("button", { class: "fp-k", "aria-pressed": String(S.kindsOn.has(k)), title: KIND_TIP[k], style: `--kc: var(--k-${k})`,
        onclick: () => { S.kindsOn.has(k) ? S.kindsOn.delete(k) : S.kindsOn.add(k); store.set("kinds", [...S.kindsOn]); setFootprint(true); } },
        h("span", { class: "bx" }), KIND_LONG[k], h("span", { class: "n" }, pk[k].length))));
}

// ---------------------------------------------------------------------------------------------------------------
// mission detail, in a floating window
function closeDetail(rerender = true) {
  closeWin("mission", false); S.mission = null;
  $$(".mission.sel").forEach((e) => e.classList.remove("sel"));
  if (rerender && !S.footprint) { clearHL(); render(); }
}
function markSel(k) {
  $$(".mission.sel").forEach((e) => e.classList.remove("sel"));
  const it = S.byKey.get(k);
  if (it) { it.el.classList.add("sel"); it.el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }); }
}

// scroll the tree to a mission and flash it
function findInTree(k) {
  const it = S.byKey.get(k);
  if (!it) return;
  markSel(k);
  if (S.tab !== "tree") setTab("tree");  // (from another tab: the tree first, then the mission in it)
  it.el.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
  it.el.classList.remove("flash");
  void it.el.offsetWidth;  // (restart the animation)
  it.el.classList.add("flash");
  setTimeout(() => it.el.classList.remove("flash"), 1500);
}

function showMission(k) {
  const it = S.byKey.get(k);
  if (!it) return;
  const { m, s } = it;
  S.mission = k;
  markSel(k);
  const unlocks = [...S.byKey.values()].filter((v) => v.m.req.includes(k)).map((v) => v.m);
  const body = h("div", { class: "parch" });
  const ctx = { s };
  const kindLinks = KINDS.filter((kk) => m.pk[kk]?.length).map((kk) => h("button", {
    class: "chip", title: `${KIND_TIP[kk]}. Click to show them on the map`,
    onclick: () => { setKinds({ [kk]: m.pk[kk] }); render(); fitProvinces(m.pk[kk]); },
    onmouseenter: () => pulse(m.pk[kk], true), onmouseleave: () => pulse([], false),
  }, h("span", { class: `sw ${kk}` }), h("span", {}, KIND_LONG[kk]), h("span", { class: "muted" }, m.pk[kk].length)));
  add(body,
    // the badge (its name on it), the mission's text flowing beside it
    h("div", { class: "d-intro" },
      h("div", { class: "mini" }, miniMission(m, s)),
      DEBUG ? h("div", { class: "key" }, `${m.k} · ${s.k} · slot ${s.slot} · row ${m.pos}${s.maybe ? " · maybe" : ""}`) : null,
      m.d ? h("div", { class: "d-desc", html: fmt(m.d) }) : null),
    s.cont ? h("div", { class: "unlock" }, "This part of the tree:", h("b", { html: fmt(s.cont.l) }), s.cont.via ? missionChip(s.cont.via) : null) : null,
    (m.req.length || unlocks.length) ? section("Path", null, "path",
      m.req.length ? h("div", { class: "path-row" }, h("span", { class: "muted" }, "After"), m.req.map((r) => missionChip(r))) : null,
      unlocks.length ? h("div", { class: "path-row" }, h("span", { class: "muted" }, "Unlocks"), unlocks.map((u) => missionChip(u.k))) : null) : null,
    section("Requirements", "ui/entry_conditions.png", "tr", m.tr.length ? renderTree(m.tr, ctx, "trigger") : h("div", { class: "muted" }, "None")),
    section("Effects", "ui/entry_rewards.png", "ef", m.ef.length ? renderTree(m.ef, ctx, "effect") : h("div", { class: "muted" }, "None")),
    kindLinks.length ? section("On the map", null, "map", h("div", { class: "chips" }, kindLinks)) : null,
    m.evs.length ? section("Events", null, "ev", h("div", { class: "chips" }, m.evs.map((id) => eventChip(id, s.events?.[id]?.t, s)))) : null,
    m.mods.length ? section("Modifiers", null, "mod", h("div", { class: "chips" }, m.mods.map((name) => modChip(name, s)))) : null,
    h("details", { class: "dis raw-toggle" }, h("summary", {}, "Script", h("span", { class: "n" }, `· ${s.file}`)), h("div", { class: "body" }, h("pre", { class: "raw", html: highlight(m.raw) }))),
  );
  openWin("mission", h("span", { html: fmt(m.t) }), body, { kind: "Mission", onClose: () => (location.hash = `#${S.tag}`), w: 460, h: 560 });
  if (!S.footprint) {
    setKinds(m.pk);
    render();
    const target = [...(m.pk.hold || []), ...(m.pk.claim || [])];
    if (target.length) revealProvinces(target);
  }
}

function miniMission(m, s) {
  // the tree's mission as the game draws it; its buttons show their contents and jump to the section, the rest of it
  // finds the mission in the tree
  const el = h("div", { class: "mission", title: "Show it in the tree" }, ...missionFace(m, s));
  el.addEventListener("click", (e) => { if (!e.target.closest("[data-tip]")) findInTree(m.k); });
  for (const b of $$("[data-tip]", el)) {
    b.title = b.dataset.tip === "tr" ? "Requirements" : "Effects";
    b.addEventListener("mouseenter", (e) => tooltip(e, m, s, b.dataset.tip));
    b.addEventListener("mouseleave", () => tooltip(null));
    b.addEventListener("click", () => { tooltip(null); $(`.fwin[data-id="mission"] .d-sec[data-sec="${b.dataset.tip}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }); });
  }
  return el;
}

// ---------------------------------------------------------------------------------------------------------------
// floating windows over the map: dragged by their title bar, resized from the corner, closed with their ✕ (or Esc,
// the topmost first). Where each kind sat and how big it was is kept.
const WINS = new Map();
let winZ = 40;
function topWin() { let best = null, z = -1; for (const [id, w] of WINS) if (+w.el.style.zIndex > z) { z = +w.el.style.zIndex; best = id; } return best; }
function openWin(id, title, body, { kind: kindLabel = "", onClose = null, w = 440, h: hh = 480 } = {}) {
  let win = WINS.get(id);
  const kind = id.split(":")[0];
  if (!win) {
    const saved = store.get(`win.${kind}`, null);
    const mr = $("#map-wrap").getBoundingClientRect();
    const el = h("div", { class: "fwin", "data-id": id, role: "dialog", "aria-label": kindLabel || "Window" },
      h("div", { class: "fw-h" }, kindLabel ? h("span", { class: "fw-k" }, kindLabel) : null, h("span", { class: "fw-t" }),
        h("button", { class: "xbtn", title: "Close (Esc)", "aria-label": "Close", onclick: () => closeWin(id) }, "✕")),
      h("div", { class: "fw-b" }));
    const W = Math.min(saved?.w || w, window.innerWidth - 16), H = Math.min(saved?.h || hh, window.innerHeight - 16);
    // a new window steps down and right until it doesn't sit exactly on another one
    let x = saved ? saved.x : mr.left + 24, y = saved ? saved.y : mr.top + 16;
    for (let i = 0; i < 12 && [...WINS.values()].some((o) => Math.abs(o.el.offsetLeft - x) < 14 && Math.abs(o.el.offsetTop - y) < 14); i++) { x += 28; y += 28; }
    el.style.width = W + "px"; el.style.height = H + "px";
    el.style.left = Math.max(0, Math.min(window.innerWidth - W, x)) + "px";
    el.style.top = Math.max(0, Math.min(window.innerHeight - H, y)) + "px";
    $("#windows").append(el);
    win = { el, onClose };
    WINS.set(id, win);
    const keep = () => store.set(`win.${kind}`, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    const head = $(".fw-h", el);
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      head.setPointerCapture(e.pointerId);
      const dx = e.clientX - el.offsetLeft, dy = e.clientY - el.offsetTop;
      const move = (ev) => {
        el.style.left = Math.max(0, Math.min(window.innerWidth - 80, ev.clientX - dx)) + "px";
        el.style.top = Math.max(0, Math.min(window.innerHeight - 30, ev.clientY - dy)) + "px";
      };
      const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); keep(); };
      head.addEventListener("pointermove", move); head.addEventListener("pointerup", up);
    });
    el.addEventListener("pointerdown", () => (el.style.zIndex = ++winZ));
    let first = true;
    new ResizeObserver(() => { if (first) { first = false; return; } if (el.isConnected && el.offsetWidth) keep(); }).observe(el);
  }
  win.onClose = onClose;
  const t = $(".fw-t", win.el); t.innerHTML = ""; t.append(title);
  const b = $(".fw-b", win.el); b.innerHTML = ""; b.append(body); b.scrollTop = 0;
  win.el.style.zIndex = ++winZ;
  return win.el;
}
function closeWin(id, notify = true) {
  const win = WINS.get(id);
  if (!win) return;
  WINS.delete(id);
  win.el.remove();
  if (notify && win.onClose) win.onClose();
}

async function openEvent(eid, s = null) {
  // a mission's own events come with its series; the ones that form countries have files of their own
  let ev = s?.events?.[eid]?.raw !== undefined ? s.events[eid] : null, ctxS = s;  // (the Magic tab's are titles only)
  if (!ev) {
    ev = await json(`data/events/${fileKey(eid)}.json`).catch(() => null);
    ctxS = { modifiers: ev?.modifiers || {}, events: {}, scripted: {} };
  }
  if (!ev) return openWin(`ev:${eid}`, DEBUG ? eid : "An event", h("div", { class: "parch" }, h("div", { class: "muted" }, "No details for this event.")), { kind: "Event" });
  const ctx = { s: ctxS };
  const by = ev.by ? ev.by.map((b) => h("div", { class: "by" },
    h("span", { class: "muted" }, { mission: "the mission", decision: "the decision", event: "the event", on_action: "the game, on", peace: "the peace term", disaster: "the disaster", incident: "the incident", game: "the game:" }[b.k]),
    b.k === "event" ? eventChip(b.key, b.n)  // (events chips, missions references)
      : b.k === "mission" && b.c?.length ? h("span", { class: "ref", title: "Open the mission in its tree", onclick: () => (location.hash = `#${b.c[0]}/${b.key}`), html: fmt(b.n) })
      : b.k === "decision" ? h("span", { class: "ref", title: "Open the decision", onclick: () => openDecision(b.key), html: fmt(b.n) })
      : h("span", { class: "what", html: fmt(b.n) }),
    b.c?.length ? [h("span", { class: "muted" }, "in"), b.c.map((t) => countryChip(t))] : null)) : null;
  openWin(`ev:${eid}`, ev.t ? h("span", { html: fmt(ev.t) }) : "An untitled event", h("div", { class: "parch" },
    h("div", { class: "meta" }, `${DEBUG ? eid + " · " : ""}${ev.file}${ev.hidden ? " · hidden" : ""}`),
    ev.d ? h("div", { class: "d-desc", html: fmt(ev.d) }) : null,
    by?.length ? section("Fired by", null, "by", by) : ev.auto ? section("Fired by", null, "by", h("div", { class: "muted" }, "Nothing: it happens by itself once its conditions are met.")) : null,
    ev.tr?.length ? section("When", "ui/entry_conditions.png", "tr", renderTree(ev.tr, ctx, "trigger")) : null,
    ev.imm?.length ? section("Immediately", null, "imm", renderTree(ev.imm, ctx, "effect")) : null,
    section(ev.o.length > 1 ? "Options" : "Option", "ui/entry_rewards.png", "o", ev.o.map((o) => h("div", { class: "opt" }, h("b", { html: fmt(o.n) }), o.c.length ? renderTree(o.c, ctx, "effect") : null))),
    h("details", { class: "dis raw-toggle" }, h("summary", {}, "Script"), h("div", { class: "body" }, h("pre", { class: "raw", html: highlight(ev.raw) })))),
    { kind: "Event", w: 440, h: 520 });
}

// a decision, in a window: its text, who sees it, what it asks, what it does
async function openDecision(key) {
  const d = await json(`data/decisions/${fileKey(key)}.json`).catch(() => null);
  if (!d) return openWin(`dec:${key}`, DEBUG ? key : "A decision", h("div", { class: "parch" }, h("div", { class: "muted" }, "No details for this decision.")), { kind: "Decision" });
  const ctx = { s: { modifiers: d.modifiers || {}, events: {}, scripted: {} } };
  openWin(`dec:${key}`, d.t ? h("span", { html: fmt(d.t) }) : "A decision", h("div", { class: "parch" },
    h("div", { class: "meta" }, `${DEBUG ? key + " · " : ""}${d.file}`),
    d.d ? h("div", { class: "d-desc", html: fmt(d.d) }) : null,
    d.pot?.length ? section("Shown to", null, "pot", renderTree(d.pot, ctx, "trigger")) : null,
    d.allow?.length ? section("Requires", "ui/entry_conditions.png", "allow", renderTree(d.allow, ctx, "trigger")) : null,
    d.eff?.length ? section("Effect", "ui/entry_rewards.png", "eff", renderTree(d.eff, ctx, "effect")) : null,
    h("details", { class: "dis raw-toggle" }, h("summary", {}, "Script"), h("div", { class: "body" }, h("pre", { class: "raw", html: highlight(d.raw) })))),
    { kind: "Decision", w: 440, h: 520 });
}

function openMod(name, s) {
  const md = s?.modifiers?.[name];
  openWin(`mod:${name}`, md ? h("span", { html: fmt(md.n) }) : name, h("div", { class: "parch" },
    md ? [h("div", { class: "meta" }, `${DEBUG ? name + " · " : ""}${md.file}`), md.d ? h("div", { class: "d-desc", html: fmt(md.d) }) : null,
      section("Effects", null, "e", h("div", { class: "mod-eff" }, md.e.length ? md.e.map((e) => h("div", {}, ...segs(e.s, { s }))) : h("div", { class: "muted" }, "None")))]
      : h("div", { class: "muted" }, "No definition found")), { kind: "Modifier", w: 380, h: 300 });
}
function modChip(name, s) {
  const md = s?.modifiers?.[name];
  return h("button", { class: "chip", title: "Open the modifier", onclick: () => openMod(name, s) }, h("span", { class: "g" }, "◆"), h("span", { html: fmt(md?.n || name) }));
}
function openScripted(name, s) {
  const d = s?.scripted?.[name];
  if (!d) return;
  openWin(`scr:${name}`, name, h("div", { class: "parch" }, h("div", { class: "meta" }, `scripted ${d.kind} · ${d.file}`), h("pre", { class: "raw", html: highlight(d.raw) })),
    { kind: d.kind === "effect" ? "Scripted effect" : "Scripted trigger", w: 520, h: 420 });
}

// the "?" window: the keyboard, which copy of the mod it reads (its GitLab commit), the credits, and where to say
// something's wrong (site.json's issues page; else, served from GitHub Pages, that repo's issues)
function openAbout() {
  const m = S.meta, site = m.site || {}, v = m.version || {};
  const a = (href, text) => h("a", { href, target: "_blank", rel: "noopener" }, text);
  const gh = site.issues || (location.hostname.endsWith(".github.io") && location.pathname.split("/")[1]
    ? `https://github.com/${location.hostname.split(".")[0]}/${location.pathname.split("/")[1]}/issues` : "");
  const name = site.name || m.name;
  const ver = v.commit && site.mod_url ? a(`${site.mod_url}/-/commit/${v.commit}`, `${name} ${v.commit}${v.date ? ` (${v.date})` : ""}`)
    : h("span", {}, [name, v.version, v.date && `(${v.date})`].filter(Boolean).join(" "));
  const row = (keys, what) => h("tr", {}, h("td", {}, keys.map((k) => h("kbd", {}, k))), h("td", {}, what));
  openWin("about", "About", h("div", { class: "parch about" },
    pRow("Keyboard", h("table", { class: "keys" },
      row(["/"], "Search"),
      row(["F"], "Footprint on or off"),
      row(["L"], "The list on the left: hide or show"),
      row(["←", "→", "↑", "↓"], "Walk the tree from the open mission"),
      row(["Esc"], "Close the nearest thing: an open menu, then the province card, then the top window, then the panel"),
      row(["?"], "This window"))),
    pRow("Version", ver),
    site.credits?.length ? pRow("Credits", h("div", { class: "about-credits" }, site.credits.map(([n, href]) => a(href, n)))) : null,
    gh ? pRow("Mistakes", h("span", {}, "Something wrong or missing? ", a(gh, "Report it"), ".")) : null),
    { w: 520, h: Math.min(400, window.innerHeight - 70) });
}

function section(title, icon, key, ...kids) {
  return h("div", { class: "d-sec", "data-sec": key }, h("h3", {}, icon ? h("img", { src: icon, alt: "" }) : null, title), ...kids);
}

// whose tree a mission is in: the open one, else a country that has its series (the open country first)
function missionWhere(k) {
  if (S.byKey.has(k)) return S.tag;
  if (!S.missionSeries && S.search) {
    S.missionSeries = new Map();
    for (const [s, key] of S.search) if (!S.missionSeries.has(key)) S.missionSeries.set(key, s);
  }
  const os = seriesOwners().get(S.missionSeries?.get(k)) || [];
  return os.includes(S.tag) ? S.tag : os[0] || null;
}
// a mission named in a condition or an effect: an inline link, as in the Paths sentences, to it in its tree
function missionRef(k) {
  return misRef(k, S.byKey.get(k)?.m.t || S.missionTitles?.get(k) || (DEBUG ? k : "another mission"), missionWhere(k));
}
function missionChip(k) {
  const it = S.byKey.get(k);
  if (!it) return missionRef(k);
  return h("button", { class: "chip", onclick: () => { location.hash = `#${S.tag}/${k}`; } },
    it.m.icon ? h("img", { class: "micon", src: `icons/${it.m.icon}.png`, alt: "" }) : null, h("span", { html: fmt(it.m.t) }));
}

// countries and places in a condition or an effect: the chips the Paths sentences use (a size down, in the text)
function tagRef(t) {
  if (!S.countries[t]) return h("span", { class: "what", title: DEBUG ? t : "" }, t);
  return countryChip(t, null, DEBUG ? t : "");
}

function renderTree(nodes, ctx, kind, depth = 0, foldAt = 4) {
  const ul = h("ul", { class: "tree-t" + (depth === 0 ? " tree-root" : "") });
  for (const n of nodes) {
    const li = h("li", {});
    const line = h("span", { class: "line" }, ...segs(n.s || [], ctx));
    li.append(line);
    if (n.c && n.c.length) {
      li.classList.add("block");
      const kids = renderTree(n.c, ctx, kind, depth + 1, foldAt);
      const collapsed = n.collapsed || n.k === "hidden_effect" || depth >= foldAt;
      if (n.k === "hidden_effect") li.classList.add("hidden-eff");
      kids.hidden = collapsed;
      li.classList.toggle("open", !collapsed);
      line.addEventListener("click", (e) => { if (e.target.closest(".ref")) return; kids.hidden = !kids.hidden; li.classList.toggle("open", !kids.hidden); });
      li.append(kids);
    }
    ul.append(li);
  }
  return ul;
}

function segs(list, ctx) {
  return list.map((seg) => {
    if (typeof seg === "string") return /[§£\[$]/.test(seg) ? h("span", { html: fmt(seg) }) : seg;
    if (seg.prov !== undefined) return provChip(seg.prov);
    if (seg.tag) return tagRef(seg.tag);
    if (seg.area) return placeChip(seg.n || S.names[seg.area] || seg.area, S.areaProv.get(seg.area) || []);
    if (seg.mod !== undefined && seg.mod !== "") {
      const md = ctx.s.modifiers?.[seg.mod];
      return h("span", { class: "ref", tabindex: "0", title: DEBUG ? seg.mod : "Open the modifier", onclick: () => openMod(seg.mod, ctx.s) }, h("span", { html: fmt(seg.n || md?.n || seg.mod) }));
    }
    if (seg.ev) {
      const ev = ctx.s.events?.[seg.ev];
      return h("span", hasEvent(seg.ev, ctx.s) ? { class: "ref", tabindex: "0", title: DEBUG ? seg.ev : "Open the event", onclick: () => openEvent(seg.ev, ctx.s) } : { class: "what", title: DEBUG ? seg.ev : "" },
        ev?.t ? h("span", { html: fmt(stripCodes(ev.t)) }) : h("i", {}, DEBUG ? seg.ev : "an untitled event"));
    }
    if (seg.scripted) {
      const d = ctx.s.scripted?.[seg.scripted];
      // its words (the game's tooltip for it, else its name made readable); the script behind it opens on a click
      return h("span", { class: "ref scripted" + (d ? "" : " plain"), tabindex: d ? "0" : null,
        title: (d ? `Open its script (scripted ${d.kind})` : "") + (DEBUG ? ` · ${seg.scripted} · ${d?.file || ""}` : ""),
        onclick: () => openScripted(seg.scripted, ctx.s) }, seg.n ? h("span", { html: fmt(seg.n) }) : seg.scripted);
    }
    if (seg.mission) return missionRef(seg.mission);
    if (seg.num !== undefined) return h("span", { class: "num" + (seg.good === true ? " good" : seg.good === false ? " bad" : "") }, seg.num);
    // the script's own scopes, in words: ROOT is the open country (an event's: the country it happens to)
    if (seg.scope) {
      const k = seg.scope.toUpperCase(), c = S.countries[S.tag];
      const w = k === "ROOT" ? (c?.n || "this country") : SCOPE_WORD[k] || seg.scope;
      return h("span", { class: "scope", title: DEBUG ? seg.scope : "" }, w);
    }
    if (seg.loc !== undefined) return h("span", { class: "gametext", title: DEBUG ? seg.key || "" : "", html: fmt(seg.loc.replace(/^\s+/, "")) });
    // a name the game never shows (a flag, a variable, a saved target): read, quietly
    if (seg.id !== undefined) return h("span", { class: "idw", title: DEBUG ? seg.id : "" }, `‘${seg.n}’`);
    return JSON.stringify(seg);
  });
}






document.addEventListener("click", (e) => {
  if (!e.target.closest("#provcard") && !e.target.closest("#map")) $("#provcard").hidden = true;
  if (S.phaseMenu && !e.target.closest("#phases") && e.target.isConnected) { S.phaseMenu = false; phaseBar(); }
});

function highlight(src) {
  return esc(src || "").replace(/(#[^\n]*)|(&quot;.*?&quot;)|(\b-?\d+(?:\.\d+)?\b)|([A-Za-z_][\w.:@$\-]*)(\s*(?:=|&lt;|&gt;))|([{}])/g,
    (m, c, s, n, k, op, b) => c ? `<span class="c">${c}</span>` : s ? `<span class="s">${s}</span>` : n ? `<span class="n">${n}</span>` :
      k ? `<span class="k">${k}</span><span class="o">${op}</span>` : `<span class="b">${b}</span>`);
}

// ---------------------------------------------------------------------------------------------------------------
// search: results replace the browse list while there is a query
async function setupSearch() {
  const input = $("#search"), box = $("#search-results"), browse = $("#browse");
  let items = [], active = 0;
  const run = async () => {
    const q = input.value.trim().toLowerCase();
    if (!q) { box.hidden = true; browse.hidden = false; return; }
    if (!S.search) S.search = await json("data/search.json");
    const cs = Object.entries(S.countries).filter(([t, c]) => (t.toLowerCase() === q || c.n.toLowerCase().includes(q)) && passes(t))
      .sort((a, b) => (hasOwnTree(b[0]) - hasOwnTree(a[0])) || (b[1].alive - a[1].alive) || a[1].n.localeCompare(b[1].n)).slice(0, 12);
    const owners = seriesOwners();
    // a mission no country has (at the start or later) can't be opened outside the debug view
    const ms = S.search.filter(([s, k, t]) => (DEBUG || owners.has(s)) && (stripCodes(t).toLowerCase().includes(q) || (DEBUG && k.toLowerCase().includes(q)))).slice(0, 30);
    items = [
      ...cs.map(([t, c]) => ({ go: `#${t}`, el: h("div", { class: "sr" }, flagImg(t), c.n, h("span", { class: "k" }, hasOwnTree(t) ? `${countText(t)} missions` : "generic missions")) })),
      ...ms.map(([s, k, t, icon]) => {
        const o = owners.get(s)?.[0];
        return { series: s, k, owner: o, el: h("div", { class: "sr" },
          icon ? h("img", { src: `icons/${icon}.png`, alt: "", onerror: (e) => (e.target.style.visibility = "hidden") }) : null, h("span", { html: fmt(t) }),
          h("span", { class: "k" }, o ? S.countries[o]?.n || o : DEBUG ? s : "")) };
      }),
    ];
    box.innerHTML = "";
    if (cs.length) box.append(h("div", { class: "sr-h label" }, "Countries"));
    items.forEach((it, i) => {
      if (i === cs.length && ms.length) box.append(h("div", { class: "sr-h label" }, "Missions"));
      it.el.onclick = () => choose(i); box.append(it.el);
    });
    if (!items.length) box.append(h("div", { class: "sr" }, h("span", { class: "k", style: "margin:0" }, "Nothing found")));
    active = 0; mark(); box.hidden = false; browse.hidden = true;
  };
  const mark = () => items.forEach((it, i) => it.el.classList.toggle("active", i === active));
  const choose = (i) => {
    const it = items[i];
    if (!it) return;
    if (it.go) { location.hash = it.go; return; }
    // a mission: open the country whose tree holds it
    const owner = it.owner || Object.entries(S.countries).find(([, c]) => c.m.includes(it.series))?.[0];
    if (owner) { if (DEBUG && !seriesOwners().get(it.series)) $("#show-maybe").checked = true; location.hash = `#${owner}/${it.k}`; }
  };
  input.addEventListener("input", run);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { active = Math.min(items.length - 1, active + 1); mark(); items[active]?.el.scrollIntoView({ block: "nearest" }); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); mark(); items[active]?.el.scrollIntoView({ block: "nearest" }); e.preventDefault(); }
    else if (e.key === "Enter") choose(active);
    else if (e.key === "Escape") { input.value = ""; run(); input.blur(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== input) { e.preventDefault(); input.focus(); input.select(); }
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || "");
    const plain = !typing && !e.metaKey && !e.ctrlKey && !e.altKey;
    if ((e.key === "f" || e.key === "F") && plain) { e.preventDefault(); setFootprint(!S.footprint); }
    if ((e.key === "l" || e.key === "L") && plain) { e.preventDefault(); setSide(document.body.classList.contains("side-off")); }
    if (e.key === "?" && plain) { e.preventDefault(); openAbout(); }
    // arrows walk the tree from the open mission: the nearest mission in that direction
    if (S.mission && !typing && !document.activeElement?.closest?.(".menu") && e.key.startsWith("Arrow")) {
      const cur = S.byKey.get(S.mission);
      if (cur) {
        const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        let best = null, bestD = 1e9;
        for (const [k, v] of S.byKey) {
          if (k === S.mission) continue;
          const ddx = v.col - cur.col, ddy = v.m.pos - cur.m.pos;
          if ((dx && Math.sign(ddx) !== dx) || (dy && Math.sign(ddy) !== dy)) continue;
          const d = dx ? Math.abs(ddx) * 10 + Math.abs(ddy) * 3 : Math.abs(ddy) * 10 + Math.abs(ddx) * 3;
          if (d < bestD) { bestD = d; best = k; }
        }
        if (best) { e.preventDefault(); location.hash = `#${S.tag}/${best}`; }
      }
    }
    if (e.key === "Escape" && document.activeElement !== input) {
      if (S.phaseMenu) { S.phaseMenu = false; phaseBar(); }
      else if (!$("#provcard").hidden) $("#provcard").hidden = true;
      else if (topWin()) closeWin(topWin());
      else if (!$("#panel").hidden) location.hash = "";
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// the list folds away to give the map its width; remembered
function setSide(on) {
  document.body.classList.toggle("side-off", !on);
  const b = $("#side-tab");
  b.textContent = on ? "‹" : "›";
  b.title = on ? "Hide the list (L)" : "Show the list (L)";
  b.setAttribute("aria-expanded", String(on));
  store.set("side", on);
}

// ---------------------------------------------------------------------------------------------------------------
// resizable panes: sidebar | map | tree; sizes kept between visits
function setupSplits() {
  const root = document.documentElement.style;
  const saved = JSON.parse(localStorage.getItem("ma-splits") || "{}");
  if (saved.side) root.setProperty("--side-w", saved.side + "px");
  if (saved.panel) root.setProperty("--panel-w", saved.panel + "px");
  const drag = (handle, axis, onMove) => handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add("drag");
    document.body.classList.add("resizing", axis);
    const move = (ev) => onMove(ev);
    const up = () => {
      handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up);
      handle.classList.remove("drag"); document.body.classList.remove("resizing", axis);
      const css = getComputedStyle(document.documentElement);
      localStorage.setItem("ma-splits", JSON.stringify({
        side: parseInt(css.getPropertyValue("--side-w")) || undefined, panel: parseInt(css.getPropertyValue("--panel-w")) || undefined,
      }));
    };
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", up);
  });
  const W = () => window.innerWidth;
  drag($("#split-side"), "v", (e) => root.setProperty("--side-w", Math.max(180, Math.min(520, e.clientX)) + "px"));
  setSide(store.get("side", true));
  $("#side-tab").onclick = () => setSide(document.body.classList.contains("side-off"));
  drag($("#split-panel"), "v", (e) => root.setProperty("--panel-w", Math.max(320, Math.min(W() - $("#side").offsetWidth - 200, W() - e.clientX)) + "px"));
}

// ---------------------------------------------------------------------------------------------------------------
// routing: #TAG, #TAG/mission
async function route() {
  const [tag, mission] = decodeURIComponent(location.hash.slice(1)).split("/");
  if (!tag || !S.countries[tag]) {
    $("#panel").hidden = true; $("#split-panel").hidden = true;
    S.tag = null; S.mission = null; S.fpIndex = null; S.phaseMenu = false; closeWin("mission", false); clearHL(); footprintLegend(null); render(true);
    $$("#browse .cr.sel").forEach((e) => e.classList.remove("sel"));
    return;
  }
  if (S.tag !== tag || !S.all?.length) await openCountry(tag, mission || null);
  else if (mission) {
    if (!S.byKey.has(mission)) { const p = S.phases.find((p) => p.keys.some((k) => S.all.find((s) => s.k === k)?.missions.some((m) => m.k === mission))); if (p) togglePhase(p.l, true); }
    showMission(mission);
  } else closeDetail();
}

// ---------------------------------------------------------------------------------------------------------------
async function init() {
  if (DEBUG) document.body.classList.add("debug");
  setupSplits();
  const [meta, countries, provinces, names, seriesIndex, heat, formables, religions, evPages, paths, goods] = await Promise.all(
    ["meta", "countries", "provinces", "names", "series_index", "heat", "formables", "religions", "event_pages", "paths", "goods"]
      .map((n) => (n === "formables" && !DEBUG ? Promise.resolve({}) : json(`data/${n}.json`))));  // (routes: the debug view's)
  S.evPages = new Set(evPages);
  S.paths = paths;
  S.meta = meta; S.countries = countries; S.names = names; S.heat = heat; S.goods = goods || {}; S.formables = formables; S.religions = religions;
  for (const s of seriesIndex) S.series[s.k] = s;
  const shown = meta.site?.name || meta.name;  // (a site's own name for its mod: extras/<site>/site.json)
  $("#game-name").textContent = shown;
  document.title = `Mission Atlas · ${shown}`;
  let maxId = 0;
  for (const r of provinces) {
    const [id, name, kind, owner, area, region, superregion, cx, cy, x0, y0, x1, y1, cul, rel, dev, good, continent, cgroup, relKey, culKey] = r;
    S.prov.set(id, { id, name, kind, owner, area, region, superregion, continent, c: [cx, cy], bb: [x0, y0, x1, y1], cul, rel, dev, good, cgroup, relKey, culKey });
    maxId = Math.max(maxId, id);
    if (kind === "L") for (const key of [area, region, superregion, continent]) if (key) { if (!S.areaProv.has(key)) S.areaProv.set(key, []); S.areaProv.get(key).push(id); }
  }
  setupFilters();
  buildBrowse();
  setupSearch();
  // mission titles for chips naming a mission outside the open tree (loaded in the background)
  (S.search ? Promise.resolve(S.search) : json("data/search.json")).then((list) => { S.search = S.search || list; S.missionTitles = new Map(list.map((x) => [x[1], x[2]])); }).catch(() => {});
  M.maxId = maxId;
  M.owner = new Uint16Array(maxId + 1); M.kind = new Uint8Array(maxId + 1);
  M.tagIdx = [""];
  for (const [id, p] of S.prov) {
    M.kind[id] = { L: 4, S: 1, K: 2, W: 3 }[p.kind] ?? 4;
    if (p.owner) {
      if (!M.tagOf.has(p.owner)) { M.tagOf.set(p.owner, M.tagIdx.length); M.tagIdx.push(p.owner); }
      M.owner[id] = M.tagOf.get(p.owner);
    }
  }
  // the province id image
  const img = new Image();
  img.src = "map/ids.png";
  await img.decode();
  M.W = img.width; M.H = img.height;
  const c = document.createElement("canvas");
  c.width = M.W; c.height = M.H;
  const cx = c.getContext("2d", { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const px = cx.getImageData(0, 0, M.W, M.H).data;
  M.ids = new Uint32Array(M.W * M.H);
  for (let i = 0, j = 0; i < M.ids.length; i++, j += 4) M.ids[i] = px[j] | (px[j + 1] << 8) | (px[j + 2] << 16);
  M.border = borderFor("trees");
  M.off = document.createElement("canvas");
  M.off.width = M.W; M.off.height = M.H;
  M.offCtx = M.off.getContext("2d");
  M.img = M.offCtx.createImageData(M.W, M.H);
  M.buf = new Uint32Array(M.img.data.buffer);
  setupMap();
  render(true);
  home(false);
  $("#loading").hidden = true;
  $$("#modes button[data-desc]").forEach((b) => {  // (only a mode whose map needs saying: Ambitions)
    b.addEventListener("mouseenter", () => {
      const tip = $("#tooltip"), r = b.getBoundingClientRect();
      tip.innerHTML = ""; tip.append(h("h4", {}, b.textContent), h("div", {}, b.dataset.desc));
      tip.hidden = false; tip.style.left = Math.min(r.left, window.innerWidth - 340) + "px"; tip.style.top = r.bottom + 8 + "px";
    });
    b.addEventListener("mouseleave", () => ($("#tooltip").hidden = true));
  });
  const setMode = (mode) => {
    if (!$(`#modes [data-mode="${mode}"]`)) mode = "trees";
    $$("#modes button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.mode === mode)));
    S.mode = mode; store.set("mode", mode); render(true); legend();
  };
  $$("#modes button").forEach((b) => b.onclick = () => { $("#tooltip").hidden = true; setMode(b.dataset.mode); });
  setMode(S.mode);
  $("#keys-btn").onclick = openAbout;
  quickTips($("#browse"));
  $("#panel-close").onclick = () => (location.hash = "");
  $("#flag").onclick = () => S.tag && centreOn(countryPlace(S.tag));  // the flag: centre the map on the country
  $("#show-maybe").onchange = () => S.tag && openCountry(S.tag, S.mission);
  $("#show-generic").onchange = () => S.tag && openCountry(S.tag, S.mission);
  for (const b of $$("#panel-tabs button")) b.onclick = () => !tabOff(b) && setTab(b.dataset.tab);
  quickTips($("#panel-tabs"), "below");
  document.addEventListener("click", (e) => { for (const d of $$("#phases details[open]")) if (!d.contains(e.target) && e.target.isConnected) d.open = false; });
  footprintLegend(null);
  window.addEventListener("hashchange", route);
  await route();
}

init().catch((e) => { $("#loading").textContent = "Couldn't load the atlas: " + e.message; console.error(e); });
