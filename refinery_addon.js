/* Refinery add-on: folds a Refinery Job Tracker and a Refinery Locations list
   into the existing "Refining Methods" tab, so refining lives in one place.

   The tracker mirrors recipes/refinery_tracker.py's principles for the web:
     - the game files carry NO yield, time or cost number for a method (they are
       the terminal's quote), so the player types the quote the terminal showed;
     - times are epoch ms, the finish is shown on the local 12-hour clock;
     - an unknown sell price is UNKNOWN, never zero, so a job's value says
       "set a price" rather than counting the refined ore as worthless;
     - a crew split is integer aUEC and the odd credits go to one named share.

   Locations come from the map's own refinery list (map_link_data.js). The
   "Show on map" button deep-links the Location Finder; the map needs a
   #refinery/<System>/<name> receiver for it to route (requested from the map
   chat), the same way the belt buttons waited on the belt panel.

   WordPress-safe: no "&&" anywhere, DOM built with createElement only. */
(function () {
  "use strict";
  var MAP = "https://citizen-starter-guide.com/star-citizen-location-finder/";
  var JOBS_KEY = "sc_refinery_jobs";
  var EM = "—";
  /* Method tiers as the game writes them (state/refining_methods.json). The
     in-game tooltips are the source; the community wiki holds that some speed
     tiers are mislabelled, so these are shown as the game's own words. */
  var METHODS = [
    ["Pyrometric Chromalysis", "High", "High", "Slightly Fast"],
    ["Gaskin Process", "Moderate", "High", "Fast"],
    ["XCR Reaction", "Low", "High", "Fastest"],
    ["Ferron Exchange", "High", "Moderate", "Very Slow"],
    ["Electrostarolysis", "Moderate", "Moderate", "Moderate"],
    ["Dinyx Solventation", "High", "Low", "Slowest"],
    ["Thermonatic Deposition", "Moderate", "Low", "Slow"],
    ["Kazen Winnowing", "Low", "Low", "Slightly Slow"],
    ["Cormack Method", "Low", "Moderate", "Very Fast"]
  ];
  /* Per-station ore yield bonuses (%) as posted in the mobiGlas refinery terminal,
     keyed by the refinery name the map uses. 16 of 19 refineries carry data. */
  var BONUSES = {
    "ARC-L1 Wide Forest Station": { "Quartz": 11, "Beryl": 7, "Titanium": 5, "Quantainium": 3, "Iron": 1, "Laranite": -2, "Corundum": -4, "Hephaestanite": -4, "Aluminium": -5, "Taranite": -6 },
    "ARC-L2 Lively Pathway Station": { "Gold": 7, "Copper": 6, "Quantainium": 3, "Titanium": 3, "Bexalite": 2, "Borase": 2, "Corundum": -3, "Tungsten": -6, "Hephaestanite": -8 },
    "ARC-L4 Faint Glen Station": { "Taranite": 5, "Titanium": -2, "Quartz": -2, "Aluminium": -3, "Copper": -4, "Beryl": -4, "Agricium": -4, "Gold": -4, "Tungsten": -5, "Hephaestanite": -5, "Corundum": -9 },
    "CRU-L1 Ambitious Dream Station": { "Corundum": 7, "Beryl": 7, "Iron": 2, "Tungsten": 2, "Titanium": -1, "Hephaestanite": -2, "Bexalite": -6, "Gold": -6, "Laranite": -8 },
    "HUR-L1 Green Glade Station": { "Tungsten": 4, "Quantainium": 2, "Laranite": 2, "Borase": 1, "Bexalite": -2, "Gold": -3, "Aluminium": -4, "Corundum": -5, "Copper": -5, "Iron": -5, "Agricium": -8 },
    "HUR-L2 Faithful Dream Station": { "Quantainium": 2, "Beryl": 1, "Corundum": 1, "Gold": 1, "Laranite": -1, "Agricium": -2, "Copper": -3, "Taranite": -3 },
    "MIC-L1 Shallow Frontier Station": { "Agricium": 8, "Aluminium": 7, "Copper": 4, "Corundum": 2, "Laranite": 2, "Gold": 1, "Quartz": -3, "Beryl": -6 },
    "MIC-L5 Modern Icarus Station": { "Titanium": 13, "Bexalite": 12, "Borase": 9, "Copper": 9, "Torite": 8, "Iron": 8, "Hephaestanite": 8, "Lindinium": 7, "Beryl": 7, "Savrilium": 6 },
    "Levski": { "Ice": 10, "Tin": 9, "Taranite": 8, "Iron": 8, "Bexalite": 8, "Corundum": 8, "Titanium": 8, "Borase": 8, "Quartz": 8, "Tungsten": 8, "Hephaestanite": 8, "Silicon": 8, "Copper": 8, "Aluminium": 8, "Beryl": 8, "Agricium": 8, "Laranite": 7, "Quantainium": 5, "Gold": 5, "Lindinium": 4, "Torite": 1, "Savrilium": 1 },
    "Pyro Gateway": { "Corundum": 7, "Beryl": 7, "Iron": 2, "Tungsten": 2, "Titanium": -1, "Hephaestanite": -2, "Bexalite": -6, "Gold": -6, "Laranite": -8 },
    "Nyx Gateway": { "Quartz": 11, "Beryl": 7, "Titanium": 5, "Quantainium": 3, "Iron": 1, "Laranite": -2, "Corundum": -4, "Hephaestanite": -4, "Aluminium": -5, "Taranite": -6 },
    "Terra Gateway": { "Agricium": 8, "Aluminium": 7, "Copper": 4, "Corundum": 2, "Laranite": 2, "Gold": 1, "Quartz": -3, "Beryl": -6 },
    "Stanton Gateway": { "Tungsten": 4, "Quantainium": 2, "Laranite": 2, "Borase": 1, "Bexalite": -2, "Gold": -3, "Aluminium": -4, "Copper": -5, "Iron": -5, "Corundum": -5, "Agricium": -8 },
    "Ruin Station": { "Tungsten": 4, "Laranite": 2, "Quantainium": 2, "Borase": 1, "Bexalite": -2, "Gold": -3, "Aluminium": -4, "Copper": -5, "Corundum": -5, "Iron": -5, "Agricium": -8 },
    "Checkmate Station": { "Tungsten": 4, "Laranite": 2, "Quantainium": 2, "Borase": 1, "Bexalite": -2, "Gold": -3, "Aluminium": -4, "Copper": -5, "Corundum": -5, "Iron": -5, "Agricium": -8 },
    "Orbituary": { "Tungsten": 4, "Quantainium": 2, "Laranite": 2, "Borase": 1, "Bexalite": -2, "Gold": -3, "Aluminium": -4, "Copper": -5, "Iron": -5, "Corundum": -5, "Agricium": -8 }
  };
  function refBonus(name, ore) {
    var b = BONUSES[name]; if (!b) { return null }
    if (b[ore] != null) { return b[ore] }
    if (ore === "Aluminum") { if (b["Aluminium"] != null) { return b["Aluminium"] } }
    if (ore === "Aluminium") { if (b["Aluminum"] != null) { return b["Aluminum"] } }
    return null;
  }
  function allBonusOres() {
    var set = {};
    Object.keys(BONUSES).forEach(function (n) { Object.keys(BONUSES[n]).forEach(function (o) { set[o] = 1 }) });
    return Object.keys(set).sort();
  }
  function topBonuses(name) {
    var b = BONUSES[name]; if (!b) { return [] }
    return Object.keys(b).map(function (o) { return [o, b[o]] }).filter(function (p) { return p[1] > 0 }).sort(function (a, c) { return c[1] - a[1] });
  }
  function bonusTag(ore, v) {
    return el("span", ore + " " + (v > 0 ? "+" : "") + v + "%", "rf-btag" + (v > 0 ? " rf-pos" : (v < 0 ? " rf-neg" : "")));
  }

  function el(t, txt, cls) { var e = document.createElement(t); if (txt != null) { e.textContent = txt } if (cls) { e.className = cls } return e }
  function numOrNull(v) { var s = String(v == null ? "" : v).replace(/[, ]/g, ""); if (s === "") { return null } var n = parseFloat(s); return isNaN(n) ? null : n }
  function intOr(v, d) { var n = parseInt(v, 10); return (isNaN(n) || n < 1) ? d : n }

  function loadJobs() { try { var j = JSON.parse(localStorage.getItem(JOBS_KEY) || "[]"); return (j instanceof Array) ? j : [] } catch (e) { return [] } }
  function saveJobs(j) { try { localStorage.setItem(JOBS_KEY, JSON.stringify(j)) } catch (e) { } }

  function fmtLeft(ms) {
    if (ms <= 0) { return "READY" }
    var s = Math.floor(ms / 1000), d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600; var m = Math.floor(s / 60); s -= m * 60;
    var out = [];
    if (d) { out.push(d + "d") }
    if (h || d) { out.push(h + "h") }
    out.push(m + "m"); if (!d) { out.push(s + "s") }
    return out.join(" ") + " left";
  }
  function fmtClock(ms) {
    var dt = new Date(ms), hh = dt.getHours(), ap = hh < 12 ? "AM" : "PM", h12 = hh % 12; if (h12 === 0) { h12 = 12 }
    var mm = dt.getMinutes(); if (mm < 10) { mm = "0" + mm }
    var today = new Date(), sameDay = (dt.toDateString() === today.toDateString());
    return (sameDay ? "" : (["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getDay()] + " ")) + h12 + ":" + mm + " " + ap;
  }

  function injectStyle() {
    if (document.getElementById("rf-style")) { return }
    var s = el("style"); s.id = "rf-style";
    s.textContent = ".rf-wrap{margin:0 0 26px}.rf-wrap h3{font-size:16px;letter-spacing:.03em;text-transform:uppercase;color:#36c6ff;margin:0 0 4px}"
      + ".rf-sub{color:#7f93a8;font-size:13px;margin:0 0 12px;line-height:1.45}"
      + ".rf-card{background:#121a24;border:1px solid #1f2d3d;border-radius:10px;padding:14px;margin-bottom:12px}"
      + ".rf-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;align-items:end}"
      + ".rf-field{display:flex;flex-direction:column;gap:3px}.rf-field span{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#7f93a8}"
      + ".rf-wrap input,.rf-wrap select,.rf-wrap button{background:#0e1620;color:#d6e2f0;border:1px solid #1f2d3d;border-radius:7px;padding:8px 10px;font:inherit;width:100%}"
      + ".rf-wrap button{cursor:pointer;border-color:#36c6ff;color:#36c6ff;font-weight:600;width:auto}.rf-wrap button:hover{background:#0e2230}"
      + ".rf-time{display:flex;gap:6px}.rf-time input{width:100%}"
      + ".rf-job{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;border:1px solid #1f2d3d;border-radius:9px;padding:11px 13px;margin-top:9px;background:#0e1620}"
      + ".rf-job.rf-ready{border-color:#5fd38a;background:#0e2017}"
      + ".rf-left{font-variant-numeric:tabular-nums;font-weight:700;font-size:15px;color:#ffb43a;min-width:118px}.rf-ready .rf-left{color:#5fd38a}"
      + ".rf-jmain{flex:1 1 170px;min-width:150px}.rf-jmain b{color:#d6e2f0}.rf-jmeta{color:#7f93a8;font-size:12px;margin-top:2px}"
      + ".rf-val{font-size:13px;color:#d6e2f0;min-width:120px}.rf-val .rf-dim{color:#7f93a8}"
      + ".rf-jbtns{display:flex;gap:6px}.rf-jbtns button{padding:5px 10px;font-size:13px}"
      + ".rf-done{border-color:#5fd38a;color:#5fd38a}.rf-rm{border-color:#3a4a5c;color:#7f93a8}"
      + ".rf-loc{display:flex;flex-wrap:wrap;gap:6px}.rf-loc .rf-sys{width:100%;color:#7f93a8;font-size:12px;text-transform:uppercase;letter-spacing:.04em;margin:8px 0 2px}"
      + ".rf-lbtn{border:1px solid #1f2d3d;border-radius:20px;padding:5px 11px;font-size:13px;color:#d6e2f0;text-decoration:none;display:inline-flex;align-items:center;gap:6px}"
      + ".rf-lbtn:hover{border-color:#36c6ff;color:#36c6ff;background:#0e2230}.rf-lbtn .rf-pin{color:#36c6ff}"
      + ".rf-methtbl{border-collapse:collapse;width:100%;margin-top:6px;font-size:13px}.rf-methtbl th,.rf-methtbl td{border-bottom:1px solid #1f2d3d;padding:6px 8px;text-align:left}.rf-methtbl th{color:#7f93a8;font-weight:600}"
      + ".rf-lab2{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#7f93a8;margin:0 0 7px}"
      + ".rf-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}"
      + ".rf-chip{border:1px solid #1f2d3d;border-radius:20px;padding:4px 10px;cursor:pointer;font-size:12px;color:#d6e2f0;user-select:none}"
      + ".rf-chip:hover{border-color:#36c6ff}.rf-chip.rf-chon{border-color:#36c6ff;color:#36c6ff;background:#0e2230}"
      + ".rf-brow{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:9px 11px;border:1px solid #1f2d3d;border-radius:9px;margin-top:8px;background:#0e1620}"
      + ".rf-brow.rf-best{border-color:#5fd38a;background:#0e2017}"
      + ".rf-bmain{display:flex;flex-direction:column;gap:2px;min-width:150px}.rf-bsys{color:#7f93a8;font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding-left:2px}"
      + ".rf-binfo{display:flex;flex-wrap:wrap;gap:5px;align-items:center;flex:1 1 180px}"
      + ".rf-btag{font-size:12px;padding:2px 7px;border-radius:5px;border:1px solid #1f2d3d;color:#9fb0c2}.rf-btag.rf-pos{color:#5fd38a;border-color:rgba(95,211,138,.4)}.rf-btag.rf-neg{color:#ff8f8f;border-color:rgba(255,122,122,.3)}"
      + ".rf-badge{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#04110c;background:#5fd38a;border-radius:5px;padding:2px 7px}"
      + ".rf-dim2{color:#8d9bb0;font-size:12px;font-style:italic}"
      + ".rf-note{color:#7f93a8;font-size:12px;margin-top:8px;line-height:1.45}";
    document.head.appendChild(s);
  }

  var tickTimer = null;
  function startTick() {
    if (tickTimer) { return }
    tickTimer = setInterval(function () {
      var now = Date.now(), any = false;
      document.querySelectorAll(".rf-job[data-end]").forEach(function (card) {
        any = true;
        var end = parseInt(card.getAttribute("data-end"), 10), left = card.querySelector(".rf-left");
        if (left) { left.textContent = fmtLeft(end - now) }
        if (end - now <= 0) { card.classList.add("rf-ready") } else { card.classList.remove("rf-ready") }
      });
      if (!any) { clearInterval(tickTimer); tickTimer = null }
    }, 1000);
  }

  function refineryList() {
    var R = (window.__SC_MAP_LINK || {}).refineries || [];
    var bySys = {};
    R.forEach(function (r) { var s = r.s || "Other"; if (!bySys[s]) { bySys[s] = [] } bySys[s].push(r) });
    return bySys;
  }
  function mapLink(r) { return MAP + "#refinery/" + encodeURIComponent(r.s || "") + "/" + encodeURIComponent(r.n); }

  function build() {
    var wrap = el("div", null, "rf-wrap"); wrap.id = "rf-wrap";

    /* --- Job tracker --- */
    wrap.appendChild(el("h3", "Refinery Job Tracker"));
    wrap.appendChild(el("p", "Queued a refinery work order? Type what the terminal quoted and track the countdown here. Jobs run in real time whether you are logged in or not, so this is your reminder for when to come back. Saved in this browser.", "rf-sub"));
    var card = el("div", null, "rf-card");
    var form = el("div", null, "rf-form");
    function field(label, node) { var f = el("label", null, "rf-field"); f.appendChild(el("span", label)); f.appendChild(node); return f }
    var oreIn = el("input"); oreIn.placeholder = "e.g. Quantainium";
    var methSel = el("select"); METHODS.forEach(function (m) { var o = el("option", m[0]); o.value = m[0]; methSel.appendChild(o) });
    var stationSel = el("select"); var o0 = el("option", "— any —"); o0.value = ""; stationSel.appendChild(o0);
    var bySys = refineryList();
    Object.keys(bySys).sort().forEach(function (s) { bySys[s].forEach(function (r) { var o = el("option", r.n + " (" + s + ")"); o.value = r.n; stationSel.appendChild(o) }) });
    var dH = el("input"); dH.type = "number"; dH.min = "0"; dH.placeholder = "h";
    var dM = el("input"); dM.type = "number"; dM.min = "0"; dM.placeholder = "m";
    var timeBox = el("div", null, "rf-time"); timeBox.appendChild(dH); timeBox.appendChild(dM);
    var scuIn = el("input"); scuIn.type = "number"; scuIn.min = "0"; scuIn.placeholder = "SCU out";
    var costIn = el("input"); costIn.type = "number"; costIn.min = "0"; costIn.placeholder = "aUEC";
    var priceIn = el("input"); priceIn.type = "number"; priceIn.min = "0"; priceIn.placeholder = "aUEC/SCU";
    var crewIn = el("input"); crewIn.type = "number"; crewIn.min = "1"; crewIn.value = "1";
    form.appendChild(field("Material", oreIn));
    form.appendChild(field("Method", methSel));
    form.appendChild(field("Refinery", stationSel));
    form.appendChild(field("Time (quoted)", timeBox));
    form.appendChild(field("Yield", scuIn));
    form.appendChild(field("Cost", costIn));
    form.appendChild(field("Sell price", priceIn));
    form.appendChild(field("Crew", crewIn));
    var addBtn = el("button", "Start tracking");
    form.appendChild(field(" ", addBtn));
    card.appendChild(form);
    wrap.appendChild(card);
    var jobsBox = el("div"); wrap.appendChild(jobsBox);

    function renderJobs() {
      jobsBox.textContent = "";
      var jobs = loadJobs();
      if (!jobs.length) { jobsBox.appendChild(el("p", "No jobs tracked yet. Add one above after you place a work order.", "rf-sub")); return }
      jobs.sort(function (a, b) { return (a.start + a.dur * 1000) - (b.start + b.dur * 1000) });
      jobs.forEach(function (j) {
        var end = j.start + j.dur * 1000;
        var card2 = el("div", null, "rf-job"); card2.setAttribute("data-end", end);
        if (end - Date.now() <= 0) { card2.classList.add("rf-ready") }
        card2.appendChild(el("div", fmtLeft(end - Date.now()), "rf-left"));
        var main = el("div", null, "rf-jmain");
        main.appendChild(el("b", j.ore || "Refinery job"));
        var meta = el("div", null, "rf-jmeta");
        meta.textContent = j.method + (j.station ? " · " + j.station : "") + " · done " + fmtClock(end);
        main.appendChild(meta); card2.appendChild(main);
        /* value: unknown price stays unknown, never zero */
        var val = el("div", null, "rf-val");
        if (j.price != null) {
          if (j.scu != null) {
            var gross = j.price * j.scu, net = gross - (j.cost || 0), crew = intOr(j.crew, 1);
            var line = el("span"); line.textContent = "Net " + Math.round(net).toLocaleString() + " aUEC";
            val.appendChild(line);
            if (crew > 1) { var per = Math.floor(net / crew); val.appendChild(el("div", crew + "-way: " + per.toLocaleString() + " each" + (net - per * crew > 0 ? " (+" + (net - per * crew) + " to one)" : ""), "rf-dim")) }
          } else { val.appendChild(el("span", "Set yield for value", "rf-dim")) }
        } else { val.appendChild(el("span", j.scu != null ? "Set a sell price for value" : "Value: price unknown", "rf-dim")) }
        card2.appendChild(val);
        var btns = el("div", null, "rf-jbtns");
        var done = el("button", "Done", "rf-done"); done.onclick = function () { removeJob(j.id) };
        var rm = el("button", "Remove", "rf-rm"); rm.onclick = function () { removeJob(j.id) };
        btns.appendChild(done); btns.appendChild(rm); card2.appendChild(btns);
        jobsBox.appendChild(card2);
      });
      startTick();
    }
    function removeJob(id) { saveJobs(loadJobs().filter(function (x) { return x.id !== id })); renderJobs() }
    addBtn.onclick = function () {
      var dur = (intOr(dH.value, 0) * 3600) + (intOr(dM.value, 0) * 60);
      if (dur <= 0) { dur = intOr(dH.value, 0) * 3600; }
      if (dur <= 0) { dH.focus(); dH.style.borderColor = "#ff7a7a"; return }
      dH.style.borderColor = "";
      var jobs = loadJobs();
      jobs.push({ id: "j" + Date.now() + Math.floor(Math.random() * 1000), ore: oreIn.value.slice(0, 40), method: methSel.value,
        station: stationSel.value.slice(0, 50), start: Date.now(), dur: dur,
        scu: numOrNull(scuIn.value), cost: numOrNull(costIn.value), price: numOrNull(priceIn.value), crew: intOr(crewIn.value, 1) });
      saveJobs(jobs);
      oreIn.value = ""; dH.value = ""; dM.value = ""; scuIn.value = ""; costIn.value = ""; priceIn.value = "";
      renderJobs();
    };
    renderJobs();

    /* --- Refineries, their ore bonuses, and the best one for your haul --- */
    wrap.appendChild(el("h3", "Refineries & Ore Bonuses"));
    wrap.appendChild(el("p", "Each refinery refines some ores better than others — the yield bonus the mobiGlas shows. Pick what you're hauling to rank the refineries by that bonus, then Show On Map to plot the trip. (The map picks the nearest one for distance.)", "rf-sub"));
    var bonusCard = el("div", null, "rf-card");
    var picked = {};
    bonusCard.appendChild(el("div", "What are you refining?", "rf-lab2"));
    var pickRow = el("div", null, "rf-chips"); bonusCard.appendChild(pickRow);
    var listBox = el("div"); bonusCard.appendChild(listBox);
    function flatRefs() { var out = []; Object.keys(bySys).forEach(function (s) { bySys[s].forEach(function (r) { out.push(r) }) }); return out; }
    function renderRefs() {
      listBox.textContent = "";
      var ores = Object.keys(picked);
      var refs = flatRefs().map(function (r) {
        var score = null, parts = [];
        ores.forEach(function (o) { var v = refBonus(r.n, o); if (v != null) { score = (score == null ? 0 : score) + v; parts.push([o, v]) } });
        return { r: r, score: score, parts: parts, top: topBonuses(r.n) };
      });
      if (ores.length) { refs.sort(function (a, b) { return (b.score == null ? -1e9 : b.score) - (a.score == null ? -1e9 : a.score) }); }
      else { refs.sort(function (a, b) { return a.r.n < b.r.n ? -1 : 1 }); }
      refs.forEach(function (x, i) {
        var best = false; if (ores.length) { if (i === 0) { if (x.score != null) { best = true } } }
        var row = el("div", null, best ? "rf-brow rf-best" : "rf-brow");
        var left = el("div", null, "rf-bmain");
        var a = el("a", null, "rf-lbtn"); a.href = mapLink(x.r); a.target = "_blank"; a.rel = "noopener";
        a.appendChild(el("span", "◉", "rf-pin")); a.appendChild(el("span", x.r.n));
        left.appendChild(a); left.appendChild(el("span", x.r.s || "", "rf-bsys"));
        row.appendChild(left);
        var info = el("div", null, "rf-binfo");
        if (ores.length) {
          if (x.score == null) { info.appendChild(el("span", "no bonus data", "rf-dim2")); }
          else { if (best) { info.appendChild(el("span", "Best for your ore", "rf-badge")) } x.parts.forEach(function (p) { info.appendChild(bonusTag(p[0], p[1])) }); }
        } else {
          if (!x.top.length) { info.appendChild(el("span", "no bonus data", "rf-dim2")); }
          else { x.top.slice(0, 4).forEach(function (p) { info.appendChild(bonusTag(p[0], p[1])) }); }
        }
        row.appendChild(info); listBox.appendChild(row);
      });
    }
    allBonusOres().forEach(function (o) {
      var c = el("span", o, "rf-chip");
      c.onclick = function () { if (picked[o]) { delete picked[o]; c.classList.remove("rf-chon") } else { picked[o] = 1; c.classList.add("rf-chon") } renderRefs() };
      pickRow.appendChild(c);
    });
    wrap.appendChild(bonusCard);
    renderRefs();
    return wrap;
  }

  function inject() {
    var host = document.getElementById("tab-content");
    if (!host) { return }
    if (document.getElementById("rf-wrap")) { return }
    injectStyle();
    host.insertBefore(build(), host.firstChild);
  }

  /* The Refining tab is re-rendered on every switch, so re-inject each time it
     becomes active. Wrap the page's global switchTab. */
  function hook() {
    var orig = window.switchTab;
    if (typeof orig === "function") {
      window.switchTab = function (t) { var r = orig.apply(this, arguments); if (t === "refine") { setTimeout(inject, 0) } return r };
    }
    if (window.activeTab === "refine" || (location.search.indexOf("refine") >= 0)) { setTimeout(inject, 0) }
  }
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", hook) } else { hook() }
})();
