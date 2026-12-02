/* Mining Material Finder: the link to the Location Finder, and a mining trip.

   1. Every location card gets "Show On Map", which opens that body or belt on
      the Location Finder.
   2. "Add To Trip" collects locations into a trip. A trip is where you start,
      the shops to visit first, the places to mine and the refinery to take
      the ore to. The Trip Planner tab and the buy route can both add to it.
      "Open Trip On Map" hands it to the Location Finder, which draws it and
      works out the order to fly it.
   3. The refinery is chosen automatically, as the one that makes the shortest
      trip, unless the player picks one.
   4. Signed in, the trip is saved to the same account the Hauling Loop Finder
      and the Location Finder use, so it is there on the map without a link
      and on any device. Not signed in, it is kept in this browser.

   This file adds to the page and changes nothing in the tool's own code. It
   finds what the tool draws (location cards, planner stops, buy-route stops)
   and decorates it, and does so again whenever the tool redraws. */
(function () {
  'use strict';
  var MAP = 'https://citizen-starter-guide.com/star-citizen-location-finder/';
  var KEY = 'sc_mining_trip';
  var LINKED = 'sc_mining_linked';
  var CFG = {
    apiKey: 'AIzaSyBGFyBVTX6kDWpbY1bSkmo9fzdmkFBeQws',
    authDomain: 'sc-crew-resource-finder.firebaseapp.com',
    databaseURL: 'https://sc-crew-resource-finder-default-rtdb.firebaseio.com',
    projectId: 'sc-crew-resource-finder'
  };
  var SDK = ['app', 'auth', 'database'].map(function (n) {
    return 'https://www.gstatic.com/firebasejs/10.8.1/firebase-' + n + '-compat.js';
  });
  var MAX_SITES = 12;
  var MAX_SHOPS = 8;
  var JUMP_GM = 40;
  var DATA = window.__SC_MAP_LINK || {refineries: []};

  function blank() { return {sites: [], shops: [], start: null, refine: null, auto: true, ship: ''}; }
  var trip = blank();
  var acct = {state: 'off', who: '', msg: '', ref: null, form: false};
  var saveTimer = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
    });
  }
  function place(o) {
    return o && o.name ? {name: String(o.name).slice(0, 80), system: String(o.system || '').slice(0, 20)} : null;
  }
  function clean(t) {
    var out = blank();
    if (!t || typeof t !== 'object') { return out; }
    out.auto = t.auto !== false;
    out.ship = String(t.ship || '').slice(0, 40);
    (Array.isArray(t.sites) ? t.sites : []).forEach(function (s) {
      if (!s || !s.loc || out.sites.length >= MAX_SITES) { return; }
      var loc = String(s.loc).slice(0, 80);
      if (out.sites.some(function (x) { return x.loc === loc; })) { return; }
      out.sites.push({loc: loc, system: String(s.system || '').slice(0, 20),
                      mats: (Array.isArray(s.mats) ? s.mats : []).slice(0, 6).map(function (m) { return String(m).slice(0, 30); })});
    });
    (Array.isArray(t.shops) ? t.shops : []).forEach(function (s) {
      var p = place(s);
      if (!p || out.shops.length >= MAX_SHOPS) { return; }
      if (out.shops.some(function (x) { return x.name === p.name; })) { return; }
      out.shops.push(p);
    });
    out.start = place(t.start);
    out.refine = place(t.refine);
    return out;
  }
  function loadLocal() {
    try { trip = clean(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { trip = blank(); }
  }
  function saveLocal() {
    try { localStorage.setItem(KEY, JSON.stringify(trip)); } catch (e) {}
  }
  function has(loc) {
    return trip.sites.some(function (s) { return s.loc === loc; });
  }
  /* The ship picked on the Loadout tab, if the tool has one. */
  function shipKey() {
    try { return typeof loadoutShipKey === 'string' ? loadoutShipKey : ''; } catch (e) { return ''; }
  }
  function mapLink(system, loc) {
    return MAP + '#mine/' + encodeURIComponent(system) + '/' + encodeURIComponent(loc);
  }
  /* A body whose surface is not all one table: its name, or the name in
     brackets at the end ("Pyro II (Monox)"), is in the map's own list. */
  function terrainBody(loc) {
    var T = DATA.terrain || {};
    if (T[loc]) { return loc; }
    var br = /\(([^()]+)\)\s*$/.exec(loc);
    return br ? (T[br[1]] ? br[1] : '') : '';
  }
  function terrainLink(body, mat) {
    return MAP + '#terrain/' + encodeURIComponent((DATA.terrain || {})[body] || '') + '/' + encodeURIComponent(body) +
      (mat ? '/' + encodeURIComponent(mat) : '');
  }
  /* A belt gets its own "how do I get in" panel: the three rings link by name,
     Pyro's six cluster tables link to the system. From the map's own belt list. */
  function beltInfo(loc) { var B = DATA.belts || {}; return B[loc] ? B[loc] : null; }
  function beltLink(info, loc) {
    /* Grammar: #belt/<System>[/<Belt>[/<Band>[/<From>]]], each part encodeURIComponent'd.
       For a ring the band slot carries 'best': on the Aaron Halo it selects Best Band
       (the densest band and the route into it); on the Nyx rings the map ignores it and
       opens the whole belt, so one path serves all three rings. Pyro clusters take no
       belt or band. A Start From set in the trip rides in the From slot so the panel
       opens on a route instead of a prompt. */
    var from = (trip && trip.start && trip.start.name) ? encodeURIComponent(trip.start.name) : '';
    if (info.k === 'ring') {
      return MAP + '#belt/' + encodeURIComponent(info.s) + '/' + encodeURIComponent(loc) + '/best' + (from ? '/' + from : '');
    }
    return MAP + '#belt/' + encodeURIComponent(info.s) + (from ? '///' + from : '');
  }
  function tripLink() {
    var t = {sites: trip.sites, shops: trip.shops, start: trip.start, refine: trip.refine, ship: trip.ship};
    return MAP + '#trip/' + encodeURIComponent(JSON.stringify(t));
  }
  /* ONE shared buy-route builder for both carts (the gear tab's shopping list
     and the Loadout Calc's cart). It runs the page's own computeShoppingRoute to
     group the gear into the fewest stops, then builds the map's #buy/ link
     (BUY_ROUTE_MAP_CONTRACT_REPLY_FROM_MAP_CHAT): the map orders the stops into
     the shortest loop from the start itself, so we send them with their store and
     item names. The start is the player's location -- any place the map can place
     works (station, city, gate, planet or moon), and an empty start makes the map
     ask for one. Each name is encodeURIComponent'd on its own and joined with the
     BARE separators / ; : @ + so a name containing one cannot break the link. */
  function gearCartItems() {
    if (typeof shoppingList === 'undefined' || typeof EQUIP_BY_ID === 'undefined') { return []; }
    var out = [];
    shoppingList.forEach(function (qty, id) { var it = EQUIP_BY_ID[id]; if (it) { out.push(Object.assign({}, it, {qty: qty})); } });
    return out;
  }
  function shopPlace(loc) {
    var where = String(loc || '').split(',');
    return where[where.length - 1].trim().replace(/\s*\((Stanton|Pyro|Nyx)\)$/, '').replace(/^Area 18$/, 'Area18').slice(0, 80);
  }
  function buyRouteLink(items) {
    if (typeof window.computeShoppingRoute !== 'function') { return null; }
    if (!items || !items.length) { return null; }
    var pl = (typeof playerLocation !== 'undefined') ? playerLocation : null;
    var loc = (pl && pl.region && pl.system) ? pl : null;
    var route = window.computeShoppingRoute(items, loc);
    var stops = (route && route.stops) ? route.stops : [];
    if (!stops.length) { return null; }
    var E = encodeURIComponent;
    var seg = stops.slice(0, 12).map(function (st) {
      var place = shopPlace(st.location);
      var store = st.terminal ? String(st.terminal).slice(0, 60) : '';
      var its = (st.items || []).slice(0, 20).map(function (i) { return '+' + E(String(i.name).slice(0, 60)); }).join('');
      return E(st.system || '') + ':' + E(place) + (store ? '@' + E(store) : '') + its;
    }).join(';');
    return MAP + '#buy/' + E(loc ? loc.system : '') + '/' + E(loc ? loc.region : '') + '/' + seg;
  }

  /* ------------------------------------------------- where things are
     A place to mine is a planet or moon, a Lagrange point, or a FIELD: a
     ring round the star or a belt of clusters. A field is not one point, so
     it is met at whichever part of it is nearest to the rest of the trip. */
  function gap(a, b) {
    return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow((a[2] || 0) - (b[2] || 0), 2));
  }
  function fixedPos(name) {
    var br = /\(([^()]+)\)\s*$/.exec(name);
    var b = (DATA.bodies || {})[name] || (br ? (DATA.bodies || {})[br[1]] : null);
    if (b) { return {s: b[0], p: b.slice(1)}; }
    var pt = /^([A-Z]{3}-L\d)\b/.exec(name);
    var q = pt ? (DATA.points || {})[pt[1]] : null;
    if (q) { return {s: q[0], p: q.slice(1)}; }
    var st = (DATA.starts || []).concat(DATA.refineries || []).filter(function (x) { return x.n === name; })[0];
    return st && st.p ? {s: st.s, p: st.p} : null;
  }
  function fieldPos(name, near) {
    var f = (DATA.fields || {})[name];
    if (!f) { return null; }
    var ref = near && near.s === f.s ? near.p : null;
    if (f.pts) {
      var best = f.pts[0];
      if (ref) { f.pts.forEach(function (p) { if (gap(p, ref) < gap(best, ref)) { best = p; } }); }
      return {s: f.s, p: [best[0], best[1], 0]};
    }
    var ang = ref ? Math.atan2(ref[1], ref[0]) : 0;
    return {s: f.s, p: [f.r * Math.cos(ang), f.r * Math.sin(ang), 0]};
  }
  function placedSites() {
    var fixed = trip.sites.map(function (s) { return fixedPos(s.loc); });
    var startPos = trip.start ? fixedPos(trip.start.name) : null;
    return trip.sites.map(function (s, i) {
      if (fixed[i]) { return fixed[i]; }
      var f = (DATA.fields || {})[s.loc];
      if (!f) { return null; }
      /* nearest to the other places in its system, else to the start */
      var same = fixed.filter(function (x) { return x && x.s === f.s; });
      var near = null;
      if (same.length) {
        var c = [0, 0, 0];
        same.forEach(function (x) { c[0] += x.p[0]; c[1] += x.p[1]; c[2] += x.p[2] || 0; });
        near = {s: f.s, p: [c[0] / same.length, c[1] / same.length, c[2] / same.length]};
      } else if (startPos) { near = startPos; }
      return fieldPos(s.loc, near);
    });
  }

  /* ------------------------------------------------- choosing a refinery
     AUTOMATIC means: the refinery that makes the shortest trip. The trip is
     flown from place to place and ends at the refinery, so each refinery is
     scored by the whole run that ends there, not by how close it is to any
     one place. Crossing to another system goes through the gates, and a jump
     counts as extra distance because it costs time a straight line does not
     show; that is why a refinery in the same system as the rocks nearly
     always wins. A place with no position on the map cannot be measured and
     is left out of the sum. */
  function leg(a, b) {
    if (a.s === b.s) { return gap(a.p, b.p); }
    var out = (DATA.gates || {})[a.s + '>' + b.s];
    var back = (DATA.gates || {})[b.s + '>' + a.s];
    if (!out || !back) { return Infinity; }
    return gap(a.p, out) + JUMP_GM + gap(back, b.p);
  }
  function chain(from, list, end) {
    var left = list.slice();
    var cur = from;
    var total = 0;
    while (left.length) {
      var bi = 0;
      var bd = Infinity;
      left.forEach(function (x, i) { var d = leg(cur, x); if (d < bd) { bd = d; bi = i; } });
      total += bd; cur = left[bi]; left.splice(bi, 1);
    }
    return total + leg(cur, end);
  }
  function runTo(placed, end, startPos) {
    if (startPos) { return chain(startPos, placed, end); }
    var best = Infinity;
    placed.forEach(function (start, si) {
      var d = chain(start, placed.filter(function (_, i) { return i !== si; }), end);
      if (d < best) { best = d; }
    });
    return best;
  }
  function scoreRefineries() {
    var placed = placedSites().filter(Boolean);
    var startPos = trip.start ? fixedPos(trip.start.name) : null;
    var rows = (DATA.refineries || []).map(function (r) {
      return {n: r.n, s: r.s, gm: placed.length && r.p ? runTo(placed, {s: r.s, p: r.p}, startPos) : Infinity};
    });
    rows.sort(function (a, b) { return a.gm - b.gm; });
    return {rows: rows, placed: placed.length, best: rows.length && isFinite(rows[0].gm) ? rows[0] : null};
  }
  function pickRefinery() {
    if (!trip.auto) { return; }
    var sc = scoreRefineries();
    trip.refine = sc.best ? {name: sc.best.n, system: sc.best.s} : null;
  }

  /* ---------------------------------------------------------- the cards */
  function matsOf(card) {
    var out = [];
    var take = function (sel) {
      card.querySelectorAll(sel).forEach(function (td) {
        /* the name is the cell's own first text; the rest of the cell is detail */
        var first = td.firstChild;
        var m = (first && first.nodeType === 3 ? first.textContent : '').trim();
        if (m && m.length < 31 && out.indexOf(m) < 0 && out.length < 3) { out.push(m); }
      });
    };
    /* what the player filtered for, else what the place is best for */
    take('.loc-mat-row-highlight .loc-mat-name');
    if (!out.length) { take('.loc-mat-name'); }
    return out;
  }
  function decorate() {
    var grid = document.getElementById('loc-grid');
    if (grid) {
      grid.querySelectorAll('.loc-card').forEach(function (card) {
        var nameEl = card.querySelector('.loc-name');
        var sysEl = card.querySelector('.loc-sys');
        var head = card.querySelector('.loc-header');
        if (!nameEl || !head) { return; }
        var loc = nameEl.textContent.trim();
        var system = sysEl ? sysEl.textContent.trim() : '';
        var row = card.querySelector('.ml-row');
        if (!row) {
          row = document.createElement('div');
          row.className = 'ml-row';
          head.parentNode.insertBefore(row, head.nextSibling);
        }
        var inTrip = has(loc);
        var tb = terrainBody(loc);
        var bi = beltInfo(loc);
        /* only the material the player filtered for picks out a region */
        var hl = card.querySelector('.loc-mat-row-highlight .loc-mat-name');
        var tm = tb ? ((hl ? matsOf(card)[0] : '') || '') : '';
        var want = loc + '|' + system + '|' + (inTrip ? 1 : 0) + '|' + tm + '|' + (trip.start ? trip.start.name : '');
        if (row.getAttribute('data-k') === want) { return; }
        row.setAttribute('data-k', want);
        row.innerHTML = '<a class="ml-btn" target="_blank" rel="noopener" href="' + esc(mapLink(system, loc)) +
          '">Show On Map</a>' +
          (tb ? '<a class="ml-btn" target="_blank" rel="noopener" href="' + esc(terrainLink(tb, tm)) +
            '" title="Where on ' + esc(tb) + (tm ? ' ' + esc(tm) + ' is most likely' : ' each material is most likely') +
            '">Surface Hotspots</a>' : '') +
          (bi ? '<a class="ml-btn" target="_blank" rel="noopener" href="' + esc(beltLink(bi, loc)) +
            '" title="How to get into ' + esc(loc) + '">' + (bi.k === 'ring' ? 'How To Get In' : 'Nearest Clusters') + '</a>' : '') +
          '<button type="button" class="ml-btn' + (inTrip ? ' on' : '') + '" data-ml="toggle" data-loc="' + esc(loc) +
          '" data-sys="' + esc(system) + '">' + (inTrip ? 'In Trip &#10003;' : 'Add To Trip') + '</button>';
      });
    }
    /* the Trip Planner's stops, and the buy route's shops: one button each */
    var stops = document.querySelectorAll('.trip-stop');
    if (stops.length) { extra('ml-plan', stops[stops.length - 1], 'plan', 'Add These Stops To The Trip'); }
    var shops = document.querySelectorAll('.stop-card .stop-loc');
    if (shops.length) {
      var cards = document.querySelectorAll('.stop-card');
      extra('ml-shop', cards[cards.length - 1], 'shops', 'Add These Shops To The Trip');
      extra('ml-buyroute', cards[cards.length - 1], 'buyroute', 'Open Buy Route On Map');
    }
    bar();
  }
  function extra(id, after, act, label) {
    if (document.getElementById(id) || !after || !after.parentNode) { return; }
    var d = document.createElement('div');
    d.id = id; d.className = 'ml-row ml-extra';
    d.innerHTML = '<button type="button" class="ml-btn go" data-ml="' + act + '">' + label + '</button>';
    after.parentNode.insertBefore(d, after.nextSibling);
  }
  function addSite(loc, system, mats) {
    if (!loc || has(loc)) { return true; }
    if (trip.sites.length >= MAX_SITES) { acct.msg = 'A trip holds ' + MAX_SITES + ' places at most.'; return false; }
    trip.sites.push({loc: loc, system: system || '', mats: mats || []});
    return true;
  }
  function fromPlanner() {
    document.querySelectorAll('.trip-stop').forEach(function (el) {
      var n = el.querySelector('.trip-stop-head strong');
      var s = el.querySelector('.trip-sys');
      var mats = [];
      el.querySelectorAll('.trip-mat span:first-child').forEach(function (m) {
        var t = (m.firstChild && m.firstChild.nodeType === 3 ? m.firstChild.textContent : m.textContent).trim();
        if (t && mats.indexOf(t) < 0) { mats.push(t); }
      });
      if (n) { addSite(n.textContent.trim(), s ? s.textContent.trim() : '', mats); }
    });
    /* the planner's own starting place becomes the trip's, if the map knows it */
    var st = '';
    try { st = typeof tripStart === 'string' ? tripStart : ''; } catch (e) {}
    var p = st ? fixedPos(st) : null;
    if (p && !trip.start) { trip.start = {name: st, system: p.s}; }
  }
  function fromBuyRoute() {
    document.querySelectorAll('.stop-card .stop-loc').forEach(function (el) {
      /* "Stanton . MicroTech, New Babbage": the system, then where the shop is */
      var txt = el.textContent.trim();
      var parts = txt.split(/\s+[^\w\s]\s+/);
      var system = parts.length > 1 ? parts[0].trim() : '';
      var where = (parts.length > 1 ? parts.slice(1).join(' ') : txt).split(',');
      var name = where[where.length - 1].trim().replace(/\s*\((Stanton|Pyro|Nyx)\)$/, '').replace(/^Area 18$/, 'Area18');
      if (!name || trip.shops.length >= MAX_SHOPS) { return; }
      if (!trip.shops.some(function (x) { return x.name === name; })) { trip.shops.push({name: name, system: system}); }
    });
  }

  /* ------------------------------------------------------- the trip bar */
  function anchor() {
    var grid = document.getElementById('loc-grid');
    if (grid && grid.parentNode) { return {parent: grid.parentNode, before: grid}; }
    var x = document.getElementById('ml-shop') || document.getElementById('ml-plan');
    if (!x || !x.parentNode) { return null; }
    /* just after the button; if the bar is already there, it stays put */
    var nx = x.nextSibling;
    if (nx && nx.id === 'ml-trip') { nx = nx.nextSibling; }
    return {parent: x.parentNode, before: nx};
  }
  function options(rows, cur, label) {
    var bySys = {};
    rows.forEach(function (r) { (bySys[r.s] = bySys[r.s] || []).push(r); });
    return Object.keys(bySys).sort().map(function (sy) {
      return '<optgroup label="' + esc(sy) + '">' + bySys[sy].map(function (r) {
        var v = r.s + '|' + r.n;
        return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(r.n) + label(r) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }
  function tripMinimized() { try { return localStorage.getItem('sc_mining_trip_min') === '1'; } catch (e) { return false; } }
  function bar() {
    var at = anchor();
    var el = document.getElementById('ml-trip');
    if (!at) { return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'ml-trip';
    }
    if (el.parentNode !== at.parent || el.nextSibling !== at.before) { at.parent.insertBefore(el, at.before); }
    var min = tripMinimized();
    var count = trip.sites.length + trip.shops.length;
    var h = '<div class="ml-title">Pilot Link Mining Trip' + (count ? ' <span class="ml-dim">(' + count + ')</span>' : '') +
      '<button type="button" class="ml-mintog" data-ml="mintoggle" aria-label="' +
      (min ? 'Expand the Pilot Link Mining Trip' : 'Minimise the Pilot Link Mining Trip') + '">' + (min ? '+' : '–') + '</button></div>';
    if (min) { if (el._h !== h) { el.innerHTML = h; el._h = h; } return; }
    if (!trip.sites.length && !trip.shops.length) {
      h += '<p class="ml-dim">Press <strong>Add To Trip</strong> on the places you plan to mine. A refinery is picked ' +
        'for you, and <strong>Open Trip On Map</strong> shows the route on the Location Finder.</p>';
    } else {
      if (trip.shops.length) {
        h += '<div class="ml-lbl">Shops first</div><div class="ml-sites">' + trip.shops.map(function (s) {
          return '<span class="ml-site">' + esc(s.name) + ' <span class="ml-dim">' + esc(s.system) + '</span>' +
            '<button type="button" data-ml="dropshop" data-loc="' + esc(s.name) + '" aria-label="Remove ' + esc(s.name) +
            ' from the trip">&times;</button></span>';
        }).join('') + '</div>';
      }
      if (trip.sites.length) {
        h += '<div class="ml-lbl">Places to mine</div><div class="ml-sites">' + trip.sites.map(function (s) {
          return '<span class="ml-site">' + esc(s.loc) + ' <span class="ml-dim">' + esc(s.system) +
            (s.mats.length ? ' &middot; ' + esc(s.mats.join(', ')) : '') + '</span>' +
            '<button type="button" data-ml="drop" data-loc="' + esc(s.loc) + '" aria-label="Remove ' + esc(s.loc) +
            ' from the trip">&times;</button></span>';
        }).join('') + '</div>';
      }
      var none = function () { return ''; };
      var curStart = trip.start ? trip.start.system + '|' + trip.start.name : '';
      /* A start that is not a station or a city (the Trip Planner can hand over
         a moon) is still the start, so it is listed and shown as chosen. */
      var known = !trip.start || (DATA.starts || []).some(function (x) {
        return x.n === trip.start.name && x.s === trip.start.system; });
      h += '<label class="ml-ref">Start from <select id="ml-start"><option value="">Wherever suits the trip best</option>' +
        (known ? '' : '<option value="' + esc(curStart) + '" selected>' + esc(trip.start.name) +
          ' (from the Trip Planner)</option>') +
        options(DATA.starts || [], curStart, none) + '</select></label>';
      var sc = scoreRefineries();
      var cur = trip.auto ? 'auto' : (trip.refine ? trip.refine.system + '|' + trip.refine.name : 'none');
      var dist = function (r) { return isFinite(r.gm) ? ' · ' + r.gm.toFixed(1) + ' Gm trip' : ''; };
      h += '<label class="ml-ref">Refine at <select id="ml-refine">' +
        '<option value="auto"' + (cur === 'auto' ? ' selected' : '') + '>Automatic: ' +
        (sc.best ? esc(sc.best.n) + ' (' + esc(sc.best.s) + ')' + dist(sc.best) : 'no place in the trip can be measured') +
        '</option><option value="none"' + (cur === 'none' ? ' selected' : '') + '>No refinery</option>' +
        options(sc.rows, cur, dist) + '</select></label>';
      var skipped = trip.sites.length - sc.placed;
      h += '<p class="ml-dim">' + (trip.auto
        ? 'Automatic picks the refinery that makes the shortest trip from the places you chose. Pick one from the list to use it instead.'
        : 'You chose this refinery. Set the list back to Automatic to have the shortest trip picked for you.') +
        (skipped ? ' ' + skipped + (skipped === 1 ? ' place has' : ' places have') +
          ' no position on the map and ' + (skipped === 1 ? 'is' : 'are') + ' left out of the distances.' : '') + '</p>';
      h += '<div class="ml-acts"><a class="ml-btn go" target="_blank" rel="noopener" href="' + esc(tripLink()) +
        '">Open Trip On Map</a><button type="button" class="ml-btn" data-ml="clear">Clear Trip</button></div>';
    }
    h += account();
    if (el._h !== h) { el.innerHTML = h; el._h = h; }
  }
  function account() {
    var h = '<div class="ml-acct">';
    if (acct.state === 'on') {
      h += '<span class="ml-dim">Saved to your account, ' + esc(acct.who) + '. It opens on the Location Finder ' +
        'when you sign in there.</span> <button type="button" class="ml-btn" data-ml="signout">Sign Out</button>';
    } else if (acct.state === 'busy') {
      h += '<span class="ml-dim">Connecting&hellip;</span>';
    } else if (acct.form) {
      h += '<div class="ml-form"><button type="button" class="ml-btn" data-ml="google">Sign In With Google</button>' +
        '<input id="ml-email" type="email" autocomplete="username" placeholder="Email">' +
        '<input id="ml-pass" type="password" autocomplete="current-password" placeholder="Password">' +
        '<button type="button" class="ml-btn" data-ml="email">Sign In</button>' +
        '<button type="button" class="ml-btn" data-ml="cancel">Cancel</button></div>';
    } else {
      h += '<span class="ml-dim">Kept in this browser. Sign in with your Hauling Loop Finder account to save it ' +
        'and see it on the Location Finder.</span> <button type="button" class="ml-btn" data-ml="signin">Sign In</button>';
    }
    if (acct.msg) { h += '<div class="ml-msg">' + esc(acct.msg) + '</div>'; }
    return h + '</div>';
  }

  /* --------------------------------------------------------- the account */
  function loadSdk() {
    if (window.firebase && window.firebase.database) { return Promise.resolve(); }
    return SDK.reduce(function (p, src) {
      return p.then(function () {
        return new Promise(function (ok, no) {
          var s = document.createElement('script');
          s.src = src; s.onload = ok; s.onerror = function () { no(new Error('load')); };
          document.head.appendChild(s);
        });
      });
    }, Promise.resolve());
  }
  function connect() {
    acct.state = 'busy'; acct.msg = ''; bar();
    return loadSdk().then(function () {
      var fb = window.firebase;
      if (!fb.apps.length) { fb.initializeApp(CFG); }
      fb.auth().onAuthStateChanged(function (user) {
        if (!user) {
          acct.state = 'off'; acct.who = ''; acct.ref = null;
          try { localStorage.removeItem(LINKED); } catch (e) {}
          bar();
          return;
        }
        acct.state = 'on'; acct.form = false;
        acct.who = user.displayName || user.email || 'signed in';
        acct.ref = fb.database().ref('hauling/users/' + user.uid + '/mining');
        try { localStorage.setItem(LINKED, '1'); } catch (e) {}
        /* A trip built before signing in is kept. With none, the account's is taken. */
        acct.ref.once('value').then(function (snap) {
          var v = snap.val();
          var remote = null;
          try { remote = v && v.data && v.data.sc_mining_trip ? clean(JSON.parse(v.data.sc_mining_trip)) : null; } catch (e) {}
          if (!trip.sites.length && !trip.shops.length && remote && (remote.sites.length || remote.shops.length)) {
            trip = remote; saveLocal();
          } else { pushRemote(); }
          decorateAll();
        }).catch(function () { acct.msg = 'Signed in, but the saved trip could not be read.'; bar(); });
      });
    }).catch(function () {
      acct.state = 'off'; acct.msg = 'The sign-in service could not be reached.'; bar();
    });
  }
  function pushRemote() {
    if (acct.state !== 'on' || !acct.ref) { return; }
    var fb = window.firebase;
    acct.ref.set({data: {sc_mining_trip: JSON.stringify(trip)}, ts: fb.database.ServerValue.TIMESTAMP})
      .catch(function () { acct.msg = 'The trip could not be saved to your account.'; bar(); });
  }
  function changed() {
    trip.ship = shipKey();
    pickRefinery();
    saveLocal();
    decorateAll();
    if (saveTimer) { clearTimeout(saveTimer); }
    saveTimer = setTimeout(pushRemote, 1500);
  }
  function decorateAll() {
    var grid = document.getElementById('loc-grid');
    if (grid) { grid.querySelectorAll('.ml-row').forEach(function (r) { r.removeAttribute('data-k'); }); }
    decorate();
  }

  /* ------------------------------------------------------------- clicks */
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-ml]') : null;
    if (!b) { return; }
    var act = b.getAttribute('data-ml');
    var loc = b.getAttribute('data-loc');
    acct.msg = '';
    if (act === 'toggle') {
      if (has(loc)) { trip.sites = trip.sites.filter(function (s) { return s.loc !== loc; }); }
      else {
        var card = b.closest('.loc-card');
        addSite(loc, b.getAttribute('data-sys') || '', card ? matsOf(card) : []);
      }
      changed();
    } else if (act === 'plan') {
      fromPlanner(); changed();
    } else if (act === 'shops') {
      fromBuyRoute(); changed();
    } else if (act === 'buyroute') {
      var bl = buyRouteLink(gearCartItems());
      if (bl) { window.open(bl, '_blank', 'noopener'); }
    } else if (act === 'drop') {
      trip.sites = trip.sites.filter(function (s) { return s.loc !== loc; });
      changed();
    } else if (act === 'dropshop') {
      trip.shops = trip.shops.filter(function (s) { return s.name !== loc; });
      changed();
    } else if (act === 'mintoggle') {
      try { localStorage.setItem('sc_mining_trip_min', tripMinimized() ? '0' : '1'); } catch (e) {}
      bar();
    } else if (act === 'clear') {
      trip = blank();
      changed();
    } else if (act === 'signin') {
      acct.form = true; bar();
    } else if (act === 'cancel') {
      acct.form = false; bar();
    } else if (act === 'google') {
      connect().then(function () {
        var fb = window.firebase;
        return fb.auth().signInWithPopup(new fb.auth.GoogleAuthProvider());
      }).catch(function (e) {
        acct.state = 'off';
        acct.msg = e && e.code === 'auth/unauthorized-domain'
          ? 'Sign-in is not switched on for this site yet.' : 'Sign-in did not complete.';
        bar();
      });
    } else if (act === 'email') {
      var em = (document.getElementById('ml-email') || {}).value || '';
      var pw = (document.getElementById('ml-pass') || {}).value || '';
      if (!em || !pw) { acct.msg = 'Enter your email and password.'; bar(); return; }
      connect().then(function () {
        return window.firebase.auth().signInWithEmailAndPassword(em, pw);
      }).catch(function () { acct.state = 'off'; acct.msg = 'That email and password were not accepted.'; bar(); });
    } else if (act === 'signout') {
      if (window.firebase && window.firebase.auth) { window.firebase.auth().signOut(); }
    }
  });
  document.addEventListener('change', function (ev) {
    if (!ev.target) { return; }
    var v = ev.target.value;
    var i = v.indexOf('|');
    if (ev.target.id === 'ml-refine') {
      trip.auto = v === 'auto';
      if (!trip.auto) { trip.refine = v === 'none' ? null : {system: v.slice(0, i), name: v.slice(i + 1)}; }
      changed();
    } else if (ev.target.id === 'ml-start') {
      trip.start = v ? {system: v.slice(0, i), name: v.slice(i + 1)} : null;
      changed();
    }
  });

  /* -------------------------------------------------------------- style */
  var css = document.createElement('style');
  css.textContent =
    '.ml-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 10px}' +
    /* on a card the row sits between the header and the body, so it takes the
       same 15px side padding they have and leaves the gap below to the body */
    '.loc-card .ml-row{margin:0;padding:12px 15px 0;gap:6px}' +
    /* the buttons share the row evenly, so two or three look the same and a
       wrapped row on a narrow card still ends flush with the card's edge */
    '.loc-card .ml-row .ml-btn{flex:1 1 auto;padding:5px 6px;letter-spacing:.02em}' +
    '.ml-extra{margin:12px 0}' +
    '.ml-btn{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:28px;' +
    'white-space:nowrap;margin:0;background:transparent;color:var(--accent,#00e5a0);border:1px solid var(--accent,#00e5a0);' +
    'border-radius:4px;padding:5px 10px;font:inherit;font-size:.8125rem;font-weight:700;letter-spacing:.04em;' +
    'text-transform:uppercase;text-decoration:none;cursor:pointer;line-height:1.3}' +
    '.ml-btn:hover{background:rgba(0,229,160,.12)}' +
    '.ml-btn.on,.ml-btn.go{background:var(--accent,#00e5a0);color:#04110c}' +
    '#ml-trip{background:rgba(0,229,160,.06);border:1px solid rgba(0,229,160,.25);border-radius:6px;' +
    'padding:12px 16px;margin:0 0 18px;text-align:left}' +
    '#ml-trip .ml-title{font-weight:800;text-transform:uppercase;letter-spacing:.08em;font-size:.8rem;' +
    'color:var(--accent,#00e5a0);margin:0 0 8px;display:flex;align-items:center;gap:8px}' +
    '.ml-mintog{margin-left:auto;width:26px;height:26px;flex:none;cursor:pointer;background:transparent;' +
    'border:1px solid rgba(0,229,160,.4);border-radius:5px;color:var(--accent,#00e5a0);font-size:1rem;' +
    'font-weight:700;line-height:1;padding:0}.ml-mintog:hover{background:rgba(0,229,160,.12)}' +
    '#ml-trip .ml-lbl{font-size:.75rem;text-transform:uppercase;letter-spacing:.08em;color:var(--text-muted,#7f99b0);margin:0 0 4px}' +
    '#ml-trip p{margin:0 0 8px;font-size:.95rem}' +
    '.ml-dim{color:var(--text-muted,#7f99b0);font-size:.82rem}' +
    '.ml-sites{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}' +
    '.ml-site{background:var(--bg-card,#0c0f14);border:1px solid var(--border,#172030);border-radius:4px;' +
    'padding:4px 6px 4px 10px;font-size:.85rem}' +
    '.ml-site button{background:none;border:0;color:var(--text-muted,#7f99b0);cursor:pointer;font-size:1rem;' +
    'padding:0 4px;line-height:1}' +
    '.ml-ref{display:block;font-size:.85rem;margin:0 0 10px}' +
    '.ml-ref select,#ml-trip input{background:#050709;color:#e0eaf5;border:1px solid var(--border,#172030);' +
    'border-radius:4px;padding:6px 8px;font:inherit;font-size:.85rem;max-width:100%}' +
    '.ml-acts,.ml-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}' +
    '.ml-acct{border-top:1px dashed var(--border,#172030);padding-top:10px}' +
    '.ml-msg{color:#ff9500;font-size:.82rem;margin-top:6px}';
  document.head.appendChild(css);

  /* --------------------------------------------------------------- start */
  loadLocal();
  /* A trip handed back from the Location Finder: #trip/<trip> on this page. */
  try {
    if ((location.hash || '').indexOf('#trip/') === 0) {
      var back = clean(JSON.parse(decodeURIComponent(location.hash.slice(6))));
      if (back.sites.length || back.shops.length) {
        back.auto = !back.refine;
        trip = back;
        saveLocal();
      }
      history.replaceState(null, '', location.pathname + location.search);
      setTimeout(function () {
        var el = document.getElementById('ml-trip');
        if (el) { el.scrollIntoView({block: 'center'}); }
      }, 400);
    }
  } catch (e) {}
  /* Materials handed over by another tool: #plan/Aslarite,Iron on this page.
     The Trip Planner tab is opened and those materials are chosen in it, so
     the reader only has to say where they are and press Plan the trip. */
  try {
    if ((location.hash || '').indexOf('#plan/') === 0) {
      var wanted = decodeURIComponent(location.hash.slice(6)).split(',')
        .map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean).slice(0, 12);
      history.replaceState(null, '', location.pathname + location.search);
      var tries = 0;
      var choose = function () {
        var tab = document.getElementById('tab-trip');
        if (!tab) { if (tries++ < 40) { setTimeout(choose, 150); } return; }
        if (!tab.classList.contains('active')) { tab.click(); }
        setTimeout(function () {
          var first = null;
          document.querySelectorAll('.trip-chip').forEach(function (c) {
            if (wanted.indexOf(c.textContent.trim().toLowerCase()) < 0) { return; }
            if (!first) { first = c; }
            if (!c.classList.contains('active')) { c.click(); }
          });
          var again = document.querySelector('.trip-chip.active') || first;
          if (again) { again.scrollIntoView({block: 'center'}); }
        }, 350);
      };
      choose();
    }
  } catch (e) {}
  pickRefinery();
  var pending = false;
  new MutationObserver(function () {
    if (pending) { return; }
    pending = true;
    setTimeout(function () { pending = false; decorate(); }, 30);
  }).observe(document.body, {childList: true, subtree: true});
  decorate();
  var linked = false;
  try { linked = localStorage.getItem(LINKED) === '1'; } catch (e) {}
  if (linked) { connect(); }
  window.__scMapLink = {trip: function () { return trip; }, link: tripLink, score: scoreRefineries, buyRouteLink: buyRouteLink};
}());
