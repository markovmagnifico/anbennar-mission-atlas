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
const KINDS = ["hold", "claim", "eligible", "exclude", "improve", "site", "interest", "mention"];
const GROUPS = { hold: ["hold"], eligible: ["eligible"], claim: ["claim"], improve: ["improve", "site"],
  interest: ["exclude", "interest", "mention"] };
const KIND_LONG = { hold: "Must hold", claim: "Claims", eligible: "May need", exclude: "Owner restrictions",
  improve: "Development", site: "Development", interest: "Other", mention: "Mentions" };
const KIND_WORD = { hold: "must hold", claim: "claims", eligible: "possible holding", exclude: "owner restriction",
  improve: "development reward", site: "development site", interest: "other interest", mention: "mentioned" };
const KIND_TIP = {
  hold: "A mission requires this holding if you pursue its path. Some require direct ownership.",
  claim: "A reward grants a claim, core or province.",
  eligible: "Possible holdings and starting candidates. Open a mission for its quota and full area.",
  exclude: "The mission rules out certain owners here. You need not take the land yourself.",
  improve: "Construction and development, both requirements and rewards.",
  site: "A possible site for construction or development.",
  interest: "Trade, owner restrictions and other checks. A mission's own map also shows what it only mentions.",
  mention: "Include incidental references, such as province modifiers and event locations.",
};
function mapIds(m, k) {
  return m.also?.[k] ? [...(m.pk[k] || []), ...m.also[k]] : m.pk[k] || [];
}
function ruleIds(r) { return r.start ?? r.ids; }
function geoText(r) {
  const name = S.countries[r.actor]?.n || r.actor;
  const actor = { self: "Own", control: "Own and control", occupy: "Must control (own or occupy)", subject: "Hold directly or through subjects",
    limited: "Hold directly or through subjects", subjects_only: "A subject must hold",
    vassal: "Hold directly or through vassals" }[r.actor] || "Must hold";
  const loc = r.scope ? " · " + r.scope : "";
  const full = r.start && !r.start.length;
  const partial = r.start?.length && (r.start.length < r.n || r.unresolved);
  const num = r.start?.length && !partial ? r.n + " of " + r.start.length + " starting candidates" :
    r.n + (r.n < r.ids.length ? " of " + r.ids.length : "");
  const qualifier = r.detail?.replace(/^cit/, "Cit");
  const opening = r.start?.length ? r.start.length + " at the start" : "Show full area";
  const blockers = [r.start?.length ? r.start.length + " blocked at the start" : "",
    r.unresolved && r.unresolved + " to check", full && "Show full area"].filter(Boolean).join(" · ");
  switch (r.rule) {
    case "fixed": return [r.actor === "self" ? "Must hold directly" : actor, ""];
    case "build": return ["Development required", "Construction or development is checked here."];
    case "mainland": return ["Hold every non-island province" + loc, actor + " · " + r.n + " mapped by estimated land connections"];
    case "uncertain": return ["Check island status", "Only required if the game counts this land as mainland."];
    case "subject": return ["Your subject " + name + " must hold " + r.ids.length + (r.ids.length === 1 ? " province" : " provinces"), r.scope || ""];
    case "ban": return [r.detail ? "Owner restriction" + loc : name + " must hold no land" + loc,
      [r.detail && "Rules out " + r.detail, blockers].filter(Boolean).join(" · ")];
    case "restriction": return ["Owner restriction" + loc, [r.detail, blockers].filter(Boolean).join(" · ")];
    case "conditional": return [(r.detail === "settled" ? "Hold qualifying settlements" : "Conditional holdings") + loc, opening];
    case "option": return [(r.actor === "any" ? "Qualify " : r.actor === "self" ? "Own " : "Hold ") + r.n + " of " + r.ids.length + loc,
      [r.detail, opening].filter(Boolean).join(" · ")];
    case "sites": return ["Development sites" + loc, opening];
    case "devsum": return ["Total development " + r.n + " in owned provinces" + loc,
      [qualifier, r.start?.length ? r.start.length + " at the start" : ""].filter(Boolean).join(" · ")];
    case "ports": return ["Own all " + r.detail + loc, r.start.length + " at the start · checked at mission completion"];
    case "depot": return [r.detail + " company depots" + loc, "You must own land in this charter."];
    case "share": return [r.detail + "% trade share" + loc, ""];
    case "node": return ["Own " + r.n + " qualifying " + r.detail + (r.n === 1 ? "" : "s") + loc,
      r.start ? r.start.length + " starting trade centres" : "In this trade node"];
    case "work": return ["Develop " + r.n + " of " + r.start.length + " possible sites" + loc,
      r.detail + ". Your subjects count. " + name + " and its subjects count if " + name + " is your ally or overlord."];
    default: return [(r.actor === "control" ? "Own and control " : r.actor === "self" ? "Own " : "Hold ") + num + loc,
      [qualifier, r.actor === "self" || r.actor === "control" ? "" : actor,
        partial ? opening + (r.unresolved ? " · " + r.unresolved + " unknown" : "") :
          full ? "Show full area" : r.start && "checked at completion"].filter(Boolean).join(" · ")];
  }
}
function provinceRole(m, id, kind) {
  const rules = m.geo?.filter((r) => r.kind === kind && ruleIds(r).includes(id)) || [];
  return rules.length ? [...new Set(rules.map((r) => geoText(r).filter(Boolean).join(" · ")))].join(" / ") : KIND_WORD[kind];
}

