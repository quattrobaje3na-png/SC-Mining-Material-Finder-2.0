/* Mining Widgets add-on: Signature Scanner + Compare Matrix.
   Two standalone sections appended to the finder. Data comes from the same
   mining_compiled.json / mining_equipment.json the tool already loads (the
   WordPress build serves them from inlined objects by filename).
   WordPress-safe: no "&&" anywhere, and the DOM is built with createElement
   only (no literal tags in strings), so wpautop and the ampersand filter leave
   it alone. */
(function () {
  "use strict";
  var HEADCOLS = [["Power", "Mining Laser Power"], ["Instab", "Laser Instability"],
    ["Resist", "Resistance"], ["Window size", "Optimal Charge Window Size"],
    ["Window rate", "Optimal Charge Window Rate"], ["Inert", "Inert Material Level"],
    ["Slots", "Module Slots"], ["Opt. range", "Optimal Range"]];
  var EM = "—";

  /* Accessors for the page's own cart state. These are top-level let/var/function
     in the page script, so they share this script's global scope; typeof guards
     keep the widget working if equipment never loaded. The cart (shoppingList),
     the route engine (computeShoppingRoute) and the map link (buyRouteLink) are
     all the gear tab's own, so both carts run the one code path. */
  function pShoppingList() { return (typeof shoppingList !== "undefined") ? shoppingList : null }
  function pEquipById() { return (typeof EQUIP_BY_ID !== "undefined") ? EQUIP_BY_ID : null }
  function pPlayerLoc() { return (typeof playerLocation !== "undefined") ? playerLocation : null }
  function pSaveList() { if (typeof saveShoppingList === "function") { saveShoppingList() } }
  function pUpdateLabel() { if (typeof updateCartTabLabel === "function") { updateCartTabLabel() } }
  function pSavePlayerLoc() { if (typeof savePlayerLocation === "function") { savePlayerLocation() } }
  function pLocOpts() { return (typeof getPlayerLocationOptions === "function") ? getPlayerLocationOptions() : {} }
  function cartItems() {
    var list = pShoppingList(), by = pEquipById(); if (!list || !by) { return [] }
    var out = [];
    list.forEach(function (qty, id) { var it = by[id]; if (it) { out.push(Object.assign({}, it, { qty: qty })) } });
    return out;
  }

  function el(t, txt, cls) { var e = document.createElement(t); if (txt != null) { e.textContent = txt } if (cls) { e.className = cls } return e }
  function num(v) { var m = String(v == null ? "" : v).match(/-?[0-9.]+/); return m ? parseFloat(m[0]) : null }
  function oreRS(o) { var xs = []; o.rows.forEach(function (r) { if (r.rs != null) { xs.push(r.rs) } }); return xs }

  function getJSON(name) {
    return fetch(name).then(function (r) { return r.json() });
  }

  function buildOres(mc) {
    var ores = {};
    (mc.signatures || []).forEach(function (s) {
      var note = s.note || "";
      var mi = note.match(/Instab[^0-9-]*(-?[0-9.]+)/);
      var mr = note.match(/Res[^0-9-]*(-?[0-9.]+)/);
      if (!ores[s.name]) { ores[s.name] = { name: s.name, tier: s.tier, rows: [] } }
      ores[s.name].rows.push({ method: s.method, rs: s.rs,
        instab: mi ? parseFloat(mi[1]) : null, res: mr ? parseFloat(mr[1]) : null });
    });
    return Object.keys(ores).map(function (k) { return ores[k] });
  }
  function buildHeads(eq) {
    return (eq.items || []).filter(function (i) { return i.category === "Mining Laser Heads" })
      .map(function (h) { return { id: h.id, name: h.name, size: h.size, attr: h.attributes || {}, vendors: h.vendors || [] } });
  }
  function buildModules(eq) {
    return (eq.items || []).filter(function (i) { return i.category === "Mining Modules" })
      .map(function (m) { return { id: m.id, name: m.name, attr: m.attributes || {}, type: (m.attributes || {})["Item Type"] || "", vendors: m.vendors || [] } });
  }
  function buildGadgets(eq) {
    return (eq.items || []).filter(function (i) { return i.category === "Gadgets" })
      .map(function (g) { return { id: g.id, name: g.name, attr: g.attributes || {}, vendors: g.vendors || [] } });
  }

  /* ---- Loadout math: ported from recipes/mining_loadout_calc.py combine().
     MULTIPLIER stats (Mining/Extraction Laser Power) are x N/100 and only on modules
     (on a head the same label is the base power range). Every other percentage stat
     COMPOUNDS multiplicatively across head + modules + gadget -- net = (prod(1+v/100) - 1)
     x 100 -- then applies to the rock base. This matches scminer.rocks (verified in their
     client: resistance/instability/greenZone/inert run "percent-multi", power runs "multi")
     and keeps a stacked modifier from ever driving a stat past -100%, which a plain sum did
     (Arbor MH2 -35 + BoreMax -70 summed to -105%). Still the community bridge, not stated in
     the files -- an in-game reading would settle sum vs compound for good. */
  var MULT_STATS = { "Mining Laser Power": 1, "Extraction Laser Power": 1 };
  var CANON = { "Optimal Charge Rate": "Optimal Charge Window Rate", "Instability": "Laser Instability" };
  var ADD_STATS = { "Laser Instability": 1, "Resistance": 1, "Optimal Charge Window Size": 1,
    "Optimal Charge Window Rate": 1, "Inert Material Level": 1, "Shatter Damage": 1,
    "Catastrophic Charge Rate": 1, "Cluster Modifier": 1 };
  function pctv(s) { var m = String(s == null ? "" : s).match(/-?[0-9]+(?:\.[0-9]+)?/); return m ? parseFloat(m[0]) : null }
  function headRange(h) { var m = String((h.attr || {})["Mining Laser Power"] || "").match(/([0-9.]+)\s*-\s*([0-9.]+)/); return m ? [parseFloat(m[1]), parseFloat(m[2])] : [null, null] }
  function rockBase(o) {
    var rows = ((o || {}).rows || []).filter(function (r) { return r.res != null || r.instab != null });
    var r = rows[0] || ((o || {}).rows || [])[0] || {};
    return { res: r.res, instab: r.instab };
  }
  function combine(head, mods, gadget, rock) {
    var parts = [{ kind: "head", it: head }];
    mods.forEach(function (m) { if (m) { parts.push({ kind: "module", it: m }) } });
    if (gadget) { parts.push({ kind: "gadget", it: gadget }) }
    var prod = {}, powerMult = 1, extractMult = 1, contrib = [];
    parts.forEach(function (p) {
      var A = p.it.attr || {};
      Object.keys(A).forEach(function (label) {
        var raw = A[label];
        if (MULT_STATS[label]) {
          if (p.kind === "head") { return }
          var v = pctv(raw); if (v == null) { return }
          if (label === "Mining Laser Power") { powerMult *= v / 100 } else { extractMult *= v / 100 }
          contrib.push([p.it.name, label, "×" + (v / 100).toFixed(2)]);
          return;
        }
        var lab = CANON[label] || label;
        if (!ADD_STATS[lab]) { return }
        var v2 = pctv(raw); if (v2 == null) { return }
        prod[lab] = (prod[lab] == null ? 1 : prod[lab]) * (1 + v2 / 100);   // percent-multi: compound
        contrib.push([p.it.name, lab, (v2 >= 0 ? "+" : "") + v2 + "%"]);
      });
    });
    /* net modifier per stat = (compounded product - 1) x 100, for display and for the rock */
    var add = {};
    Object.keys(prod).forEach(function (k) { add[k] = Math.round((prod[k] - 1) * 10000) / 100 });
    var rng = headRange(head), rb = rockBase(rock);
    var resP = prod["Resistance"] == null ? 1 : prod["Resistance"];
    var insP = prod["Laser Instability"] == null ? 1 : prod["Laser Instability"];
    return {
      baseRange: rng, powerMult: powerMult, extractMult: extractMult,
      effPowerMax: (rng[1] != null ? Math.round(rng[1] * powerMult * 10) / 10 : null),
      add: add, contrib: contrib, resMod: (resP - 1) * 100, insMod: (insP - 1) * 100,
      rockRes: rb.res, rockIns: rb.instab,
      effRes: (rb.res != null ? Math.round(rb.res * resP * 10000) / 10000 : null),
      effIns: (rb.instab != null ? Math.round(rb.instab * insP * 100) / 100 : null)
    };
  }

  function injectStyle() {
    if (document.getElementById("mw-style")) { return }
    var s = document.createElement("style"); s.id = "mw-style";
    s.textContent = ".mw-wrap{max-width:1000px;margin:24px auto;padding:0 16px;color:#d6e2f0;font:15px/1.5 system-ui,Segoe UI,Roboto,sans-serif}"
      + ".mw-wrap h2{font-size:18px;letter-spacing:.04em;text-transform:uppercase;color:#36c6ff;margin:28px 0 8px}"
      + ".mw-card{background:#121a24;border:1px solid #1f2d3d;border-radius:10px;padding:14px;margin-bottom:10px}"
      + ".mw-sub{color:#7f93a8;font-size:13px;margin:0 0 10px}"
      + ".mw-wrap input,.mw-wrap select,.mw-wrap button{background:#0e1620;color:#d6e2f0;border:1px solid #1f2d3d;border-radius:7px;padding:8px 10px;font:inherit}"
      + ".mw-wrap button{cursor:pointer;border-color:#36c6ff;color:#36c6ff}.mw-wrap button:hover{background:#0e2230}"
      + ".mw-wrap table{border-collapse:collapse;width:100%;margin-top:8px;font-size:14px}"
      + ".mw-wrap th,.mw-wrap td{border-bottom:1px solid #1f2d3d;padding:6px 8px;text-align:left}"
      + ".mw-wrap th{color:#7f93a8;font-weight:600;white-space:nowrap}"
      + ".mw-pill{display:inline-block;padding:1px 7px;border-radius:20px;font-size:12px;border:1px solid #1f2d3d;color:#7f93a8}.mw-pill.mw-near{color:#ffb43a;border-color:#ffb43a}"
      + ".mw-chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 10px}.mw-chip{border:1px solid #1f2d3d;border-radius:20px;padding:4px 10px;cursor:pointer;font-size:13px}.mw-chip.mw-on{border-color:#36c6ff;color:#36c6ff;background:#0e2230}"
      + ".mw-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}"
      + ".mw-seg{display:inline-flex;border:1px solid #1f2d3d;border-radius:7px;overflow:hidden}.mw-seg button{border:0;border-radius:0}.mw-seg button.mw-on{background:#0e2230;color:#36c6ff}"
      + ".mw-barrow{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px}"
      + ".mw-bar{flex:1 1 150px;display:flex;align-items:center;gap:7px;padding:7px 11px;cursor:pointer;user-select:none;color:#36c6ff;font-weight:600;letter-spacing:.03em;text-transform:uppercase;font-size:12px;border:1px solid #1f2d3d;border-radius:8px;background:#121a24}"
      + ".mw-bar:hover{background:#0e2230}.mw-bar.mw-on{border-color:#36c6ff;background:#0e2230}"
      + ".mw-chev{transition:transform .15s;font-size:12px;color:#7f93a8}.mw-bar.mw-on .mw-chev{transform:rotate(90deg)}"
      + ".mw-body{display:none;border:1px solid #1f2d3d;border-radius:10px;padding:12px;margin-bottom:8px;background:#121a24}.mw-body.mw-open{display:block}"
      + ".mw-body .mw-card{border:0;background:transparent;padding:0;margin:0}"
      + ".mw-field{display:flex;flex-direction:column;gap:3px}.mw-lab{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#7f93a8}"
      + ".mw-h3{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#36c6ff;margin:12px 0 4px;font-weight:600}"
      + ".mw-kvrow{display:flex;justify-content:space-between;gap:12px;padding:3px 0;border-bottom:1px solid #16202c}"
      + ".mw-k{color:#7f93a8}.mw-v{font-variant-numeric:tabular-nums;text-align:right}.mw-good{color:#5fd38a}.mw-bad{color:#ff7a7a}"
      + ".mw-warn{color:#ffb43a;font-size:13px;margin:8px 0 0;line-height:1.4}"
      + ".mw-wrap details{margin-top:8px}.mw-wrap summary{cursor:pointer;color:#7f93a8;font-size:13px}"
      + ".mw-reslt{background:#0e1620;border:1px solid #1f2d3d;border-radius:8px;padding:12px;margin-top:10px}"
      + ".mw-cart{margin-top:14px;padding-top:12px;border-top:1px solid #1f2d3d}.mw-ccount{color:#7f93a8;font-size:13px;align-self:center}"
      + ".mw-wrap small{color:#7f93a8}";
    document.head.appendChild(s);
  }

  function render(ORES, HEADS, MODULES, GADGETS) {
    if (document.getElementById("mw-wrap")) { return }
    injectStyle();
    var wrap = el("div"); wrap.id = "mw-wrap"; wrap.className = "mw-wrap";

    /* Signature Scanner (collapsible) */
    var c1 = el("div", null, "mw-card");
    c1.appendChild(el("p", "Type a radar signature (RS) from your scan — one node or a whole cluster — to identify the mineral and the node count.", "mw-sub"));
    var r1 = el("div", null, "mw-row");
    var inp = el("input"); inp.type = "number"; inp.placeholder = "e.g. 3170"; inp.style.width = "160px"; inp.id = "mw-rsin";
    var go = el("button", "Identify"); var hint = el("small"); hint.id = "mw-hint";
    r1.appendChild(inp); r1.appendChild(go); r1.appendChild(hint); c1.appendChild(r1);
    var out1 = el("div"); out1.id = "mw-rsout"; c1.appendChild(out1);

    function scan() {
      out1.textContent = "";
      var q = num(inp.value);
      if (q == null) { out1.appendChild(el("p", "Enter a radar signature value.", "mw-sub")); return }
      /* A cluster's reading is one node's base signature times the node count, so
         match the entered value against base x 1..12 nodes (what the old
         Signature Checker tab did), not just a single node. */
      var hits = [];
      ORES.forEach(function (o) {
        o.rows.forEach(function (r) {
          if (r.rs == null) { return }
          for (var n = 1; n <= 12; n++) {
            var cand = r.rs * n, pct = Math.abs(cand - q) / cand * 100;
            if (pct <= 6) { hits.push({ name: o.name, tier: o.tier, method: r.method, rs: r.rs, nodes: n, cluster: cand, instab: r.instab, res: r.res, d: Math.abs(cand - q), pct: pct }); }
          }
        });
      });
      hits.sort(function (a, b) { return a.d - b.d });
      if (!hits.length) { out1.appendChild(el("p", "No mineral within 6% of that signature, as a single node or a cluster. Try the exact reading from your scan.", "mw-sub")); return }
      var t = el("table"); var hr = el("tr");
      ["Mineral", "Tier", "Method", "Base sig", "Nodes", "Instability", "Resistance", ""].forEach(function (h) { hr.appendChild(el("th", h)) }); t.appendChild(hr);
      hits.slice(0, 14).forEach(function (h) {
        var tr = el("tr");
        tr.appendChild(el("td", h.name)); tr.appendChild(el("td", h.tier || EM)); tr.appendChild(el("td", h.method || EM));
        tr.appendChild(el("td", h.rs)); tr.appendChild(el("td", "×" + h.nodes)); tr.appendChild(el("td", h.instab == null ? EM : h.instab)); tr.appendChild(el("td", h.res == null ? EM : h.res));
        var td = el("td"); var near = el("span", (h.pct < 0.5 ? "exact" : ("±" + h.pct.toFixed(1) + "%")), "mw-pill"); if (h.pct < 2) { near.className = "mw-pill mw-near" } td.appendChild(near); tr.appendChild(td);
        t.appendChild(tr);
      });
      out1.appendChild(t);
    }
    go.onclick = scan; inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { scan() } });
    var allrs = []; ORES.forEach(function (o) { oreRS(o).forEach(function (x) { allrs.push(x) }) });
    if (allrs.length) { hint.textContent = "signatures range " + Math.min.apply(null, allrs) + "–" + Math.max.apply(null, allrs) }

    /* Compare (collapsible): ores, heads, modules or gadgets, side by side */
    var c2 = el("div", null, "mw-card");
    var MODULE_COLS = [["Type", "Item Type"], ["Power", "Mining Laser Power"], ["Extract", "Extraction Laser Power"],
      ["Window size", "Optimal Charge Window Size"], ["Charge rate", "Optimal Charge Rate"],
      ["Instab", "Laser Instability"], ["Resist", "Resistance"], ["Inert", "Inert Material Level"],
      ["Shatter", "Shatter Damage"], ["Uses", "Uses"]];
    var GADGET_COLS = [["Window size", "Optimal Charge Window Size"], ["Window rate", "Optimal Charge Window Rate"],
      ["Instab", "Laser Instability"], ["Resist", "Resistance"], ["Cluster", "Cluster Modifier"]];
    function gattr(it, key) {
      var a = it.attr || {};
      if (a[key] != null) { return a[key] }
      if (key === "Laser Instability") { if (a["Instability"] != null) { return a["Instability"] } }
      return null;
    }
    var MODES = { ore: ORES, head: HEADS, module: MODULES, gadget: GADGETS };
    var mode = "ore"; var picked = { ore: {}, head: {}, module: {}, gadget: {} };
    var r2 = el("div", null, "mw-row");
    var seg = el("span", null, "mw-seg"); var segBtns = {};
    [["ore", "Ores"], ["head", "Heads"], ["module", "Modules"], ["gadget", "Gadgets"]].forEach(function (p) {
      var b = el("button", p[1], p[0] === mode ? "mw-on" : ""); segBtns[p[0]] = b;
      b.onclick = function () { mode = p[0]; Object.keys(segBtns).forEach(function (k) { segBtns[k].className = (k === mode ? "mw-on" : "") }); chips(); draw() };
      seg.appendChild(b);
    });
    r2.appendChild(seg); r2.appendChild(el("small", "pick items to compare")); c2.appendChild(r2);
    var chipBox = el("div", null, "mw-chips"); c2.appendChild(chipBox);
    var out2 = el("div"); c2.appendChild(out2);

    function chips() {
      chipBox.textContent = "";
      (MODES[mode] || []).forEach(function (it) {
        var ch = el("div", it.name.replace(" Mining Laser", ""), "mw-chip"); if (picked[mode][it.name]) { ch.className = "mw-chip mw-on" }
        ch.onclick = function () { if (picked[mode][it.name]) { delete picked[mode][it.name] } else { picked[mode][it.name] = 1 } chips(); draw() };
        chipBox.appendChild(ch);
      });
    }
    function draw() {
      out2.textContent = "";
      var names = Object.keys(picked[mode]), list = MODES[mode] || [];
      if (names.length < 1) { out2.appendChild(el("p", "Pick one or more to compare side by side.", "mw-sub")); return }
      var t = el("table");
      function row(nameCell, cells) { var tr = el("tr"); tr.appendChild(el("td", nameCell)); cells.forEach(function (v) { tr.appendChild(el("td", v == null ? EM : v)) }); t.appendChild(tr) }
      if (mode === "ore") {
        var cols = [["Tier", "tier"], ["Best signature", "rs"], ["Instability", "instab"], ["Resistance", "res"], ["Methods", "methods"]];
        var hr = el("tr"); hr.appendChild(el("th", "Mineral")); cols.forEach(function (c) { hr.appendChild(el("th", c[0])) }); t.appendChild(hr);
        names.forEach(function (n) {
          var o = list.filter(function (x) { return x.name === n })[0]; if (!o) { return }
          var rsAll = oreRS(o); var r0 = o.rows[0] || {};
          row(o.name, [o.tier || EM, (rsAll.length ? Math.max.apply(null, rsAll) : EM), (r0.instab == null ? EM : r0.instab), (r0.res == null ? EM : r0.res), o.rows.map(function (r) { return r.method }).join(", ")]);
        });
      } else if (mode === "head") {
        var hr2 = el("tr"); hr2.appendChild(el("th", "Head")); hr2.appendChild(el("th", "Size")); HEADCOLS.forEach(function (c) { hr2.appendChild(el("th", c[0])) }); t.appendChild(hr2);
        names.forEach(function (n) {
          var h = list.filter(function (x) { return x.name === n })[0]; if (!h) { return }
          var tr = el("tr"); tr.appendChild(el("td", h.name.replace(" Mining Laser", ""))); tr.appendChild(el("td", "S" + (h.size || EM)));
          HEADCOLS.forEach(function (c) { var v = (h.attr || {})[c[1]]; tr.appendChild(el("td", v == null ? EM : v)) }); t.appendChild(tr);
        });
      } else {
        var cols2 = (mode === "module" ? MODULE_COLS : GADGET_COLS);
        var hr3 = el("tr"); hr3.appendChild(el("th", mode === "module" ? "Module" : "Gadget")); cols2.forEach(function (c) { hr3.appendChild(el("th", c[0])) }); t.appendChild(hr3);
        names.forEach(function (n) {
          var it = list.filter(function (x) { return x.name === n })[0]; if (!it) { return }
          row(it.name, cols2.map(function (c) { return gattr(it, c[1]) }));
        });
      }
      out2.appendChild(t);
    }
    chips(); draw();

    /* Loadout Calc (collapsible) */
    var c3 = el("div", null, "mw-card");
    c3.appendChild(el("p", "Pick a laser head, fill its module slots, add a gadget and a target rock. Effective power and the rock's effective resistance and instability update as you change them.", "mw-sub"));
    function field(t, node) { var w = el("label", null, "mw-field"); w.appendChild(el("span", t, "mw-lab")); w.appendChild(node); return w }
    function sel(opts, withNone, val) {
      var s = el("select");
      if (withNone) { var o0 = el("option", "— none —"); o0.value = ""; s.appendChild(o0) }
      opts.forEach(function (n) { var o = el("option", n); o.value = n; if (n === val) { o.selected = true } s.appendChild(o) });
      return s;
    }
    function nameOf(x) { return x.name }
    function byName(list, n) { return list.filter(function (x) { return x.name === n })[0] }
    var headNames = HEADS.map(nameOf).sort();
    var modNames = MODULES.map(nameOf).sort();
    var gadNames = GADGETS.map(nameOf).sort();
    var rockNames = ORES.map(nameOf).sort();
    var headSel = sel(headNames, false, headNames.indexOf("Lancet MH2 Mining Laser") >= 0 ? "Lancet MH2 Mining Laser" : headNames[0]);
    var gadSel = sel(gadNames, true, "");
    var rockSel = sel(rockNames, false, rockNames.indexOf("Quantainium") >= 0 ? "Quantainium" : rockNames[0]);
    var form = el("div", null, "mw-row");
    form.appendChild(field("Head", headSel));
    var modWrap = el("span", null, "mw-row"); form.appendChild(field("Modules", modWrap));
    form.appendChild(field("Gadget", gadSel));
    form.appendChild(field("Target rock", rockSel));
    c3.appendChild(form);
    var lout = el("div"); c3.appendChild(lout);
    var modSels = [];
    function rebuildMods() {
      modWrap.textContent = ""; modSels = [];
      var h = byName(HEADS, headSel.value);
      var slots = h ? (parseInt((h.attr || {})["Module Slots"], 10) || 0) : 0;
      for (var i = 0; i < slots; i++) { var s = sel(modNames, true, ""); s.onchange = recalc; modWrap.appendChild(s); modSels.push(s) }
      if (!slots) { modWrap.appendChild(el("small", "no module slots")) }
    }
    function kv(k, v, cls) { var d = el("div", null, "mw-kvrow"); d.appendChild(el("span", k, "mw-k")); d.appendChild(el("span", v, cls ? "mw-v " + cls : "mw-v")); return d }
    function recalc() {
      lout.textContent = "";
      var h = byName(HEADS, headSel.value); if (!h) { return }
      var rock = byName(ORES, rockSel.value);
      var mods = modSels.map(function (s) { return byName(MODULES, s.value) }).filter(function (x) { return x });
      var g = byName(GADGETS, gadSel.value) || null;
      var r = combine(h, mods, g, rock || { rows: [] });
      var res = el("div", null, "mw-reslt");
      res.appendChild(el("div", "Effective mining power", "mw-h3"));
      res.appendChild(kv("Max power", (r.effPowerMax == null ? EM : r.effPowerMax) + (r.powerMult !== 1 ? "   (base " + r.baseRange[1] + " × " + r.powerMult.toFixed(3) + ")" : "")));
      if (r.extractMult !== 1) { res.appendChild(kv("Extraction rate", "× " + r.extractMult.toFixed(3))) }
      res.appendChild(el("div", "Against " + (rock ? rock.name : EM), "mw-h3"));
      res.appendChild(kv("Resistance", (r.rockRes == null ? EM : r.rockRes) + "  →  " + (r.effRes == null ? EM : r.effRes), r.resMod < 0 ? "mw-good" : (r.resMod > 0 ? "mw-bad" : "")));
      res.appendChild(kv("Instability", (r.rockIns == null ? EM : r.rockIns) + "  →  " + (r.effIns == null ? EM : r.effIns), r.insMod < 0 ? "mw-good" : (r.insMod > 0 ? "mw-bad" : "")));
      if (r.insMod <= -100) { res.appendChild(el("p", "Combined instability modifier is " + r.insMod + "%, past −100%. The files don't say whether the game clamps extreme stacks, so read this as a lower bound, not a literal value.", "mw-warn")) }
      var addKeys = Object.keys(r.add).filter(function (k) { if (k === "Resistance") { return false } if (k === "Laser Instability") { return false } return true });
      if (addKeys.length) {
        res.appendChild(el("div", "Other modifiers (summed)", "mw-h3"));
        var tt = el("table");
        addKeys.forEach(function (k) { var tr = el("tr"); tr.appendChild(el("td", k)); tr.appendChild(el("td", (r.add[k] >= 0 ? "+" : "") + (Math.round(r.add[k] * 100) / 100) + "%")); tt.appendChild(tr) });
        res.appendChild(tt);
      }
      if (r.contrib.length) {
        var det = el("details"); det.appendChild(el("summary", "How each piece contributes"));
        var ct = el("table");
        r.contrib.forEach(function (c) { var tr = el("tr"); tr.appendChild(el("td", c[0])); tr.appendChild(el("td", c[1])); tr.appendChild(el("td", c[2])); ct.appendChild(tr) });
        det.appendChild(ct); res.appendChild(det);
      }
      res.appendChild(el("p", "Modifiers of the same stat compound, so two −20% give −36%, not −40%; power multiplies. The game files give each item's values but not how they combine, so treat exact totals as an estimate.", "mw-sub"));
      lout.appendChild(res);
    }
    headSel.onchange = function () { rebuildMods(); recalc() };
    gadSel.onchange = recalc; rockSel.onchange = recalc;
    rebuildMods(); recalc();

    /* --- Cart + buy route. Shares the gear tab's own shoppingList, computeShoppingRoute
       and buyRouteLink, so the two carts are one code path and one saved list. --- */
    var cart = el("div", null, "mw-cart");
    cart.appendChild(el("div", "Buy this loadout", "mw-h3"));
    var cartRow = el("div", null, "mw-row");
    var addCartBtn = el("button", "Add loadout to buy list");
    var routeBtn = el("button", "Plan buy route on map");
    var cartCount = el("span", "", "mw-ccount");
    cartRow.appendChild(addCartBtn); cartRow.appendChild(routeBtn); cartRow.appendChild(cartCount);
    cart.appendChild(cartRow);
    /* Location picker: the shared playerLocation, the same place the gear tab
       sets. Any place the map can place works as the route start, so a planet or
       moon is fine; picking nothing makes the map ask for a start. */
    var locRow = el("div", null, "mw-row"); locRow.style.marginTop = "8px";
    var locSel = el("select"); locSel.style.minWidth = "210px";
    function fillLoc() {
      locSel.textContent = "";
      var opts = pLocOpts(), pl = pPlayerLoc() || { system: "", region: "" };
      var o0 = el("option", "— where are you? —"); o0.value = ""; locSel.appendChild(o0);
      Object.keys(opts).forEach(function (sys) {
        var og = document.createElement("optgroup"); og.label = sys;
        (opts[sys] || []).forEach(function (place) {
          var o = el("option", place); o.value = sys + "|" + place;
          if (pl.system === sys) { if (pl.region === place) { o.selected = true } }
          og.appendChild(o);
        });
        locSel.appendChild(og);
      });
    }
    locSel.onchange = function () {
      var pl = pPlayerLoc(); if (!pl) { return }
      var v = locSel.value;
      if (v) { var p = v.split("|"); pl.system = p[0]; pl.region = p[1]; } else { pl.system = ""; pl.region = ""; }
      pSavePlayerLoc();
    };
    locRow.appendChild(field("Your location", locSel));
    cart.appendChild(locRow);
    var cartMsg = el("div", null, "mw-sub"); cartMsg.style.margin = "7px 0 0"; cart.appendChild(cartMsg);
    function refreshCart() { var n = cartItems().length; cartCount.textContent = n ? (n + " in buy list") : "buy list empty"; fillLoc() }
    addCartBtn.onclick = function () {
      var list = pShoppingList(); if (!list) { cartMsg.textContent = "The equipment list has not loaded yet — open the Loadout & Gear tab once."; return }
      var ids = [], h = byName(HEADS, headSel.value);
      if (h) { if (h.id != null) { ids.push(h.id) } }
      modSels.forEach(function (s) { var m = byName(MODULES, s.value); if (m) { if (m.id != null) { ids.push(m.id) } } });
      var g = byName(GADGETS, gadSel.value); if (g) { if (g.id != null) { ids.push(g.id) } }
      var added = 0; ids.forEach(function (id) { if (!list.has(id)) { list.set(id, 1); added++ } });
      pSaveList(); pUpdateLabel(); refreshCart();
      cartMsg.textContent = added ? (added + " item" + (added > 1 ? "s" : "") + " added. Set where you are, then Plan buy route on map.") : "Those are already in your buy list.";
    };
    routeBtn.onclick = function () {
      var items = cartItems();
      if (!items.length) { cartMsg.textContent = "Add the loadout to your buy list first."; return }
      var api = window.__scMapLink;
      if (!api || typeof api.buyRouteLink !== "function") { cartMsg.textContent = "The map link is not available."; return }
      var link = api.buyRouteLink(items);
      if (!link) { cartMsg.textContent = "None of those items is sold at a known terminal."; return }
      window.open(link, "_blank", "noopener");
    };
    refreshCart();
    c3.appendChild(cart);

    var barRow = el("div", null, "mw-barrow");
    function mkBar(title, body) {
      var bar = el("div", null, "mw-bar"); bar.appendChild(el("span", "▸", "mw-chev")); bar.appendChild(el("span", title));
      var bd = el("div", null, "mw-body"); bd.appendChild(body);
      bar.onclick = function () { var on = bar.classList.toggle("mw-on"); if (on) { bd.classList.add("mw-open") } else { bd.classList.remove("mw-open") } };
      barRow.appendChild(bar); return bd;
    }
    var bd1 = mkBar("Signature Scanner", c1);
    var bd2 = mkBar("Compare", c2);
    var bd3 = mkBar("Loadout Calc", c3);
    wrap.appendChild(barRow); wrap.appendChild(bd1); wrap.appendChild(bd2); wrap.appendChild(bd3);
    /* Top of the tool: just below the Pyro PRO TIP box. */
    var anchor = document.getElementById("pyro-protip-box");
    var mount = anchor ? anchor.parentNode : null;
    if (mount) { mount.insertBefore(wrap, anchor.nextSibling) } else { document.body.appendChild(wrap) }
  }

  function boot() {
    Promise.all([getJSON("mining_compiled.json"), getJSON("mining_equipment.json")]).then(function (res) {
      render(buildOres(res[0]), buildHeads(res[1]), buildModules(res[1]), buildGadgets(res[1]));
    }).catch(function () { });
  }
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", boot) } else { boot() }
})();