// what's remembered between visits: how you like to view the atlas (not choices about one country)
const store = {
  get(k, d) { try { const v = localStorage.getItem("ma." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ma." + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const S = {
  meta: null, countries: {}, prov: new Map(), names: {}, series: {}, heat: {}, search: null, formables: {},
  filt: { kinds: new Set(store.get("filt", {}).kinds || []), style: [].concat(store.get("filt", {}).style || []), cg: store.get("filt", {}).cg || "", rl: store.get("filt", {}).rl || "" },
  cache: new Map(), mode: store.get("mode", "trees"), tag: null, mission: null, shown: [], byKey: new Map(),
  hl: new Map(),        // province id -> index in KINDS + 1, then pulse
  areaProv: new Map(),  // area/region/superregion/continent, colonial region, province group key -> [land ids]
  phases: [], phaseOn: new Map(), phaseMenu: false, tab: store.get("tab", "tree"), footprint: !!store.get("footprint", false),
  kindsOn: new Set(store.get("mapLayers", Object.keys(GROUPS))),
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
  // the open country's own name, where the text is about it (a disaster's events, its missions)
  if (/^(Root|ROOT|This|THIS)\.Get(Name|UsableName|LongName)$/.test(v) && S.tag && S.countries?.[S.tag]) return S.countries[S.tag].n;
  const named = /^([A-Z][A-Z0-9]{2})\.GetName$/.exec(v);
  if (named && S.countries?.[named[1]]) return esc(S.countries[named[1]].n);
  const owner = /^(\d+)\.Owner\.GetName$/i.exec(v);
  if (owner && S.prov?.get(+owner[1])) return "the owner of " + esc(S.prov.get(+owner[1]).name);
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
// the house tooltip, for the whole page: anything with a title (or data-tip) shows it 200 ms after the pointer
// settles on it, in the site's style, and hides as the pointer leaves. The title moves to data-tip as the pointer
// arrives, so the browser's own never shows (an icon-only control keeps it as its aria-label); a mission badge's
// buttons (data-card) show their own Requirements and Effects card instead. Below the element in
// the header and the panel's tabs, beside it elsewhere. It hides only what it showed (the map's card is its own).
function houseTips() {
  let timer = 0, cur = null;
  const tip = () => $("#tooltip");
  const hide = () => {
    clearTimeout(timer); cur = null;
    if (tip().classList.contains("quick")) { tip().hidden = true; tip().classList.remove("quick"); }
  };
  const show = (e) => {
    let el = e.target.closest?.("[data-card], [title], [data-tip]");
    if (el?.dataset.card) el = null;  // (a badge's ? and medal show their own card: no tip over it)
    if (el === cur) return;
    hide();
    if (!el) return;
    if (el.hasAttribute("title")) {
      const t = el.getAttribute("title");
      if (t && !el.getAttribute("aria-label") && !el.textContent.trim()) el.setAttribute("aria-label", t);
      el.dataset.tip = t; el.removeAttribute("title");
    }
    if (!el.dataset.tip) return;
    cur = el;
    timer = setTimeout(() => {
      if (!cur || !cur.isConnected) return;
      const t = tip(), r = el.getBoundingClientRect();
      t.innerHTML = ""; t.classList.add("quick"); t.append(el.dataset.tip); t.hidden = false;
      if (el.closest("#top, #panel-tabs") || r.right + 8 + t.offsetWidth > window.innerWidth) {
        t.style.left = Math.max(8, Math.min(r.left + r.width / 2 - t.offsetWidth / 2, window.innerWidth - t.offsetWidth - 8)) + "px";
        t.style.top = (r.bottom + 6 + t.offsetHeight > window.innerHeight ? r.top - 6 - t.offsetHeight : r.bottom + 6) + "px";
      } else {
        t.style.left = r.right + 8 + "px";
        t.style.top = Math.max(8, Math.min(r.top + r.height / 2 - t.offsetHeight / 2, window.innerHeight - t.offsetHeight - 8)) + "px";
      }
    }, e.type === "mouseover" ? 200 : 0);
  };
  document.addEventListener("mouseover", show);
  document.addEventListener("mousedown", hide, true);
  document.addEventListener("scroll", hide, true);
  document.addEventListener("mouseleave", hide);
}
// a dropdown in the house style (the browser's select can't be styled when open): a button showing the choice, and
// a menu of options, each with its count; arrows, Enter and Escape work, and typing jumps to an option.
// dropdown(id, label, onPick) → the element; el.setOptions([[value, name, count]], current) fills it.
// tip: a fixed tooltip for the button, in place of the current choice
function dropdown(id, label, onPick, multi = false, tip = "") {
  const btn = h("button", { class: "select", type: "button", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-label": label });
  const list = h("div", { class: "menu dd-menu", role: "listbox", hidden: true, "aria-label": label });
  const el = h("span", { id, class: "dd" }, btn, list);
  let opts = [], cur = "", at = -1, typed = "", typedAt = 0;
  const rows = () => $$(".trow", list);
  const mark = (i) => { at = i; rows().forEach((r, j) => r.classList.toggle("act", j === i)); rows()[i]?.scrollIntoView({ block: "nearest" }); };
  const close = (focus = true) => {
    if (list.hidden) return;
    list.hidden = true; btn.setAttribute("aria-expanded", "false"); if (focus) btn.focus();
  };
  if (multi) list.setAttribute("aria-multiselectable", "true");
  const selected = (v) => multi ? (v ? cur.includes(v) : !cur.length) : v === cur;
  const pick = (i) => {
    if (!opts[i]) return;
    const v = opts[i][0];
    if (!multi || !v) close();
    if (multi) onPick(!v ? [] : selected(v) ? cur.filter((x) => x !== v) : [...cur, v]);
    else if (v !== cur) onPick(v);
  };
  const open = () => {
    list.hidden = false; btn.setAttribute("aria-expanded", "true");
    mark(Math.max(0, opts.findIndex((o) => selected(o[0]))));
  };
  btn.onclick = () => (list.hidden ? open() : close());
  el.addEventListener("keydown", (e) => {
    if (list.hidden) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); open(); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); mark(Math.min(at + 1, opts.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); mark(Math.max(at - 1, 0)); }
    else if (e.key === "Home") { e.preventDefault(); mark(0); }
    else if (e.key === "End") { e.preventDefault(); mark(opts.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(at); }
    else if (e.key === "Escape" || e.key === "Tab") { if (e.key === "Escape") e.preventDefault(); close(e.key === "Escape"); }
    else if (e.key.length === 1) {  // (typing: the first option whose name starts with what's typed)
      typed = (Date.now() - typedAt < 700 ? typed : "") + e.key.toLowerCase(); typedAt = Date.now();
      const i = opts.findIndex((o) => stripCodes(String(o[1])).toLowerCase().startsWith(typed));
      if (i >= 0) mark(i);
    }
  });
  // (its own ✕ sits beside it: clearing leaves the list open)
  document.addEventListener("mousedown", (e) => { if (!(el.closest(".selw") || el).contains(e.target)) close(false); });
  el.setOptions = (o, c) => {
    opts = o; cur = c;
    const chosen = multi && cur.length ? ["", cur.join(", ")] : opts.find((x) => selected(x[0])) || opts[0];
    const scroll = list.scrollTop;
    btn.innerHTML = ""; btn.append(h("span", { html: fmt(String(chosen?.[1] ?? "")) }));
    btn.classList.toggle("on", !!cur?.length);
    btn.title = tip || (chosen?.[1] ? stripCodes(String(chosen[1])) : label);
    list.innerHTML = "";
    opts.forEach(([v, name, n], i) => list.append(h("div", {
      class: "trow dd-opt" + (i === 0 ? " all" : ""), role: "option", "aria-selected": String(selected(v)),
      onclick: () => pick(i), onmousemove: () => at !== i && mark(i),
    }, multi && i > 0 && h("span", { class: "box", "aria-hidden": "true" }),
    h("span", { html: fmt(String(name)) }), n != null ? h("span", { class: "n" }, n) : null)));
    if (!list.hidden) { list.scrollTop = scroll; rows()[at]?.classList.add("act"); }
  };
  return el;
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
  generic: rgba(150, 138, 112), none: rgba(122, 114, 98), dimmed: rgba(156, 150, 138),
  k: [0, rgba(255, 120, 60), rgba(255, 214, 64), rgba(236, 145, 240), rgba(150, 190, 230),
      rgba(110, 200, 120), rgba(110, 200, 120), rgba(150, 190, 230), rgba(150, 190, 230), rgba(255, 255, 255)],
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
    if (S.mode === "goods") {  // (one good chosen: its provinces in colour, the rest grey)
      const g = S.goods[p?.good];
      pal[id] = !g ? COL.empty : S.goodOn && p.good !== S.goodOn ? COL.dimmed : rgba(...g);
      continue;
    }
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
    // (a row, or a province on the map, shows only that good; again, every good)
    box.append(h("div", { class: "lg-t" }, "Trade goods", h("span", { class: "lg-sub" }, S.goodOn ? "click again for all" : "provinces")),
      h("div", { class: "lg-rows lg-scroll" }, [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g, k]) =>
        h("button", { class: "lg-row" + (S.goodOn === g ? " on" : ""), title: S.goodOn === g ? "Show every trade good again" : `Show only ${g}`,
          onclick: () => chooseGood(g) },
          h("i", { style: `background:rgb(${S.goods[g].join(",")})` }), h("span", { class: "lg-n" }, g), h("span", { class: "lg-c" }, k)))));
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
        c = ((x + y) >> 2) & 1 ? hc : mix(pal[id], hc, st >= 3 && st <= KINDS.length ? 0.4 : 0.55);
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
  // the map stays put on the screen as the panes around it change (the explorer folded away, a split dragged): when
  // the canvas's edge moves, the map moves the other way by as much, so it reads as a background under them
  let edge = null;
  const resize = () => {
    const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    if (edge && M.W) { M.x += edge.left - r.left; M.y += edge.top - r.top; }
    edge = { left: r.left, top: r.top };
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
    : S.mode === "goods" && p.good ? `<span class="hi">${esc(p.good)}</span> <span class="sub">${S.goodOn === p.good ? "click for every good" : "click to show only it"}</span><br>`
    : S.mode === "dev" && p.dev ? `<span class="hi">${p.dev} development</span><br>`
    : S.mode === "releases" && c?.rl?.length ? `<span class="hi">${c.rl.slice().sort((a, b) => a[0] - b[0]).map(([i, k]) => esc(S.meta.releases[i]) + (k === "r" ? " <span class=\"sub\">(rework)</span>" : "")).join(" · ")}</span><br>` : "";
  const selected = S.byKey?.get(S.mission)?.m;
  const fp = S.isolated && S.hl.has(id) ? [S.isolated] : S.footprint ? S.fpIndex?.get(id) : selected && S.hl.has(id)
    ? KINDS.filter((k) => mapIds(selected, k).includes(id)).map((kind) => ({ m: selected, kind })) : null;
  tip.innerHTML = `<b>${esc(p.name)}</b>${DEBUG ? ` <span class="sub">#${id}</span>` : ""}<br>` + modeLine +
    `<span class="sub">${esc([S.names[p.area], S.names[p.region]].filter(Boolean).join(", "))}</span><br>` +
    (c ? `${esc(c.n)} ${own ? `· <span class="hi">${countText(p.owner)} missions</span>` : c.s.length ? "· generic missions" : "· no missions"}` : p.kind === "W" ? "Wasteland" : "Uncolonized") +
    (fp?.length ? `<div class="fp">${fp.slice(0, 8).map((x) => `<div><span class="sw ${x.kind}"></span>${fmt(stripCodes(x.m.t))}${x.section ? " · " + esc(stripCodes(x.section)) : ""} <span class="sub">${esc(x.label || provinceRole(x.m, id, x.kind))}</span></div>`).join("")}${fp.length > 8 ? `<div class="sub">+${fp.length - 8} more</div>` : ""}</div>` :
      S.heat[id] ? `<br><span class="sub">Wanted by ${S.heat[id]} countr${S.heat[id] > 1 ? "ies" : "y"} · right-click for which</span>` : "");
  tip.hidden = false;
  const r = $("#map-wrap").getBoundingClientRect();
  tip.style.left = Math.max(4, Math.min(e.clientX - r.left + 16, r.width - tip.offsetWidth - 8)) + "px";
  const below = e.clientY - r.top + 16;
  tip.style.top = (below + tip.offsetHeight > r.height - 8 ? Math.max(4, e.clientY - r.top - tip.offsetHeight - 12) : below) + "px";
}

// the trade goods mode: one good shown (its provinces in colour), or every good again
function chooseGood(g) {
  S.goodOn = g && S.goodOn !== g ? g : "";
  render(true);
  legend();
}

function click(e) {
  $("#provcard").hidden = true;
  const id = idAt(e.clientX, e.clientY);
  const p = S.prov.get(id);
  if (S.mode === "goods") { chooseGood(p && S.goods[p.good] ? p.good : ""); return; }  // (a click picks its good)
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
  // (each mission once);
  // then every country with a mission naming it, each with its missions in full (a tree several countries share is
  // under each of them), and the trees nobody has at the start after them
  const p = S.prov.get(id);
  const card = $("#provcard");
  const nb = (await namedBy())[id] || [];
  const owners = seriesOwners();
  const loaded = new Map((S.all || []).map((s) => [s.k, s]));
  const groups = new Map();
  const per = KINDS.map(() => 0);
  for (const [i, rank, ...extra] of nb) {
    const [s, k, t] = S.search[i];
    for (const r of [rank, ...extra]) per[r]++;
    const os = owners.get(s) || [];
    for (const g of os.length ? os : [`~${s}`]) {
      if (!groups.has(g)) groups.set(g, { tag: os.length ? g : null, items: [], label: os.length ? null : seriesLabel(s) });
      groups.get(g).items.push({ s, k, t, kind: KINDS[rank], roles: [rank, ...extra].map((r) => KINDS[r]) });
    }
  }
  for (const g of groups.values()) g.items.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const c = p.owner ? S.countries[p.owner] : null;
  const n = (k, one, many, what) => h("div", { class: "pc-n" }, h("span", { class: `sw ${k}` }),
    `${per[KINDS.indexOf(k)] || "No"} mission${per[KINDS.indexOf(k)] === 1 ? ` ${one}` : `s ${many}`} ${what}`);
  const body = h("div", { class: "pc-body" });
  card.innerHTML = "";
  add(card,
    h("div", { class: "pc-header" },
      h("div", { class: "pc-h" },
        h("div", { class: "pc-title" }, h("h3", {}, p.name),
          c ? countryChip(p.owner) : h("span", { class: "sub" }, p.kind === "W" ? "Wasteland" : "Uncolonized")),
        h("button", { class: "xbtn sm", title: "Close (Esc)", "aria-label": "Close", onclick: () => (card.hidden = true) }, "✕")),
      h("div", { class: "sub" }, [S.names[p.area], S.names[p.region], S.names[p.superregion]].filter(Boolean).join(" · "))),
    body);
  add(body,
    h("div", { class: "pc-counts" },
      n("hold", "requires", "require", "a holding"), n("claim", "claims", "claim", "it"),
      per[KINDS.indexOf("eligible")] > 0 && n("eligible", "may", "may", "require ownership"),
      per[KINDS.indexOf("exclude")] > 0 && n("exclude", "restricts", "restrict", "its owner"),
      per[KINDS.indexOf("improve")] > 0 && n("improve", "builds", "build", "it up"),
      per[KINDS.indexOf("site")] > 0 && n("site", "lists", "list", "a possible build site"),
      per[KINDS.indexOf("interest")] > 0 && n("interest", "has", "have", "another interest here"),
      n("mention", "mentions", "mention", "it")),
    // by country name; trees nobody has at the start after them
    ...[...groups.values()].sort((a, b) => !a.tag - !b.tag || (a.tag ? (S.countries[a.tag]?.n || a.tag).localeCompare(S.countries[b.tag]?.n || b.tag) : a.label.localeCompare(b.label)))
      .map((g) => h("div", { class: "grp" + (g.tag && g.tag === S.tag ? " cur" : "") },
      h("div", { class: "grp-h" + (g.tag ? " go" : ""), onclick: () => g.tag && (location.hash = `#${g.tag}`) },
        g.tag ? flagImg(g.tag) : null, g.tag ? S.countries[g.tag]?.n || g.tag : g.label),
      ...g.items.map((it) => h("div", { class: "m" + (g.tag ? " go" : ""), title: it.roles.map((k) => {
        const m = loaded.get(it.s)?.missions.find((mission) => mission.k === it.k);
        return m ? provinceRole(m, id, k) : KIND_TIP[k];
      }).join(" · "), onclick: () => g.tag && (location.hash = `#${g.tag}/${it.k}`) },
        h("span", { class: `sw ${it.kind}` }), h("span", { html: fmt(it.t) }), h("span", { class: "kw" }, it.roles.map((k) => KIND_WORD[k]).join(" · ")))))),
  );
  card.hidden = false;
  const cur = $(".grp.cur", body);  // the open country's missions, in the middle of the list
  if (cur) body.scrollTop = cur.offsetTop - Math.max(0, body.clientHeight - cur.offsetHeight) / 2;
  const r = $("#map-wrap").getBoundingClientRect();
  card.style.left = Math.max(8, Math.min(e.clientX - r.left + 12, r.width - card.offsetWidth - 8)) + "px";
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
  { k: "style", multi: true, all: "All playstyles", aria: "Playstyle",
    tip: "Countries whose missions lean into a style of play. Pick several to require all of them.", of: (c) => c.overview?.labels || [], name: (r) => r,
    order: (a, b) => S.meta.playstyles.order?.indexOf(a) - S.meta.playstyles.order?.indexOf(b) || a.localeCompare(b), when: () => !!S.meta?.playstyles },
  { k: "cg", all: "All cultures", aria: "Culture group", tip: "Countries of one culture group", of: (c) => (c.cg ? [c.cg] : []), name: (g) => S.names[g] || g,
    order: (a, b) => (S.names[a] || a).localeCompare(S.names[b] || b) },
  { k: "rl", all: "All releases", aria: "Release", tip: "Countries whose missions were added or reworked in one release", of: (c) => (c.rl || []).map(([i]) => S.meta.releases?.[i]).filter(Boolean),
    name: (r) => r, order: (a, b) => S.meta.releases.indexOf(a) - S.meta.releases.indexOf(b), when: () => !!S.meta?.releases?.length },
];
function filtering() { return S.filt.kinds.size > 0 || SELECTS.some((x) => !!S.filt[x.k].length); }
function passes(t, skip = "") {
  const c = S.countries[t], f = S.filt;
  if (!c) return false;
  if (skip === "all") return true;
  if (skip !== "kinds" && f.kinds.size) {  // every chip on: each narrows further
    const ks = kindsOf(c);
    for (const k of f.kinds) if (!ks.includes(k)) return false;
  }
  for (const x of SELECTS) if (skip !== x.k && f[x.k].length) {
    const values = x.of(c);
    if (x.multi ? !f[x.k].every((v) => values.includes(v)) : !values.includes(f[x.k])) return false;
  }
  return true;
}
function filterKey() { return [...S.filt.kinds].sort().join(",") + "|" + SELECTS.map((x) => S.filt[x.k]).join("|"); }

function setupFilters() {
  const btn = $("#filter-btn"), box = $("#filters");
  if (S.filt.kinds.delete("magic")) S.filt.kinds.add("project").add("spells");  // (one chip before: both now)
  S.filt.style = [...new Set(S.filt.style.map((x) => x === "Army" ? "Military" : x))];
  for (const k of [...S.filt.kinds]) if (!KIND_CHIPS.some(([x]) => x === k)) S.filt.kinds.delete(k);
  btn.onclick = () => { box.hidden = !box.hidden; btn.setAttribute("aria-expanded", String(!box.hidden)); };
  const sels = $("#f-sels");
  for (const x of SELECTS) {
    if (x.multi) {
      const available = new Set(Object.values(S.countries).flatMap(x.of));
      S.filt[x.k] = S.filt[x.k].filter((v) => available.has(v));
    }
    if (x.when && !x.when()) { S.filt[x.k] = x.multi ? [] : ""; continue; }
    sels.append(h("span", { class: "selw" },
      dropdown(`f-${x.k}`, x.aria, (v) => { S.filt[x.k] = v; filtersChanged(); }, x.multi, x.tip),
      h("button", { id: `f-${x.k}-x`, class: "sel-x", title: "Clear", "aria-label": `Clear: ${x.all.toLowerCase()}`, hidden: true,
        onclick: () => { S.filt[x.k] = x.multi ? [] : ""; filtersChanged(); } }, "✕")));
  }
  filterControls();
}
function filtersChanged() {
  store.set("filt", { kinds: [...S.filt.kinds], style: S.filt.style, cg: S.filt.cg, rl: S.filt.rl });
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
    const dd = $(`#f-${x.k}`);
    if (!dd) continue;
    const counts = new Map();
    // Keep all rows in place while ticking a playstyle. Counts include the current intersection.
    if (x.multi) for (const t of own) for (const v of x.of(S.countries[t])) counts.set(v, 0);
    for (const t of own) if (passes(t, x.multi ? "" : x.k)) {
      for (const v of x.of(S.countries[t])) counts.set(v, (counts.get(v) || 0) + 1);
    }
    const cur = S.filt[x.k];
    const opts = [["", x.all, null], ...[...counts.entries()].sort((a, b) => x.order(a[0], b[0])).map(([v, n]) => [v, x.name(v), n])];
    if (!x.multi && cur && !counts.has(cur)) opts.push([cur, x.name(cur), 0]);
    dd.setOptions(opts, cur);
    $(`#f-${x.k}-x`).hidden = !cur.length;
  }
  // the button lights up while filters are on (no count: its width never changes)
  const on = [...[...S.filt.kinds].map((k) => KIND_CHIPS.find((x) => x[0] === k)?.[1]), ...SELECTS.filter((x) => S.filt[x.k].length).flatMap((x) => x.multi ? S.filt[x.k] : x.name(S.filt[x.k]))];
  $("#filter-btn").classList.toggle("on", on.length > 0);
  $("#filter-btn").title = on.length ? `Filters on: ${on.join(", ")}` : "Narrow the list, the search and the Missions map by kind of country, culture, release and playstyle";
}

function buildBrowse() {
  const box = $("#browse");
  box.innerHTML = "";
  const all = Object.entries(S.countries).filter(([t]) => listed(t));
  const entries = all.filter(([t]) => passes(t));
  if (filtering()) {
    box.append(h("div", { class: "fsum" }, `${entries.length} of ${all.length} countries shown`,
      h("button", { class: "link", onclick: () => { S.filt.kinds.clear(); for (const x of SELECTS) S.filt[x.k] = x.multi ? [] : ""; filtersChanged(); } }, "Clear filters")));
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
const TOP = DEBUG ? 18 : 8;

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
  if (!sameCountry) { S.phaseOn = new Map(); S.phaseMenu = false; S.mission = null; closeWin("mission", false); }
  if (missionKey) setTab("tree");
  $("#panel").hidden = false; $("#split-panel").hidden = false;
  $("#flag").onerror = () => { $("#flag").style.visibility = "hidden"; };
  if (c.nf) { $("#flag").removeAttribute("src"); $("#flag").style.visibility = "hidden"; }
  else { $("#flag").src = `flags/${tag}.png`; $("#flag").style.visibility = "visible"; }
  $("#country-name").textContent = c.n;
  const base = ownBase(c), cont = c.cn.filter(([k]) => !S.series[k]?.generic || DEBUG);
  const generic = c.s.filter((k) => S.series[k]?.generic);
  const showGeneric = !DEBUG || $("#show-generic").checked || (!base.length && !cont.length);
  const showMaybe = DEBUG && $("#show-maybe").checked;
  const keys = [...base, ...(showGeneric ? generic : []), ...cont.map((x) => x[0]), ...(showMaybe ? c.m : [])];
  const nm = listed(tag) && shownCount(tag) ? countText(tag) : "";  // the same count as the sidebar and the map
  $("#country-sub").innerHTML = [esc(DEBUG ? tag : ""),
    `<b>${nm ? `${nm} missions` : "generic missions only"}</b>`].filter(Boolean).join(" · ");
  const data = (await loadSeries([...new Set(keys)])).filter(Boolean);
  if (S.tag !== tag) return;
  const byK = new Map(data.map((d) => [d.k, d]));
  const contOf = new Map(cont.map(([k, l, via]) => [k, { l, via }]));
  S.all = data.map((d) => ({ ...d, cont: contOf.get(d.k) || null, maybe: showMaybe && c.m.includes(d.k) && !c.s.includes(d.k) && !contOf.has(d.k) }));

  // phases: the continuations, grouped by what unlocks them
  const ph = new Map();
  for (const [k, l, via] of cont) { if (!byK.has(k)) continue; if (!ph.has(l)) ph.set(l, { l, via, keys: [] }); ph.get(l).keys.push(k); }
  // An origin can have several outcomes. Keep shared missions in each preview
  // without duplicating their data, search entries or overview chapters.
  S.plan = c.previewPlan;
  S.phases = S.plan ? S.plan.sections.flatMap((section) =>
    section.choices.map((choice) => ({ ...choice, section }))) : [...ph.values()].flatMap((p) => {
    const unlocks = c.phaseUnlocks?.[p.l];
    if (unlocks) {
      const names = [...new Set(p.keys.flatMap((k) => unlocks[k]))];
      const keys = p.keys.filter((k) => !unlocks[k].length);
      const joint = p.keys.filter((k) => unlocks[k].length > 1);
      return [{ ...p, origin: p.l, keys, joint, unlocks }, ...names.map((l) => ({
        l, origin: p.l, requires: p.l, keys: p.keys.filter((k) => unlocks[k].length === 1 && unlocks[k][0] === l),
      }))];
    }
    const variants = c.phaseVariants?.[p.l];
    return variants ? Object.entries(variants).map(([name, keys]) => ({
      ...p, origin: p.l, l: p.l + " · " + name, keys: keys.filter((k) => byK.has(k)),
    })) : [p];
  });
  for (const p of S.phases) {
    p.excludes = new Set(p.remove || c.phaseExcludes?.[p.l] || []);
    p.slotGroup = c.phaseSlots?.[p.l];
    p.patch = c.phasePatches?.[p.l];
    p.alsoNeeds = c.phaseAlsoNeeds;
    const parent = c.phaseRequires?.[p.l];
    if (parent && ph.has(parent)) {
      p.requires = parent;
      p.replaces = c.phaseReplaces?.[p.l];
    }
  }
  preparePhases(c);
  // Reserve room for each preview so switching branches preserves the scroll position.
  const layouts = [treeGrid(shownSeries([])), ...S.phases.map((p) => treeGrid(shownSeries([p])))];
  for (const path of S.plan?.paths || []) layouts.push(treeGrid(shownSeries(S.phases.filter((p) => path.includes(p.l)))));
  if (c.phaseUnlocks) layouts.push(treeGrid(shownSeries(S.phases)));
  S.bounds = { min: Math.min(...layouts.map((g) => g.min)), max: Math.max(...layouts.map((g) => g.max)) };
  if (!sameCountry || !S.phaseOn.size) defaultPhases();
  if (missionKey) revealPhase(missionKey, false);
  applyPhases();
  overviewInfo(tag);
  countryInfo(tag);
  magicInfo(tag);
  disastersInfo(tag);
  relationsInfo(tag);
  settleTab();
  if (!sameCountry && !missionKey) {
    const first = Math.min(...S.shown.flatMap((s) => s.missions.map((m) => S.grid.rows.get(m))));
    const pane = $("#tree-scroll");
    pane.scrollTop = Number.isFinite(first) ? (first - S.grid.min) * CH : 0;
    pane.scrollLeft = 0;
  }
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
// Compare whole previews once. A conflict can be a slot collision, an explicit
// script exclusion, or a choice of origin, formation or campaign.
function preparePhases(c) {
  const start = S.all.filter((s) => !s.cont && !s.generic);
  for (const p of S.phases) {
    p.series = S.all.filter((s) => p.keys.includes(s.k));
    p.cells = occupancy(p.series);
    p.swaps = !p.origin && start.some((s) => p.excludes.has(s.k) || collides(s, p.cells));
    p.family = c.campaigns?.[p.l] ? "Campaign" : p.l.startsWith("If formed from ") ? "Origin"
      : p.l.startsWith("After forming ") ? "Formation" : "";
  }
  for (const p of S.phases) {
    if (S.plan) {
      // The script determines the available paths, including stages with coincident positions.
      p.conflicts = S.phases.filter((q) => p !== q && ((p.section.none && p.section === q.section)
        || p.section.unless === q.l || q.section.unless === p.l));
      continue;
    }
    // Additive unlocks share their parent's columns, even when requested rows overlap.
    p.conflicts = S.phases.filter((q) => p !== q && !p.replaces && !q.replaces &&
      !(p.patch && p.requires === q.l || q.patch && q.requires === p.l) &&
      !(p.origin && p.origin === q.origin && (p.requires || q.requires)) && (
      (p.family && p.family === q.family) || q.keys.some((k) => p.excludes.has(k)) ||
      p.keys.some((k) => q.excludes.has(k)) || q.series.some((s) => collides(s, p.cells))));
  }
}

function defaultPhases() {
  // Formables without a base tree open on the first compatible set.
  if (S.all.some((s) => !s.cont && !s.generic)) return;
  for (const p of S.phases) {
    if (!(p.origin && p.requires) && !p.swaps && !p.conflicts.some((q) => S.phaseOn.get(q.l)) && (!p.requires || S.phaseOn.get(p.requires)))
      S.phaseOn.set(p.l, true);
  }
}
function refreshPhases() {
  applyPhases();
  if (S.mission && !S.byKey.has(S.mission)) location.hash = `#${S.tag}`;
}
function togglePhase(l, on, relayout = true) {
  const phase = S.phases.find((p) => p.l === l);
  if (on) for (const parent of phase.needs || (phase.requires ? [phase.requires] : []))
    togglePhase(parent, true, false);
  S.phaseOn.set(l, on);
  if (on) for (const p of phase.conflicts) S.phaseOn.set(p.l, false);
  // A project may need several earlier discoveries, in any source order.
  const available = (p) => (p.needs || (p.requires ? [p.requires] : [])).every((name) =>
    S.phaseOn.get(name) && available(S.phases.find((q) => q.l === name)));
  for (const p of S.phases) if (S.phaseOn.get(p.l) && !available(p)) S.phaseOn.set(p.l, false);
  if (relayout) refreshPhases();
}
function revealPhase(mission, relayout) {
  const key = S.all.find((s) => s.missions.some((m) => m.k === mission))?.k;
  if (!key) return;
  if (S.plan) {
    const extra = S.plan.bonus.find((b) => b.keys.includes(key));
    if (extra) {
      for (const name of extra.needs) togglePhase(name, true, false);
      if (relayout) refreshPhases();
      return;
    }
    const blocking = S.phases.find((p) => p.excludes.has(key) && S.phaseOn.get(p.l));
    if (blocking) return togglePhase(blocking.l, false, relayout);
  }
  const swap = S.phases.find((p) => (p.replaces === key || p.patch?.includes(key)) && S.phaseOn.get(p.l));
  if (swap) return togglePhase(swap.l, false, relayout);
  const parent = S.phases.find((p) => p.joint?.includes(key));
  if (parent) {
    for (const name of parent.unlocks[key]) togglePhase(name, true, false);
    if (relayout) refreshPhases();
    return;
  }
  const phase = S.phases.find((p) => p.keys.includes(key));
  if (phase?.alsoNeeds?.[key]) togglePhase(phase.alsoNeeds[key], true, false);
  if (phase) togglePhase(phase.l, true, relayout);
}
function shownSeries(active) {
  const replaced = new Set(active.flatMap((p) => p.patch || (p.replaces ? [p.replaces] : [])));
  const on = active.flatMap((p) => p.keys.filter((k) => !replaced.has(k) &&
    (!p.alsoNeeds?.[k] || active.some((q) => q.l === p.alsoNeeds[k]))));
  for (const p of active) for (const key of p.joint || []) {
    if (p.unlocks[key].every((name) => active.some((q) => q.l === name))) on.push(key);
  }
  for (const extra of S.plan?.bonus || []) {
    if (extra.needs.every((name) => active.some((p) => p.l === name))) on.push(...extra.keys);
  }
  const phased = S.all.filter((s) => on.includes(s.k));
  const occ = occupancy(active.filter((p) => !p.origin && !p.section).flatMap((p) => p.series.filter((s) => on.includes(s.k))));
  const kept = S.all.filter((s) => !s.cont && !active.some((p) => p.excludes.has(s.k)) && !collides(s, occ));
  // A later tree can also displace the ordinary generic missions in its columns.
  return [...kept.filter((s) => !s.generic || !phased.some((p) => p.slot === s.slot &&
    (p.missions[0]?.pos || 1) <= (s.missions.at(-1)?.pos || 0))), ...phased];
}
function applyPhases() {
  S.shown = shownSeries(S.phases.filter((p) => S.phaseOn.get(p.l)));
  S.grid = treeGrid(S.shown);
  S.grid.min = Math.min(S.grid.min, S.bounds.min);
  S.grid.max = Math.max(S.grid.max, S.bounds.max);
  layoutTree();
  phaseBar();
  if (S.footprint) setFootprint(true);
}
// Radio groups are safe only for interchangeable choices. Two groups that
// overlap in just some combinations remain independently switchable.
function phaseGroups() {
  if (S.plan) return S.plan.sections.filter((s) => (!s.when || S.phaseOn.get(s.when)) &&
    (!s.unless || !S.phaseOn.get(s.unless))).map((s) => ({
      title: s.title, radio: !!s.none, none: s.none, choices: S.phases.filter((p) => p.section === s),
    }));
  const groups = new Map();
  for (const p of S.phases) {
    if (p.replaces) continue;
    const key = p.slotGroup || [p, ...p.conflicts].map((q) => S.phases.indexOf(q)).sort().join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const buckets = new Map();
  for (const group of groups.values()) {
    const p = group[0];
    const title = group.length > 1 ? (p.family || "Branch") : p.requires ? "Linked missions"
      : p.swaps ? "Replacements" : p.conflicts.length ? "Overlapping branches" : "Additional missions";
    const id = group.length > 1 ? p : title;
    if (!buckets.has(id)) buckets.set(id, { title, choices: [], radio: group.length > 1 });
    buckets.get(id).choices.push(...group);
  }
  // Keep checkbox chains in order, including later chapters of a progression.
  const linked = buckets.get("Linked missions")?.choices || [];
  function descendants(parent) {
    const children = linked.filter((q) => q.requires === parent.l);
    for (const child of children) linked.splice(linked.indexOf(child), 1);
    return children.flatMap((child) => [child, ...descendants(child)]);
  }
  for (const b of buckets.values()) {
    if (b.radio || b.title === "Linked missions") continue;
    const ordered = b.choices.flatMap((p) => [p, ...descendants(p)]);
    if (ordered.length > b.choices.length) b.title = "Progression";
    b.choices = ordered;
  }
  return [...buckets.values()].filter((b) => b.choices.length);
}

// The country pane can move without changing its width. Measure the space
// beside it on viewport changes as well as when the user drags a divider.
function placePhaseMenu() {
  const bar = $("#phases");
  if (!bar.offsetWidth) return;
  const box = bar.getBoundingClientRect();
  const space = box.left - $("#split-panel").offsetWidth;
  const beside = space >= 320;
  bar.classList.toggle("beside", beside);
  bar.style.setProperty("--phase-width", Math.min(390, space - 6) + "px");
  const room = window.innerHeight - (beside ? box.top : box.bottom) - 6;
  const height = beside ? room : Math.min(room, Math.max(160, room * 0.48));
  bar.style.setProperty("--phase-height", Math.max(0, height) + "px");
}

function phaseBar() {
  const bar = $("#phases");
  const focus = document.activeElement?.dataset.focus;
  const scrolled = $(".phase-list", bar)?.scrollTop || 0;
  bar.replaceChildren();
  bar.hidden = !S.phases.length;
  if (!S.phases.length) return;
  const active = S.phases.filter((p) => S.phaseOn.get(p.l));
  const { campaigns, phaseSlots } = S.countries[S.tag];
  const root = active.find((p) => p.section?.none);
  const paths = S.plan?.paths;
  const path = paths?.length === 1 ? paths[0] : paths?.find((names) => names.includes(root?.l));
  const total = (series) => series.reduce((n, s) => n + s.missions.length, 0);
  const swaps = S.phases.filter((p) => p.replaces);
  const title = campaigns ? "Campaigns" : "Unlocked missions";
  const trigger = h("button", { class: "phase-trigger", "aria-controls": S.phaseMenu ? "phase-menu" : null, "aria-expanded": String(S.phaseMenu),
    "data-focus": "trigger", onclick: (e) => { e.stopPropagation(); S.phaseMenu = !S.phaseMenu; phaseBar(); } },
    title, h("span", { class: "n" },
      phaseSlots ? active.filter((p) => p.slotGroup).length + "/2 slots" :
      S.plan?.sections[0].none ? (root?.l || "Start") :
      swaps.length ? (active.length ? "Preview" : `${S.phases.length - swaps.length} outcomes`) :
      active.length ? `${active.length} of ${S.phases.length}` : `${S.phases.length} hidden`), h("span", { class: "caret" }));
  add(bar, trigger, h("span", { class: "phase-total" }, total(S.shown) + " shown"));
  if (!S.phaseMenu) { if (focus) trigger.focus({ preventScroll: true }); return; }
  const list = h("div", { class: "phase-list" });
  const row = (p, group, name) => {
    const on = p ? !!S.phaseOn.get(p.l) : !group.choices.some((q) => active.includes(q));
    const action = () => {
      if (p) togglePhase(p.l, !on);
      else {
        for (const q of group.choices) togglePhase(q.l, false, false);
        refreshPhases();
      }
    };
    const input = h("input", { type: group.radio ? "radio" : "checkbox", name, checked: on,
      "data-focus": p ? "p" + S.phases.indexOf(p) : name, onchange: action,
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.click(); } } });
    if (group.slot) {
      const target = p ? regionName(p) : "No region";
      const text = target + " · Slot " + group.slot;
      input.setAttribute("aria-label", text);
      return h("label", { title: text, onmouseenter: () => p && glowSeries(p.keys, true),
        onmouseleave: () => p && glowSeries(p.keys, false) }, input);
    }
    if (!p) return h("label", { class: "trow all" }, input, group.none || (campaigns ? "No active campaign" : "None selected"));
    const title = group.prefix ? p.l.slice(group.prefix.length) : campaigns?.[p.l] ? p.l.replace(/^With the estate agenda “(.+) Campaign”$/, "$1")
      : p.requires && group.choices.some((q) => q.l === p.requires) ? p.l.split(" · ")[0] : p.l;
    const label = h("span", {}, h("span", { html: fmt(title) }));
    const hints = p.hint ? [p.hint] : [];
    if (campaigns?.[p.l]) hints.push(campaigns[p.l]);
    if (p.replaces) {
      const before = S.all.find((s) => s.k === p.replaces)?.missions[0]?.t;
      hints.push(`After Phoenix Downed, swap “${before}” for “${p.series[0].missions[0].t}”.`);
    }
    if (p.joint?.length) hints.push("Selecting both unlocks also reveals “" + S.all.find((s) => s.k === p.joint[0]).missions[0].t + "”.");
    if (p.swaps && !p.section) hints.push("Replaces starting missions");
    const displaced = p.section ? [] : p.conflicts.filter((q) => active.includes(q) && !(group.radio && group.choices.includes(q)));
    const warning = displaced.length ? (p.slotGroup ? "Moves this region from the other slot" : "Hides " + displaced.map((q) => q.l).join(", ")) : "";
    if (warning) input.setAttribute("aria-description", warning);
    for (const hint of hints) add(label, h("small", { class: "campaign-need" }, hint));
    const n = total(p.series.filter((s) => !p.alsoNeeds?.[s.k] || S.phaseOn.get(p.alsoNeeds[s.k])));
    return h("label", { class: "trow" + (p.requires ? " dependent" : ""), title: DEBUG ? p.keys.join("\n") : warning || null,
      onmouseenter: () => glowSeries(p.keys, true), onmouseleave: () => glowSeries(p.keys, false) },
      input, label, h("span", { class: "n" }, h("span", { class: "swap" }, warning ? "↔" : ""), p.replaces || p.patch ? "Swap" : n + (n === 1 ? " mission" : " missions")));
  };
  const groups = phaseGroups();
  const regionName = (p) => p.l.split(" · ").at(-1).replace(/^“|”$/g, "");
  // Pair the slots by the script's exclusion, independent of localization and file order.
  const slots = ["one", "two"].map((key) => groups.find((g) => g.choices[0].slotGroup === key));
  const pairs = phaseSlots && slots[0] && slots[1] && slots[0].choices.map((a) =>
    [a, slots[1].choices.find((b) => a.conflicts.includes(b))]);
  const paired = pairs && pairs.length === slots[1].choices.length && pairs.every(([, b]) => b);
  if (paired) {
    const cells = (pair) => slots.map((group, i) => row(pair[i], { ...group, slot: i + 1 }, "slot" + i));
    pairs.sort(([a], [b]) => regionName(a).localeCompare(regionName(b)));
    add(list, h("section", { class: "phase-regions", role: "group", "aria-label": "Expansion targets" },
      h("div", { class: "phase-heading" }, "Region", h("span", {}, "Slot 1"), h("span", {}, "Slot 2")),
      h("div", { class: "trow all" }, "None", cells([])),
      pairs.map((pair) => h("div", { class: "trow" }, regionName(pair[0]), cells(pair)))));
  }
  groups.forEach((group, i) => {
    if (paired && slots.includes(group)) return;
    const name = "phase" + i;
    const prefix = group.choices[0].l.split(" · ")[0] + " · ";
    if (group.radio && group.choices.every((p) => p.l.startsWith(prefix))) {
      group.prefix = prefix;
      const slot = group.choices[0].slotGroup;
      group.title = slot ? (slot === "one" ? "First region" : "Second region · after Dominion") : prefix.slice(0, -3);
    }
    const section = h("section", { role: "group", "aria-label": group.title },
      h("div", { class: "phase-heading" }, group.title, group.radio ? " · choose one" : ""),
      group.radio ? row(null, group, name) : null, group.choices.map((p) => [
        row(p, group, name),
        ...swaps.filter((q) => q.requires === p.l && S.phaseOn.get(p.l)).map((q) => row(q, { choices: [q] }, q.l)),
      ]));
    add(list, section);
  });
  for (const bonus of S.plan?.bonus || []) {
    if (!bonus.needs.some((name) => S.phaseOn.get(name))) continue;
    const visible = bonus.needs.every((name) => S.phaseOn.get(name));
    add(list, h("div", { class: "campaign-intro phase-bonus" },
      (visible ? "Also shown" : "Unlock") + " · " + bonus.title + " with " + bonus.needs.join(" and ")));
  }
  const canAll = S.phases.length > 1 && S.phases.every((p) => !p.conflicts.length);
  const showAll = S.plan ? path?.some((name) => !S.phaseOn.get(name)) : canAll && active.length < S.phases.length;
  const bulk = !campaigns && S.phases.length > 1 ? h("button", { class: "link", "data-focus": "bulk", disabled: !showAll && !active.length,
      onclick: () => {
        if (S.plan) S.phaseOn = new Map(showAll ? path.map((name) => [name, true]) : []);
        else for (const p of S.phases) togglePhase(p.l, showAll, false);
        refreshPhases();
      } },
      showAll ? (S.plan?.sections[0].none ? "Full tree" : "Show all") : "Clear choices") : null;
  const head = h("div", { class: "phase-head" }, h("strong", {}, title), bulk,
    h("button", { class: "xbtn sm", "aria-label": "Close " + title.toLowerCase(),
      onclick: () => { S.phaseMenu = false; phaseBar(); } }, "✕"));
  const note = h("div", { class: "phase-note", hidden: true });
  const explain = (e) => {
    const warning = e.target.closest(".trow")?.querySelector("input")?.getAttribute("aria-description");
    note.hidden = !warning;
    note.textContent = warning || "";
  };
  const intro = phaseSlots ? h("div", { class: "campaign-intro" }, "Start in your capital region. Dominion opens a second slot. Finish a region to choose another. Each region can be completed once.")
    : campaigns ? h("div", { class: "campaign-intro" }, "Choose an estate agenda after finishing your current campaign. Each campaign can be completed once.") : null;
  if (intro) list.prepend(intro);
  const menu = h("div", { id: "phase-menu", class: "menu", role: "region", "aria-label": title,
    onmouseover: explain, onfocusin: explain, onmouseleave: () => { note.hidden = true; }, onclick: (e) => e.stopPropagation() },
    head, list, note);
  add(bar, menu);
  placePhaseMenu();
  list.scrollTop = scrolled;
  if (focus) $(`[data-focus="${focus}"]`, bar)?.focus({ preventScroll: true });
}
function glowSeries(keys, on) { for (const [, v] of S.byKey) v.el.classList.toggle("chain", on && keys.includes(v.s.k)); }

const TABS = ["overview", "tree", "origins", "relations", "magic", "disasters"];
function setTab(t) {
  S.tab = t;
  store.set("tab", t);
  showTab(t);
}
function showTab(t) {
  for (const b of $$("#panel-tabs button")) b.setAttribute("aria-selected", String(b.dataset.tab === t));
  for (const x of TABS) $(`#tab-${x}`).hidden = x !== t;
  $(`#panel-tabs [data-tab="${t}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });  // (a narrow panel: the open tab in view)
}
// a tab with nothing for this country is greyed out, never gone; the preferred tab shows when it has something
function tabState(key, has, title) {
  const b = $(`#panel-tabs [data-tab="${key}"]`);
  b.setAttribute("aria-disabled", String(!has));  // (not `disabled`: a disabled button gets no pointer, so no tip)
  b.dataset.tip = title;
}
const tabOff = (b) => !b || b.getAttribute("aria-disabled") === "true";
// a row that scrolls sideways when it overflows: a mouse wheel turns into sideways scrolling, and it can be
// dragged (a drag of a few pixels isn't a click on the tab under it)
let tabsDragged = false;
function sideScroll(el) {
  const left = $("#tabs-left"), right = $("#tabs-right");
  const updateArrows = () => {
    left.hidden = el.scrollLeft < 1;
    right.hidden = el.scrollWidth - el.clientWidth - el.scrollLeft < 1;
  };
  left.onclick = () => el.scrollBy({ left: -el.clientWidth * .75, behavior: "smooth" });
  right.onclick = () => el.scrollBy({ left: el.clientWidth * .75, behavior: "smooth" });
  el.addEventListener("scroll", updateArrows);
  new ResizeObserver(updateArrows).observe(el);
  document.fonts.ready.then(updateArrows);
  el.addEventListener("wheel", (e) => {
    if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    el.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  let x0 = null, s0 = 0;
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button === 0 && el.scrollWidth > el.clientWidth) { x0 = e.clientX; s0 = el.scrollLeft; tabsDragged = false; }
  });
  window.addEventListener("pointermove", (e) => {
    if (x0 === null) return;
    if (Math.abs(e.clientX - x0) > 4) { tabsDragged = true; el.classList.add("dragging"); }
    if (tabsDragged) el.scrollLeft = s0 - (e.clientX - x0);
  });
  window.addEventListener("pointerup", () => { x0 = null; el.classList.toggle("dragging", false); setTimeout(() => (tabsDragged = false), 0); });
}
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
  ? h("a", { class: "ref", href: `#${who}/${key}`, title: `Open the mission in ${S.countries[who]?.n || who}'s tree`, html: fmt(n) })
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
// All chapters contribute to the explorer. Keep the overview independent of preview checkboxes.
function overviewInfo(tag) {
  const c = S.countries[tag], ov = c.overview, box = $("#overview-info");
  box.replaceChildren();
  $("#tab-overview").scrollTop = 0;
  const section = (title, ...body) => h("section", { class: "o-sec" }, h("h3", { class: "p-label" }, title), body);
  const story = (text) => h("div", { class: "ov-story" }, text.split(/\n\n/).map((p) => h("p", {}, p)));
  const link = (m) => misRef(m.k, m.t, tag);
  const missions = new Map();
  for (const s of S.all) if (!s.generic && !s.maybe) for (const m of s.missions) missions.set(m.k, [m, s]);
  const entries = [...missions.values()];

  const start = {
    Race: c.race, Culture: stripCodes(c.cul || ""), Religion: stripCodes(c.rel || ""),
    Government: c.gov ? c.gov[0].toUpperCase() + c.gov.slice(1) : "",
  };
  const facts = Object.entries(start).map(([key, value], i) => {
    if (!value) return null;
    const icon = c.art?.[i], group = key === "Culture" && S.names[c.cg];
    return h("div", { class: "ov-fact" },
      icon && h("span", { class: "ov-icon" }, h("img", { alt: "", src: (i === 3 ? "icons/" : "ui/") + icon + ".png" })),
      h("dl", {}, h("dt", {}, key), h("dd", {}, value,
        group && group !== value && h("small", {}, group + " group"))));
  }).filter(Boolean);
  if (facts.length) {
    if (!c.alive) box.append(h("h3", { class: "p-label" }, "Country history"));
    box.append(h("div", { class: "ov-id" }, !c.nf && h("div", { class: "ov-crest" },
      h("div", { class: "ov-shield" }, flagImg(tag, "ov-flag"))), h("div", { class: "ov-facts" }, facts)));
    if (!c.alive) box.append(h("div", { class: "muted ov-note" }, "These defaults can change depending on how the country appears."));
  }
  if (c.openings?.[""]) box.append(h("div", { class: "ov-intro" },
    h("div", { class: "ov-sep", "aria-hidden": "true" }, "✦"), story(c.openings[""])));

  if (ov?.n) {
    const tip = "Provinces the missions ask you to hold that you don't start with, across all paths. Land your subjects hold counts.";
    box.append(h("div", { class: "ov-stats" },
      h("div", {}, h("b", {}, countText(tag)), " missions",
        ov.n > missionRange(tag)[1] && h("small", {}, ov.n + " across all paths")),
      h("div", { "data-tip": tip }, h("b", {}, ov.outside.toLocaleString("en-US")),
        ov.outside === 1 ? " province to take" : " provinces to take", h("small", {}, "beyond your starting land"))));
    const theme = (name) => {
      const proof = ov.proof?.[name];
      const keys = proof?.keys || entries.filter(([m]) => m.topics?.includes(name)).map(([m]) => m.k);
      const n = keys.length, total = proof?.n || ov.n;
      const notes = [
        proof?.to && "Continues as " + S.countries[proof.to].n,
        proof?.branch,
        proof?.reform && "Government benefits · " + proof.reform.map((k) => ({
          is_magocracy: "Magocracy", always_mage: "Mage rulers", always_witch_king: "Witch King rulers",
        })[k]).join(", "),
        name === "Tall" && "Concentrated development with limited territorial goals",
        name === "Wide" && "Large territorial goals, including regional and subject holdings",
        proof?.extent != null && "Estimated expansion · " + proof.extent.toLocaleString("en-US")
          + (proof.extent === 1 ? " province" : " provinces") + " beyond starting borders, including quotas",
      ].filter(Boolean);
      return h("details", { class: "dis ov-topic" },
        h("summary", {}, h("strong", {}, name),
          h("span", { class: "ov-bar", "data-tip": n + " of " + total + (proof ? " missions in this campaign" : " missions across all paths") },
            h("i", { style: "width:" + 100 * n / total + "%" })),
          h("span", { class: "n" }, n + (n === 1 ? " mission" : " missions"))),
        h("div", { class: "body" }, notes.map((text) => h("div", { class: "muted ov-note" }, text)),
          h("ul", {}, keys.map((k) => h("li", {}, missions.has(k) ? link(missions.get(k)[0])
            : misRef(k, S.missionTitles?.get(k) || k, proof.to))))));
    };
    if (ov.labels.length) box.append(section("Playstyle", ov.labels.map(theme)));
    else {
      const frequent = Object.keys(ov.counts).sort((a, b) => ov.counts[b] - ov.counts[a] || a.localeCompare(b)).slice(0, 3);
      if (frequent.length) box.append(section("Mission themes", frequent.map(theme)));
    }
  }

  // Group repeated checks, but keep the source mission and the optional outcome distinct.
  const chapters = new Map();
  for (const [m, s] of entries) {
    const chapter = s.cont?.l || "";
    for (const [field, target, kind, event, race] of m.identity || []) {
      if (start[field] === target || (target === "Non-tribal" && start.Government && start.Government !== "Tribal")) continue;
      if (!chapters.has(chapter)) chapters.set(chapter, new Map());
      const group = chapters.get(chapter), key = JSON.stringify([field, target]);
      if (!group.has(key)) group.set(key, { field, target, race, rows: new Map() });
      const rows = group.get(key).rows, id = JSON.stringify([kind, event]);
      if (!rows.has(id)) rows.set(id, { kind, event, s, sources: [] });
      rows.get(id).sources.push(m);
    }
  }
  const sections = [];
  const wording = { Requires: "Required by", Alternative: "One option for", Effect: "Granted by", "Possible effect": "Possible outcome of" };
  for (const chapter of new Set(["", ...S.all.filter((s) => s.cont).map((s) => s.cont.l)])) {
    const groups = chapters.get(chapter), text = chapter && c.openings?.[chapter];
    if (!groups && !text) continue;
    const lines = [];
    for (const { field, target, race, rows } of groups?.values() || []) {
      const subject = race && start.Race !== race ? target + " · " + race : target;
      lines.push(h("div", { class: "ov-change" },
        h("div", {}, h("span", { class: "muted" }, field), h("strong", {}, subject)),
        [...rows.values()].map(({ kind, event, s, sources }) => h("div", {},
          wording[kind] + " ", sources.map((m, i) => [i ? ", " : "", link(m)]),
          event && s.events?.[event]?.t && [" ", eventChip(event, s.events[event].t, s)]))));
    }
    sections.push(h("section", {}, chapter && h("h4", { html: fmt(chapter) }), text && story(text), lines));
  }
  if (sections.length) box.append(h("details", { class: "dis ov-later" },
    h("summary", {}, "Campaign changes", h("span", { class: "n" }, "Spoilers")), h("div", { class: "body" }, sections)));
  tabState("overview", !!box.children.length, "Country background, playstyle and changes during the campaign");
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
  // a bar per project or spell list (closed at first): who gets it and how (a sentence composed by the build: magic.py's
  // `sentence`), then what it does in the mod's own words, then each level (what it needs, folded; the reward and
  // its choice, what the options share said once; the events along the way, folded), the conditions and the story
  // folded last. A spell list: the same sentence, then each spell.
  const c = S.countries[tag], box = $("#magic-info");
  box.innerHTML = "";
  const rows = c.mg || [];
  tabState("magic", !!rows.length, rows.length ? "Its unique magic: projects and spell lists" : "This country has no custom magic projects or spells.");
  if (!rows.length) return;
  S.magic ||= json("data/magic.json").catch(() => ({ p: {}, l: {}, s: {} }));
  const all = await S.magic;
  if (S.tag !== tag) return;
  const ctx = { s: all.s || {} };
  const tree = (t, fold = 3) => renderTree(t, ctx, "effect", 0, fold);
  const cond = (t) => renderTree(t, ctx, "trigger", 0, 3);
  const ev = (e, t) => eventChip(e, t ?? all.s?.events?.[e]?.t);
  const along = (lst, label) => lst?.length ? disclose(label(lst.length),
    h("div", { class: "mg-chips" }, lst.map(([pct, e]) => h("span", { class: "mg-at" }, pct != null ? h("span", { class: "dim" }, `${pct}%`) : null, ev(e))))) : null;
  // a bar per project or spell list, as the Disasters tab's: its name and who gets it; closed, what it holds
  const bar = (name, say, counts, ...body) => h("details", { class: "dzb" },
    h("summary", { onclick: (e) => { if (e.target.closest(".chip, .ref")) e.preventDefault(); } }, h("span", { class: "dz-chev" }),
      h("div", { class: "dz-head" }, h("div", { class: "dz-n", html: fmt(name) }),
        say ? h("p", { class: "dz-who" }, say.w.map(pathToken)) : null,
        counts ? h("div", { class: "dz-gist" }, h("p", { class: "dim" }, counts)) : null)),
    h("div", { class: "dz-body" }, (say?.f || []).length ? h("div", { class: "dz-all" }, say.f.map(pathFold)) : null, ...body));
  const tab = h("div", { class: "dz-tab" });
  for (const [kind, key, , , say] of rows) {
    if (kind === "p" && all.p?.[key]) add(tab, projectCard(all.p[key], say));
    if (kind === "l" && all.l?.[key]) add(tab, listCard(all.l[key], say));
  }
  box.append(tab);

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
    return bar(p.n, say, n > 1 ? `${n} levels` : "One level",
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
    return bar(l.n, say, `${l.spells.length} spell${l.spells.length === 1 ? "" : "s"}`,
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
// the Disasters tab (build: disasters.py, worded by readable.py): a bar per disaster, its own first. A bar's header:
// its name and who can face it; closed, also what triggers it and what it brings. Open: its story (a few lines), then
// its life as steps (triggered by, opens with, while active, ends), then folds (build up, decisions, events).
// All start closed.
async function disastersInfo(tag) {
  const c = S.countries[tag], box = $("#disasters-info");
  box.innerHTML = "";
  const rows = c.ds || [];
  S.disasters ||= json("data/disasters.json").catch(() => ({ dis: {}, s: {} }));
  const all = rows.length ? await S.disasters : { dis: {} };
  if (S.tag !== tag) return;
  tabState("disasters", rows.length > 0, rows.length ? "The disasters it can face, beyond everyone's (civil war, estate coups…)" : "This country has no unique disasters.");
  if (!rows.length) return;
  const ctx = { s: all.s || {} };
  const cond = (t) => renderTree(t, ctx, "trigger", 0, 99);
  const line = (tokens) => h("p", { class: "dz-say" }, ...segs(tokens, ctx));
  const step = (label, ...body) => h("li", {}, h("div", { class: "dz-st" }, label), ...body);
  // "show full conditions" swaps the short list for all of them, in place
  const trigger = (d) => {
    if (d.standing) return line(["Active from the start of the game."]);
    if (!d.when?.length) return line(["Nothing beyond who can face it."]);
    const trig = d.trig_for?.[tag] ?? d.trig;  // (this country's own branch first: another's waits in the full list)
    if (!trig) return cond(d.when);
    const short = cond(trig), full = cond(d.when);
    full.hidden = true;
    const t = h("button", { class: "dz-more", onclick: () => { full.hidden = !full.hidden; short.hidden = !full.hidden; t.textContent = full.hidden ? "Show full conditions" : "Hide full conditions"; } }, "Show full conditions");
    return h("div", {}, short, full, t);
  };
  // its story: a few lines, "more" for the rest (the game fills in the country's name)
  const story = (st) => {
    if (!st) return null;
    const txt = st.t.replace(/\[(Root|ROOT)\.GetName\]/g, c.n);
    const body = h("div", { class: "dz-story" }, txt.split(/\n+/).filter((x) => x.trim()).map((x) => h("p", {}, x)));
    const more = h("button", { class: "dz-more" }, "more");
    const tog = () => { const o = body.classList.toggle("open"); more.textContent = o ? "less" : "more"; };
    more.onclick = tog;
    body.onclick = tog;
    return h("div", { class: "dz-st-w" }, body, h("div", { class: "dz-by" }, more, st.e ? [" · from the event ", ...segs([{ ev: st.e }], ctx)] : null));
  };
  const mods = (d) => d.mod?.length ? h("div", { class: "dz-mods" }, d.mod.map((m) => h("span", { class: "dz-mod" }, ...segs(m.s, ctx))))
    : line(["None"]);
  // how it ends: its own conditions (this country's branch), then what ends it from outside, then its closing event;
  // an endless one: the mod's own words for the way out, then what ends it
  const ends = (d) => {
    const e = d.end_for?.[tag] ?? d.end, by = d.by || [];
    const close = d.close && !by.some((x) => x.ev === d.close) ? ["It closes with the event ", { ev: d.close }, "."] : null;
    if (e?.length && !d.endless)
      return [cond(e), by.length ? line(["It also ends with ", ...by, "."]) : null, close ? line(close) : null];
    const said = d.end_said?.length ? cond(d.end_said) : null;
    if (by.length) return [said, line(["It ends with ", ...by, ...(close ? [". ", ...close] : ["."])])];
    return [said, said ? (close ? line(close) : null) : line(["Only its own events end it", ...(close ? [". ", ...close] : ["."])])];
  };
  const prog = (d) => d.prog.some(([, t]) => t.length) ? h("div", { class: "dz-prog" }, d.prog.filter(([, t]) => t.length).map(([f, t]) =>
    h("div", {}, h("span", { class: `num ${+f < 0 ? "good" : "bad"}` }, `${+f > 0 ? "+" : ""}${f}`), h("span", { class: "dim" }, " a month while:"), cond(t)))) : null;
  const evs = (d) => d.monthly?.length || d.random?.length ? h("div", { class: "mg-chips" },
    d.monthly.map((e) => eventChip(e, all.s?.events?.[e]?.t)),
    d.random.map(([pct, e]) => h("span", { class: "mg-at" }, h("span", { class: "dim" }, `${pct}% of months`), eventChip(e, all.s?.events?.[e]?.t)))) : null;
  const bar = ([k, who], i, list) => {
    const d = all.dis[k];
    if (!d) return null;
    const nMod = d.mod?.length || 0, nDec = d.decs?.length || 0;
    const counts = [nMod ? `${nMod} effect${nMod === 1 ? "" : "s"} while active` : "", nDec ? `${nDec} decision${nDec === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
    return h("details", { class: "dzb" },
      // (a chip or link in the header does its own thing; it doesn't open or close the bar)
      h("summary", { onclick: (e) => { if (e.target.closest(".chip, .ref")) e.preventDefault(); } }, h("span", { class: "dz-chev" }),
        h("div", { class: "dz-head" }, h("div", { class: "dz-n", html: fmt(d.n) }),
          h("p", { class: "dz-who" }, who.w.map(pathToken)),
          h("div", { class: "dz-gist" },
            d.standing ? h("p", {}, h("b", {}, "Triggered by"), " Active from the start of the game.")
              : (d.gist_for?.[tag] ?? d.gist)?.length ? h("p", {}, h("b", {}, "Triggered by"), " ", ...segs(d.gist_for?.[tag] ?? d.gist, ctx)) : null,
            counts ? h("p", { class: "dim" }, counts) : null))),
      h("div", { class: "dz-body" },
        (who.f || []).length ? h("div", { class: "dz-all" }, who.f.map((f) => pathFold({ ...f, l: `${f.l} countries` }))) : null,
        story(d.story),
        h("ol", { class: "dz-rail" },
          step("Triggered by", trigger(d)),
          d.open ? step("Opens with", line(["The event ", { ev: d.open }, "."])) : null,
          step("While active", mods(d)),
          step("Ends", ends(d))),
        h("div", { class: "mg-more" },
          !d.standing && d.pace ? disclose("Build up", h("div", {}, line([d.pace]), prog(d))) : null,
          nDec ? disclose("Decisions", h("ul", { class: "dz-list" }, d.decs.map((x) => h("li", {}, decRef(x.dec, x.n))))) : null,
          evs(d) ? disclose("Events", evs(d)) : null)));
  };
  box.append(h("div", { class: "dz-tab" }, rows.map(bar)));
}

// the Relations tab (build: relations.py): the countries its own missions deal with, then each mission that asks for
// or gives a relation (an alliance, a subject, a marriage, opinion, trust…), in tree order
// A leaf is a phrase with live map/country links. Keep logical operators at
// the level they govern, even when a long list is partially collapsed.
function relationPart(node, top = false) {
  if (Array.isArray(node)) return h("span", { class: "rl-phrase" }, node.map(pathToken));
  if (node.choice) {
    const c = node.choice, series = S.all.find((s) => s.events?.[c.id]?.raw !== undefined);
    const gate = c.requires?.length ? h("div", {}, c.requires.map(pathToken)) :
      c.guard?.length ? disclose("When available", renderTree(c.guard, { s: series || {} }, "trigger")) :
      c.guard ? h("div", {}, "Conditional option") : null;
    return h("div", {}, eventChip(c.id, c.title, series), gate,
      h("div", {}, "Choose “", h("span", { html: fmt(c.name) }), "”"), relationPart(node.body),
      c.influenceYears ? " and " + c.influenceYears + " years of influence" : null);
  }
  if (node.label) {
    const body = relationPart(node.body);
    if (node.label[0] === "In some cases" && node.body.label?.[0] === node.label[0]) return body;
    return conditionGroup(node.label.map(pathToken), body, "conditional");
  }
  const parts = node.or || node.and;
  if (parts.length === 2 && parts.every(Array.isArray) && JSON.stringify(parts).length < 112) {
    return h("span", {}, parts[0].map(pathToken), h("b", { class: "rl-join" }, node.or ? " or " : " and "), parts[1].map(pathToken));
  }
  const list = (rows) => conditionList(rows.map((part) => relationPart(part)));
  const limit = parts.length > 5 ? 3 : parts.length;
  const body = h("div", {}, list(parts.slice(0, limit)), limit < parts.length ?
    disclose(`${parts.length - limit} more ${node.or ? "alternatives" : "items"}`, list(parts.slice(limit))) : null);
  return node.or || !top ? conditionGroup(node.or ? "Any of" : "All of", body, "logical") : body;
}

function relationRow([key, say, sources]) {
  if (sources?.length > 1) {
    return h("div", { class: "path-line rl-line" }, relationPart(say.sections.gives),
      disclose("From " + sources.length + " missions", h("div", {}, sources.map(([id, row]) =>
        h("div", { "data-mission": id }, pathToken(row.w[0]))))));
  }
  const parts = say.sections;
  const el = h("div", { class: "path-line rl-line", "data-mission": key });
  if (say.brief) return add(el, h("p", {}, pathToken(say.w[0]), " — ", say.brief));
  if (!parts) return add(el, h("p", {}, say.w.map(pathToken)), (say.f || []).map(pathFold));
  const section = (label, node) => {
    if (!node) return null;
    const body = relationPart(node, true);
    // Keep the first concrete clause in view even for the longest chains.
    const preview = body.querySelector(".rl-phrase")?.textContent;
    const summary = preview && preview.length < 100
      ? (label === "Gives" ? "Possible effects including " : "Conditions including ") + preview
      : "Full conditions and alternatives";
    return h("div", { class: "rl-section" }, h("strong", {}, label), h("div", {},
      body.textContent.length > 440 ? disclose(summary, body) : body));
  };
  return add(el, h("div", { class: "rl-title" }, pathToken(say.w[0])),
    parts.scope ? h("div", { class: "rl-scope" }, parts.scope.map(pathToken)) : null,
    section("Needs", parts.needs), section("Gives", parts.gives));
}

// Keep all branches, including generic diplomacy. A mixed mission can be
// indexed under several partners and under the general heading.
function relationsInfo(tag) {
  const dip = S.countries[tag].dip, box = $("#relations-info");
  box.replaceChildren();
  $("#tab-relations").scrollTop = 0;
  tabState("relations", !!dip, dip ? "Diplomatic requirements and effects" : "No diplomatic interactions in this tree");
  if (!dip) return;

  const groups = new Map();
  for (const [phase, rows] of dip.sec) for (const [key, say] of rows) {
    for (const [partner, part] of Object.entries(say.by)) {
      const t = S.countries[partner] ? partner : "";
      if (!groups.has(t)) groups.set(t, { tag: t, topics: new Set(), phases: new Map(), keys: new Set() });
      const g = groups.get(t);
      for (const topic of part.topics) g.topics.add(topic);
      if (g.keys.has(key)) continue;
      g.keys.add(key);
      if (!g.phases.has(phase)) g.phases.set(phase, []);
      g.phases.get(phase).push([key, { ...say, sections: part.sections || say.sections, brief: part.brief }]);
    }
  }

  const named = [...groups.values()].filter((g) => g.tag);
  named.sort((a, b) => b.keys.size - a.keys.size || S.countries[a.tag].n.localeCompare(S.countries[b.tag].n));
  // Merge only identical event options in the same phase, with no other
  // requirements or effects. Preserve every source mission and its URL.
  function eventRows(rows) {
    const out = [], seen = new Map();
    for (const row of rows) {
      const parts = row[1].sections;
      if (!parts?.gives?.choice || parts.needs || parts.scope) {
        out.push(row);
        continue;
      }
      const key = JSON.stringify(parts.gives), first = seen.get(key);
      if (first) first[2].push(row);
      else {
        const copy = [...row, [row]];
        seen.set(key, copy);
        out.push(copy);
      }
    }
    return out.map(relationRow);
  }
  function entries(group) {
    return h("div", { class: "partner-body" }, [...group.phases].map(([phase, rows]) => [
      phase ? h("div", { class: "partner-phase", html: fmt(phase) }) : null, eventRows(rows)]));
  }
  for (const g of named) {
    const name = S.countries[g.tag].n, n = g.keys.size, topics = [...g.topics];
    const label = topics.join(" · ");
    add(box, h("details", { class: "partner", "data-partner": g.tag },
      h("summary", {}, h("a", { class: "partner-flag", href: "#" + g.tag + "/tree", title: "Open " + name + " missions", "aria-label": "Open " + name + " missions" }, flagImg(g.tag)),
        h("span", { class: "partner-title" }, h("strong", {}, name), h("small", { title: label }, label)),
        h("span", { class: "partner-count" }, n + (n === 1 ? " mission" : " missions")),
        h("a", { class: "partner-link", title: "Permalink", "aria-label": "Link to relations with " + name,
          href: `#${tag}/relations/with/${g.tag}` }, "#")),
      entries(g)));
  }
  if (groups.has("")) add(box, h("section", { class: "general-relations" },
    h("div", { class: "p-label" }, named.length ? "Other diplomatic requirements and effects" : "Diplomatic requirements and effects"),
    entries(groups.get(""))));
}

function revealRelation(entry, partner) {
  if (entry === "with" && partner) {
    const row = $$("#relations-info .partner").find((el) => el.dataset.partner === partner);
    if (row) {
      row.open = true;
      row.scrollIntoView({ block: "start" });
    }
    return;
  }
  // Legacy mission URLs reveal all parts of the entry in the single list.
  const rows = $$("#relations-info [data-mission]").filter((el) => el.dataset.mission === entry);
  for (const row of rows) {
    for (let d = row.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
    row.classList.add("rl-target");
    setTimeout(() => row.classList.remove("rl-target"), 2800);
  }
  rows[0]?.scrollIntoView({ block: "center" });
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
  if (!ids.length) return h("span", { class: "what" }, name);  // (a place with nothing on the map: Anbennar's empty New World)
  return h("button", { class: "chip", title: "Show it on the map", onclick: () => fitProvinces(ids, maxScale),
    onmouseenter: () => pulse(ids, true), onmouseleave: () => pulse([], false) }, h("span", { class: "g place" }), h("span", {}, name));
}

function ownedBy(tag) {
  const out = [];
  for (const [id, p] of S.prov) if (p.owner === tag) out.push(id);
  return out;
}

// EU4 builds each column in series order, generic first. A requested row
// behind the cursor uses the next row in that column, even across series.
function treeGrid(series) {
  const cols = Array.from({ length: Math.max(5, ...series.map((s) => s.slot || 1)) }, () => []);
  const rows = new Map();
  const generic = (s) => !!(s.generic || S.series[s.k]?.gen_flag);
  for (const s of series) cols[Math.max(1, s.slot || 1) - 1].push(s);
  for (const col of cols) {
    col.sort((a, b) => generic(b) - generic(a) || S.series[a.k].order - S.series[b.k].order);
    let row = 0;
    for (const s of col) for (const m of s.missions) {
      row = Math.max(row + 1, m.pos);
      rows.set(m, row);
    }
  }
  return { cols, rows, min: rows.size ? Math.min(...rows.values()) : 1, max: Math.max(1, ...rows.values()) };
}

// Show a way back only when no badge intersects the scrollport. Use rendered
// bounds so this also works after browser zoom, resizing or a horizontal pan.
function treeGuide() {
  const pane = $("#tree-scroll"), chip = $("#tree-guide");
  if (!pane.clientHeight) return;
  const bounds = pane.getBoundingClientRect();
  let nearest, distance = Infinity, direction;
  for (const el of $("#tree-cells").children) {
    if (!el.classList.contains("mission")) continue;
    const r = el.getBoundingClientRect();
    const x = Math.min(0, r.right - bounds.left) + Math.max(0, r.left - bounds.left - pane.clientWidth);
    const y = Math.min(0, r.bottom - bounds.top) + Math.max(0, r.top - bounds.top - pane.clientHeight);
    if (!x && !y) { chip.hidden = true; return; }
    const d = x * x + y * y;
    if (d < distance) {
      distance = d; nearest = el;
      direction = Math.abs(x) > Math.abs(y) ? (x < 0 ? "← Missions to the left" : "→ Missions to the right")
        : (y < 0 ? "↑ Missions above" : "↓ Missions below");
    }
  }
  chip.hidden = !nearest && !S.phases.length;
  chip.textContent = nearest ? direction : "Choose missions";
  chip.onclick = () => {
    if (!nearest) { S.phaseMenu = true; phaseBar(); return; }
    nearest.scrollIntoView({ block: "center", inline: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
}

function layoutTree() {
  tooltip(null);  // a tooltip whose mission is about to go would stay up
  const cells = $("#tree-cells"), arrowsBox = $("#tree-arrows"), tabs = $("#series-tabs");
  cells.innerHTML = ""; arrowsBox.innerHTML = ""; tabs.innerHTML = "";
  S.byKey = new Map();
  const { cols, min, max } = S.grid;
  const top = TOP, rowTop = top - (min - 1) * CH;
  cols.forEach((col, ci) => {
    if (DEBUG && col.length) {
      const head = h("div", { class: "col-head", style: `left:${ci * CW}px;width:${CW}px;top:${top - 16}px` }, col.map((s) => s.k).join(" · "));
      head.title = col.map((s) => `${s.k} (${s.file})`).join("\n");
      cells.append(head);
    }
    for (const s of col) {
      for (const m of s.missions) {
        const row = S.grid.rows.get(m);
        const x = ci * CW, y = rowTop + (row - 1) * CH;
        const el = h("div", { class: "mission" + (s.maybe ? " maybe" : ""), style: `left:${x}px;top:${y}px`, "data-k": m.k }, ...missionFace(m, s));
        el.addEventListener("click", (e) => {
          location.hash = `#${S.tag}/${m.k}`;
          const tip = e.target.dataset.card;
          if (tip) setTimeout(() => $(`.fwin[data-id="mission"] .d-sec[data-sec="${tip}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
        });
        el.addEventListener("mouseenter", () => hoverMission(m.k, true));
        el.addEventListener("mouseleave", () => hoverMission(m.k, false));
        for (const b of $$("[data-card]", el)) {
          b.addEventListener("mouseenter", (e) => tooltip(e, m, s, b.dataset.card));
          b.addEventListener("mouseleave", () => tooltip(null));
        }
        cells.append(el);
        S.byKey.set(m.k, { m, s, row, col: ci, el });
      }
    }
  });
  const W = Math.max(cols.length * CW, 5 * CW), H = rowTop + max * CH;
  const tree = $("#tree");
  tree.style.width = W + "px"; tree.style.height = H + "px";
  drawArrows(arrowsBox, rowTop);
  S.byKey.get(S.mission)?.el.classList.add("sel");
  requestAnimationFrame(treeGuide);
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
  for (const [k, { m, col, row }] of S.byKey) {
    for (const r of m.req) {
      const p = S.byKey.get(r);
      if (!p) continue;
      const pc = p.col, pr = p.row, cc = col, cr = row, edge = `${r}>${k}`;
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
      if (on) { const m = S.byKey.get(k)?.m; if (m) { missionKinds(m); render(); } }
      else { clearHL(); render(); }
    }, on ? 120 : 200);
  }
}

// a mission as the game draws it: icon, frame, the country's shield, the condition (?) and reward (medal) buttons
function missionFace(m, s) {
  return [m.icon ? h("img", { class: "icon", src: `icons/${m.icon}.png`, alt: "", loading: "lazy", onerror: (e) => e.target.classList.add("missing") }) : h("div", { class: "icon missing" }),
    h("div", { class: "frame" }),
    s.shield && !S.countries[S.tag]?.nf ? h("div", { class: "shield" }, h("img", { src: `flags/${S.tag}.png`, alt: "" })) : null,
    h("div", { class: "btn-trigger", "data-card": "tr", "aria-label": "Requirements" }),
    h("div", { class: "btn-effect", "data-card": "ef", "aria-label": "Effects" }),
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
function clearHL() { S.hl = new Map(); S.isolated = null; pulseRestore = null; }
function missionKinds(m) {
  setKinds(m?.pk || {}, null);  // one mission's map: everything it names, mentions included
}
function setKinds(pk = {}, only = null) {
  clearHL();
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
    for (const id of ids) S.hl.set(id, KINDS.length + 1);
  } else if (pulseRestore) { S.hl = pulseRestore; pulseRestore = null; }
  render();
}

// Show eventual extent across the country's paths, even when a tree section is hidden.
function setFootprint(on) {
  S.footprint = on;
  store.set("footprint", on);
  S.fpIndex = null;
  if (!on || !S.tag) {
    if (S.mission) { const m = S.byKey.get(S.mission)?.m; missionKinds(m); } else clearHL();
    footprintLegend(null);
    render();
    return;
  }
  const pk = Object.fromEntries(KINDS.map((k) => [k, new Set()]));
  const active = new Set([...S.kindsOn].flatMap((k) => GROUPS[k] || []));
  active.delete("mention");  // the country map: what missions ask and give; a mission's own map shows its mentions
  S.fpIndex = new Map();  // province -> the shown missions naming it, for the map's hover tip
  for (const s of S.all) for (const m of s.missions) for (const k of KINDS) for (const id of mapIds(m, k)) {
    pk[k].add(id);
    if (!active.has(k)) continue;
    if (!S.fpIndex.has(id)) S.fpIndex.set(id, []);
    S.fpIndex.get(id).push({ m, kind: k, section: s.cont?.l });
  }
  for (const l of S.fpIndex.values()) l.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  footprintLegend(Object.fromEntries(KINDS.map((k) => [k, [...pk[k]]])));
  setKinds(pk, active);
  render();
}
function footprintLegend(pk) {
  // Two rows of three: Must hold, May need, Claims above; the Footprint switch, Development, Other below. The
  // switch keeps the bottom-left corner whether the legend is open or not. Counts keep their width.
  const box = $("#footprint");
  const open = S.footprint && !!pk;
  box.className = open ? "on" : "";
  box.innerHTML = "";
  const master = h("button", { class: "fp-k master", "aria-pressed": String(!!S.footprint),
    onclick: () => setFootprint(!S.footprint),
    title: S.footprint && !pk ? "Open a country to see its footprint. (F)"
      : "The country's missions on the map, every path included. (F)" },
    h("span", { class: "bx" }), "Footprint");
  if (!open) return add(box, master);
  const layer = (k) => {
    const count = new Set(GROUPS[k].flatMap((role) => role === "mention" ? [] : pk[role])).size;
    return h("button", { class: "fp-k", "aria-pressed": String(S.kindsOn.has(k)), title: KIND_TIP[k],
      style: `--kc: var(--k-${k})`, onclick: () => {
        S.kindsOn.has(k) ? S.kindsOn.delete(k) : S.kindsOn.add(k);
        store.set("mapLayers", [...S.kindsOn]); setFootprint(true);
      } }, h("span", { class: "bx" }), h("span", { class: "fp-label" }, KIND_LONG[k]), h("span", { class: "n" }, count));
  };
  add(box, h("div", { class: "fp-grid" },
    layer("hold"), layer("eligible"), layer("claim"), master, layer("improve"), layer("interest")));
}

// ---------------------------------------------------------------------------------------------------------------
// mission detail, in a floating window
function closeDetail(rerender = true) {
  closeWin("mission", false); S.mission = null;
  $$(".mission.sel").forEach((e) => e.classList.remove("sel"));
  if (rerender && S.footprint) setFootprint(true);
  else if (rerender) { clearHL(); render(); }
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
  if (S.isolated && S.footprint) setFootprint(true);
  S.mission = k;
  markSel(k);
  const unlocks = [...S.byKey.values()].filter((v) => v.m.req.includes(k)).map((v) => v.m);
  const body = h("div", { class: "parch" });
  const ctx = { s };
  // A count is a choice inside one pool. Never add the quotas together or
  // drop options just because the reward also grants claims on the same land.
  const mapLink = (kind, ids, label, count, note, tip) => h("button", {
    class: note != null ? "geo-row" : "chip", "data-kind": kind, title: (tip || note || label + ". " + KIND_TIP[kind]) + " Click to show on the map.",
    onclick: () => { setKinds({ [kind]: ids }); S.isolated = { m, kind, label }; render(); fitProvinces(ids); },
    onmouseenter: () => pulse(ids, true), onmouseleave: () => pulse([], false),
  }, h("span", { class: "sw " + kind }), h("span", {}, label, note && h("small", {}, note)),
  count && h("span", { class: "muted" }, count));
  const kindLinks = [];
  const covered = Object.fromEntries(KINDS.map((k) => [k, new Set()]));
  const rules = m.geo || [];
  const bundled = new Map();
  const criteria = new Set(rules.flatMap((r) => r.conditions || []));
  if (criteria.size) kindLinks.push(h("div", { class: "geo-criteria" }, [...criteria].map((v) => h("div", {}, v))));
  const share = new Map(rules.filter((r) => r.rule === "share").map((r) => [r.scope, r]));
  const nodes = new Set(rules.filter((r) => r.rule === "node" || r.rule === "ports").map((r) => r.scope));
  for (const r of rules) {
    const ids = ruleIds(r);
    for (const id of ids) covered[r.kind].add(id);
    if (r.rule === "share" && nodes.has(r.scope)) continue;
    if (["fixed", "build", "uncertain"].includes(r.rule)) {
      const [label] = geoText(r);
      const key = r.rule + r.actor;
      if (!bundled.has(key)) bundled.set(key, { r, label, ids: new Set() });
      for (const id of ids) bundled.get(key).ids.add(id);
      continue;
    }
    const [label, note] = geoText(r);
    const trade = ["ports", "node"].includes(r.rule) && share.get(r.scope);
    const group = mapLink(ids.length ? r.kind : "interest", ids.length ? ids : r.ids, label, null, note);
    if (trade) {
      kindLinks.push(h("div", { class: "geo-node" }, group,
        mapLink("interest", trade.ids, trade.detail + "% share", null, "Show node")));
    } else if (ids.length && ids.length < r.ids.length && r.start) {
      kindLinks.push(h("div", { class: "geo-node" }, group,
        mapLink("interest", r.ids, "Full area", null, r.ids.length + " total", "Show the entire search area for this condition.")));
    } else kindLinks.push(group);
  }
  for (const { r, label, ids } of bundled.values()) {
    const tip = r.rule === "uncertain" ? geoText(r)[1] : null;
    kindLinks.push(mapLink(r.kind, [...ids], label, ids.size, null, tip));
  }
  for (const [n, ids, mode, scope] of m.pools || []) {
    if (rules.some((r) => ["count", "work", "node"].includes(r.rule) && r.n === n && ruleIds(r).length === ids.length && ids.every((id, i) => ruleIds(r)[i] === id))) continue;
    const first = S.prov.get(ids[0]);
    const place = ["area", "region", "superregion"].find((key) =>
      S.names[first?.[key]] && ids.every((id) => S.prov.get(id)?.[key] === first[key]));
    const name = scope ? " · " + scope : place ? " · " + stripCodes(S.names[first[place]]) : "";
    const kind = mode === "qualify" && ids.every((id) => mapIds(m, "site").includes(id)) ? "site" : "eligible";
    for (const id of ids) covered[kind].add(id);
    kindLinks.push(mapLink(kind, ids, (mode === "qualify" ? "Qualify " : "Own ") + n + " of " + ids.length + name));
  }
  for (const kind of KINDS) {
    const ids = mapIds(m, kind).filter((id) => !covered[kind].has(id));
    const label = kind === "improve" ? "Development reward" : kind === "site" ? "Development sites" : KIND_LONG[kind];
    if (ids.length) kindLinks.push(mapLink(kind, ids, label, ids.length));
  }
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
    missionKinds(m);
    render();
    const target = [...(m.pk.hold || []), ...(m.pk.claim || [])];
    const focus = m.geo?.length && m.pk.eligible ? [...(m.pk.hold || []), ...m.pk.eligible] :
      target.length ? target : m.pk.eligible || m.pk.site || m.pk.exclude || m.pk.interest;
    if (focus?.length) revealProvinces(focus);
  }
}

function miniMission(m, s) {
  // the tree's mission as the game draws it; its buttons show their contents and jump to the section, the rest of it
  // finds the mission in the tree
  const el = h("div", { class: "mission", title: "Show it in the tree" }, ...missionFace(m, s));
  el.addEventListener("click", (e) => { if (!e.target.closest("[data-card]")) findInTree(m.k); });
  for (const b of $$("[data-card]", el)) {
    b.addEventListener("mouseenter", (e) => tooltip(e, m, s, b.dataset.card));
    b.addEventListener("mouseleave", () => tooltip(null));
    b.addEventListener("click", () => { tooltip(null); $(`.fwin[data-id="mission"] .d-sec[data-sec="${b.dataset.card}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }); });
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

function eventCommand(eid, ev = {}) {
  const command = `event ${eid}`;
  const id = h("code", {}, eid);
  const target = /^\s*province_event\b/i.test(ev.raw) ? "province ID" : "country tag";
  const copy = h("button", { class: "event-copy", "aria-label": "Copy event command",
    "data-tip": `Copy EU4 command\n${command}\nAppend a ${target} to choose a target. Firing an event directly can skip earlier effects.` });
  const status = h("span", { role: "status" });
  let reset;
  copy.onclick = async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(command);
      status.textContent = "Copied";
    } catch {
      id.textContent = command;
      window.getSelection().selectAllChildren(id);
      status.textContent = "Copy manually";
      return;
    }
    id.textContent = eid;
    reset = setTimeout(() => { status.textContent = ""; }, 1800);
  };
  return h("div", { class: "event-command" }, h("span", {}, "Event ID"), id, copy, status, ev.hidden ? "Hidden" : null);
}

async function openEvent(eid, s = null) {
  // a mission's own events come with its series; the ones that form countries have files of their own
  let ev = s?.events?.[eid]?.raw !== undefined ? s.events[eid] : null, ctxS = s;  // (the Magic tab's are titles only)
  if (!ev) {
    ev = await json(`data/events/${fileKey(eid)}.json`).catch(() => null);
    ctxS = { modifiers: ev?.modifiers || {}, events: ev?.evn || {}, scripted: {} };
  }
  if (!ev) return openWin(`ev:${eid}`, "An event", h("div", { class: "parch" }, eventCommand(eid),
    h("div", { class: "muted" }, "No details for this event.")), { kind: "Event" });
  const ctx = { s: ctxS };
  const by = ev.by ? ev.by.map((b) => h("div", { class: "by" },
    h("span", { class: "muted" }, { mission: "the mission", decision: "the decision", event: "the event", on_action: "the game, on", peace: "the peace term", disaster: "the disaster", incident: "the incident", game: "the game:" }[b.k]),
    b.k === "event" ? eventChip(b.key, b.n)  // (events chips, missions references)
      : b.k === "mission" && b.c?.length ? h("span", { class: "ref", title: "Open the mission in its tree", onclick: () => (location.hash = `#${b.c[0]}/${b.key}`), html: fmt(b.n) })
      : b.k === "decision" ? h("span", { class: "ref", title: "Open the decision", onclick: () => openDecision(b.key), html: fmt(b.n) })
      : h("span", { class: "what", html: fmt(b.n) }),
    b.c?.length ? [h("span", { class: "muted" }, "in"), b.c.map((t) => countryChip(t))] : null)) : null;
  openWin(`ev:${eid}`, ev.t ? h("span", { html: fmt(ev.t) }) : "An untitled event", h("div", { class: "parch" },
    eventCommand(eid, ev),
    ev.d ? h("div", { class: "d-desc", html: fmt(ev.d) }) : null,
    by?.length ? section("Fired by", null, "by", by) : ev.auto ? section("Fired by", null, "by", h("div", { class: "muted" }, "Nothing: it happens by itself once its conditions are met.")) : null,
    ev.tr?.length ? section("When", "ui/entry_conditions.png", "tr", renderTree(ev.tr, ctx, "trigger")) : null,
    ev.imm?.length ? section("Immediately", null, "imm", renderTree(ev.imm, ctx, "effect")) : null,
    section(ev.o.length > 1 ? "Options" : "Option", "ui/entry_rewards.png", "o", ev.o.map((o) => h("div", { class: "opt" }, h("b", { html: fmt(o.n) }), o.c.length ? renderTree(o.c, ctx, "effect") : null))),
    h("details", { class: "dis raw-toggle" }, h("summary", {}, "Script", h("span", { class: "n" }, `· ${ev.file}`)), h("div", { class: "body" }, h("pre", { class: "raw", html: highlight(ev.raw) })))),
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
      row(["E"], "Show or hide the Explorer"),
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
  if (!S.countries[t]) return h("span", { class: "what", title: DEBUG ? t : "" }, S.names[t] || t);  // (no page: its name)
  return countryChip(t, null, DEBUG ? t : "");
}

// Summaries and script detail share the same list, nesting and disclosure
// controls. A link inside a heading acts independently of its disclosure.
function conditionList(items) {
  return h("ul", { class: "tree-t" }, items.map((item) =>
    h("li", { class: item.classList.contains("logic") ? "block" : "" }, item)));
}

function conditionGroup(heading, body, style = "", collapsed = false) {
  return h("details", { class: "logic " + style, open: !collapsed },
    h("summary", { onclick: (e) => {
      if (e.target.closest(".chip, .ref, button, a")) e.preventDefault();
    } }, h("span", { class: "line" }, heading)), h("div", { class: "logic-body" }, body));
}

function renderTree(nodes, ctx, kind, depth = 0, foldAt = 4) {
  return conditionList(nodes.map((n) => {
    const words = segs(n.s || [], ctx);
    if (!n.c?.length) return h("span", { class: "line" }, words);
    const key = n.k?.toLowerCase();
    const hidden = key === "hidden_effect";
    const style = hidden ? "hidden-eff" : ["and", "or", "nor", "not", "nand"].includes(key) ? "logical"
      : ["if", "else", "else_if", "limit"].includes(key) ? "conditional" : "";
    return conditionGroup(words, renderTree(n.c, ctx, kind, depth + 1, foldAt), style,
      n.collapsed || hidden || depth >= foldAt);
  }));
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
    if (seg.dec) return decRef(seg.dec, seg.n);
    if (seg.num !== undefined) return h("span", { class: "num" + (seg.good === true ? " good" : seg.good === false ? " bad" : "") }, seg.num);
    // the script's own scopes, in words: ROOT is the open country (an event's: the country it happens to)
    if (seg.scope) {
      const k = seg.scope.toUpperCase(), c = S.countries[S.tag];
      const w = seg.w || (k === "ROOT" ? (c?.n || "this country") : SCOPE_WORD[k] || seg.scope);  // (w: a route's taker)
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
  if (!S.phaseMenu || !e.target.isConnected || e.target.closest("#phases, .split")) return;
  if ($("#phases").classList.contains("beside") && e.target.closest("#tab-tree, #windows")) return;
  S.phaseMenu = false;
  phaseBar();
});

function highlight(src) {
  return esc(src || "").replace(/(#[^\n]*)|(&quot;.*?&quot;)|(\b-?\d+(?:\.\d+)?\b)|([A-Za-z_][\w.:@$\-]*)(\s*(?:=|&lt;|&gt;))|([{}])/g,
    (m, c, s, n, k, op, b) => c ? `<span class="c">${c}</span>` : s ? `<span class="s">${s}</span>` : n ? `<span class="n">${n}</span>` :
      k ? `<span class="k">${k}</span><span class="o">${op}</span>` : `<span class="b">${b}</span>`);
}

// ---------------------------------------------------------------------------------------------------------------
// search: countries by name or tag; results replace the browse list while there is a query
function setupSearch() {
  const input = $("#search"), box = $("#search-results"), browse = $("#browse");
  let items = [], active = 0;
  // a phone has no / key to offer
  const phone = matchMedia("(max-width: 760px)");
  const hint = () => { input.placeholder = phone.matches ? "Search countries" : "Search countries  ( / )"; };
  hint(); phone.addEventListener("change", hint);
  const run = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) { box.hidden = true; browse.hidden = false; return; }
    const cs = Object.entries(S.countries).filter(([t, c]) => (t.toLowerCase() === q || c.n.toLowerCase().includes(q)) && passes(t))
      .sort((a, b) => (hasOwnTree(b[0]) - hasOwnTree(a[0])) || (b[1].alive - a[1].alive) || a[1].n.localeCompare(b[1].n)).slice(0, 12);
    items = cs.map(([t, c]) => ({ go: `#${t}`, el: h("div", { class: "sr" }, flagImg(t), c.n,
      h("span", { class: "k" }, hasOwnTree(t) ? `${countText(t)} missions` : "generic missions")) }));
    box.innerHTML = "";
    items.forEach((it, i) => { it.el.onclick = () => choose(i); box.append(it.el); });
    if (!items.length) box.append(h("div", { class: "sr" }, h("span", { class: "k", style: "margin:0" }, "Nothing found")));
    active = 0; mark(); box.hidden = false; browse.hidden = true;
  };
  const mark = () => items.forEach((it, i) => it.el.classList.toggle("active", i === active));
  const choose = (i) => {
    const it = items[i];
    if (it) location.hash = it.go;
  };
  input.addEventListener("input", run);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { active = Math.min(items.length - 1, active + 1); mark(); items[active]?.el.scrollIntoView({ block: "nearest" }); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); mark(); items[active]?.el.scrollIntoView({ block: "nearest" }); e.preventDefault(); }
    else if (e.key === "Enter") choose(active);
    else if (e.key === "Escape") { input.value = ""; run(); input.blur(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !e.target.closest("input")) { e.preventDefault(); input.focus(); input.select(); }
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || "");
    const plain = !typing && !e.metaKey && !e.ctrlKey && !e.altKey;
    if ((e.key === "f" || e.key === "F") && plain) { e.preventDefault(); setFootprint(!S.footprint); }
    if ((e.key === "e" || e.key === "E") && plain) { e.preventDefault(); setSide(document.body.classList.contains("side-off")); }
    if (e.key === "?" && plain) { e.preventDefault(); openAbout(); }
    // arrows walk the tree from the open mission: the nearest mission in that direction
    if (S.mission && !typing && !document.activeElement?.closest?.(".menu") && e.key.startsWith("Arrow")) {
      const cur = S.byKey.get(S.mission);
      if (cur) {
        const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        let best = null, bestD = 1e9;
        for (const [k, v] of S.byKey) {
          if (k === S.mission) continue;
          const ddx = v.col - cur.col, ddy = v.row - cur.row;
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
  const label = on ? "Hide the Explorer" : "Show the Explorer";
  b.dataset.tip = label + " (E)";
  b.setAttribute("aria-label", label);
  b.setAttribute("aria-keyshortcuts", "E");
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
    // A secondary click (including macOS Control-click) can open a menu without a pointerup.
    if (e.button !== 0 || e.ctrlKey || !e.isPrimary || document.body.classList.contains("resizing")) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add("drag");
    document.body.classList.add("resizing", axis);
    const dragEvents = new AbortController();
    const options = { signal: dragEvents.signal };
    const finish = () => {
      dragEvents.abort();
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      handle.classList.remove("drag"); document.body.classList.remove("resizing", axis);
      const css = getComputedStyle(document.documentElement);
      localStorage.setItem("ma-splits", JSON.stringify({
        side: parseInt(css.getPropertyValue("--side-w")) || undefined, panel: parseInt(css.getPropertyValue("--panel-w")) || undefined,
      }));
    };
    handle.addEventListener("pointermove", (ev) => {
      if (ev.pointerId === e.pointerId) onMove(ev);
    }, options);
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      handle.addEventListener(type, (ev) => {
        if (ev.pointerId === e.pointerId) finish();
      }, options);
    }
    window.addEventListener("blur", finish, options);
  });
  const W = () => window.innerWidth;
  drag($("#split-side"), "v", (e) => root.setProperty("--side-w", Math.max(180, Math.min(520, e.clientX)) + "px"));
  setSide(store.get("side", true));
  $("#side-tab").onclick = () => setSide(document.body.classList.contains("side-off"));
  drag($("#split-panel"), "v", (e) => root.setProperty("--panel-w", Math.max(320, Math.min(W() - $("#side").offsetWidth - 200, W() - e.clientX)) + "px"));
}

// ---------------------------------------------------------------------------------------------------------------
// routing: #TAG, #TAG/mission, #TAG/tree, #TAG/relations/mission
async function route() {
  const hash = location.hash;
  const [tag, mission, entry, partner] = decodeURIComponent(hash.slice(1)).split("/");
  if (!tag || !S.countries[tag]) {
    $("#panel").hidden = true; $("#split-panel").hidden = true;
    S.tag = null; S.mission = null; S.fpIndex = null; S.phaseMenu = false; closeWin("mission", false); clearHL(); footprintLegend(null); render(true);
    $$("#browse .cr.sel").forEach((e) => e.classList.remove("sel"));
    return;
  }
  // A link can open a particular view without changing the preferred tab.
  if (mission === "relations" || mission === "tree" || mission === "overview" || mission === "about") {
    if (S.tag !== tag || !S.all?.length) await openCountry(tag);
    else closeDetail();
    if (hash !== location.hash) return;
    const relations = mission === "relations" && S.countries[tag].dip;
    const overview = (mission === "overview" || mission === "about") && !tabOff($('#panel-tabs [data-tab="overview"]'));
    showTab(overview ? "overview" : relations ? "relations" : "tree");
    if (relations && entry) revealRelation(entry, partner);
    return;
  }
  if (S.tag !== tag || !S.all?.length) await openCountry(tag, mission || null);
  else if (mission) {
    showTab("tree");
    if (!S.byKey.has(mission)) revealPhase(mission, true);
    showMission(mission);
  } else closeDetail();
}

// ---------------------------------------------------------------------------------------------------------------
async function init() {
  const pane = $("#tree-scroll");
  pane.addEventListener("scroll", treeGuide, { passive: true });
  window.addEventListener("resize", placePhaseMenu);
  new ResizeObserver(() => {
    placePhaseMenu();
    treeGuide();
  }).observe(pane);
  if (DEBUG) document.body.classList.add("debug");
  setupSplits();
  const [meta, countries, provinces, names, seriesIndex, heat, formables, religions, evPages, paths, goods, places] = await Promise.all(
    ["meta", "countries", "provinces", "names", "series_index", "heat", "formables", "religions", "event_pages", "paths", "goods", "places"]
      .map((n) => (n === "formables" && !DEBUG ? Promise.resolve({})  // (routes: the debug view's)
        : n === "places" ? json(`data/${n}.json`).catch(() => ({})) : json(`data/${n}.json`))));
  S.evPages = new Set(evPages);
  S.paths = paths;
  S.meta = meta; S.countries = countries; S.names = names; S.heat = heat; S.goods = goods || {}; S.formables = formables; S.religions = religions;
  seriesIndex.forEach((s, order) => { S.series[s.k] = { ...s, order }; });
  const shown = meta.site?.name || meta.name;  // (a site's own name for its mod: extras/<site>/site.json)
  $("#game-name").textContent = shown;
  document.title = `Mission Atlas · ${shown}`;
  let maxId = 0;
  const seaProv = new Map();
  for (const r of provinces) {
    const [id, name, kind, owner, area, region, superregion, cx, cy, x0, y0, x1, y1, cul, rel, dev, good, continent, cgroup, relKey, culKey] = r;
    S.prov.set(id, { id, name, kind, owner, area, region, superregion, continent, c: [cx, cy], bb: [x0, y0, x1, y1], cul, rel, dev, good, cgroup, relKey, culKey });
    maxId = Math.max(maxId, id);
    if (kind === "L") for (const key of [area, region, superregion, continent]) if (key) { if (!S.areaProv.has(key)) S.areaProv.set(key, []); S.areaProv.get(key).push(id); }
    if (kind === "S") for (const key of [area, region]) if (key) { if (!seaProv.has(key)) seaProv.set(key, []); seaProv.get(key).push(id); }
  }
  for (const [key, ids] of seaProv) if (!S.areaProv.has(key)) S.areaProv.set(key, ids);  // sea areas and regions
  // the places that aren't a province's area, region or continent: colonial and trade company regions, province groups
  for (const [key, ids] of Object.entries(places)) if (!S.areaProv.has(key)) S.areaProv.set(key, ids.filter((id) => S.prov.get(id)?.kind === "L"));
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
  houseTips();
  $("#panel-close").onclick = () => (location.hash = "");
  $("#flag").onclick = () => S.tag && centreOn(countryPlace(S.tag));  // the flag: centre the map on the country
  $("#show-maybe").onchange = () => S.tag && openCountry(S.tag, S.mission);
  $("#show-generic").onchange = () => S.tag && openCountry(S.tag, S.mission);
  for (const b of $$("#panel-tabs button")) b.onclick = (e) => { if (tabsDragged) { e.preventDefault(); return; } if (!tabOff(b)) setTab(b.dataset.tab); };
  sideScroll($("#panel-tabs"));
  document.addEventListener("click", (e) => { for (const d of $$("#phases details[open]")) if (!d.contains(e.target) && e.target.isConnected) d.open = false; });
  footprintLegend(null);
  window.addEventListener("hashchange", route);
  await route();
}

init().catch((e) => { $("#loading").textContent = "Couldn't load the atlas: " + e.message; console.error(e); });
