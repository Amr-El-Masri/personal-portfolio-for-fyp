/* ══════════════════════════════════════════════════════════════════════════
   RETRIEVAL FIELD — signature interactive hero element
   ──────────────────────────────────────────────────────────────────────────
   A visualisation of the thing this portfolio is actually about: hybrid
   retrieval over a knowledge graph and a vector space.

     · Large ANCHOR nodes joined by drawn edges  →  the knowledge graph
     · Small drifting POINTS                     →  the vector space
     · The cursor is a QUERY. Points inside the retrieval radius are
       "retrieved": they warm to gold and draw a similarity line back to the
       query, with opacity proportional to proximity.
     · Every new query fires a TRAVERSAL PULSE that propagates outward from
       the nearest anchor, one graph hop at a time.

   Dormant is ash, active is gold — so the interaction reads instantly.

   PERFORMANCE
     · One rAF loop, delta-time clamped, DPR capped
     · Node count scales with viewport area
     · Node glow is a pre-rendered sprite (drawImage), never shadowBlur
     · The loop stops entirely when the hero leaves the viewport or the tab
       is hidden
     · Layout is read only when marked dirty, inside the frame, before writes

   DEGRADATION
     · Touch drives the query through a passive listener — scrolling is
       untouched
     · With no input for a few seconds an autonomous query takes over, so the
       field is alive on mobile and on first load
     · prefers-reduced-motion renders a single static composed frame and never
       starts the loop; the media query is watched live
   ══════════════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  var canvas = document.getElementById('hero-canvas');
  var hero = document.getElementById('hero');
  if (!canvas || !hero || !canvas.getContext) return;

  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  /* ── Palette (kept in sync with the CSS tokens) ────────────────────── */
  var ASH = '236,235,232';
  var GOLD = '212,174,120';

  /* ── Tunables ──────────────────────────────────────────────────────── */
  var CFG = {
    anchorsDesktop: 7,
    anchorsMobile: 5,
    drift: 5.5,            // px per second
    radiusRatio: 0.30,     // retrieval radius as a fraction of the short side
    maxRetrieved: 10,      // similarity lines drawn per frame, at most
    ease: 0.085,           // query follow easing
    idleAfter: 2600,       // ms of no input before the autonomous query starts
    hopDelay: 0.17,        // seconds between traversal hops
    queryMoveMin: 26       // px of movement before a new pulse fires
  };

  /* ── State ─────────────────────────────────────────────────────────── */
  var W = 0, H = 0, DPR = 1;
  var anchors = [], points = [], edges = [], adjacency = [];
  var depth = [];                       // hop distance from the pulse root
  var query = { x: 0, y: 0, tx: 0, ty: 0, px: 0, py: 0 };
  var rings = [];                       // expanding query rings
  var pulseT = Infinity;                // seconds since the last pulse fired
  var lastInput = -Infinity;
  var glow = null;
  var running = false, rafId = 0, lastTs = 0, elapsed = 0;
  var visible = true, inView = true, ready = false;
  var rect = null, rectDirty = true;
  var coarse = window.matchMedia('(pointer: coarse)').matches;

  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = reduceMQ.matches;

  /* ══ Setup ═════════════════════════════════════════════════════════ */

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* Pre-rendered radial glow. Drawing this sprite is an order of magnitude
     cheaper than setting shadowBlur on every node, every frame. */
  function buildGlow() {
    var size = 64;
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.00, 'rgba(' + GOLD + ',0.55)');
    grad.addColorStop(0.35, 'rgba(' + GOLD + ',0.18)');
    grad.addColorStop(1.00, 'rgba(' + GOLD + ',0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function build() {
    var area = W * H;
    var count = coarse
      ? clamp(Math.round(area / 9000), 22, 40)
      : clamp(Math.round(area / 15000), 44, 90);
    var anchorCount = coarse ? CFG.anchorsMobile : CFG.anchorsDesktop;

    points = [];
    for (var i = 0; i < count; i++) {
      points.push({
        x: rand(0, W),
        y: rand(0, H),
        vx: rand(-CFG.drift, CFG.drift),
        vy: rand(-CFG.drift, CFG.drift),
        r: rand(0.9, 1.9),
        base: rand(0.18, 0.44)
      });
    }

    /* Anchors are seeded on a jittered grid so the backbone never clumps. */
    anchors = [];
    var cols = anchorCount <= 5 ? 2 : 3;
    var rows = Math.ceil(anchorCount / cols);
    for (var k = 0; k < anchorCount; k++) {
      var cx = (k % cols + 0.5) / cols;
      var cy = (Math.floor(k / cols) + 0.5) / rows;
      anchors.push({
        x: clamp((cx + rand(-0.13, 0.13)) * W, 12, W - 12),
        y: clamp((cy + rand(-0.16, 0.16)) * H, 12, H - 12),
        vx: rand(-CFG.drift * 0.5, CFG.drift * 0.5),
        vy: rand(-CFG.drift * 0.5, CFG.drift * 0.5),
        r: rand(2.2, 3.2)
      });
    }

    buildEdges();

    query.x = query.tx = W * 0.66;
    query.y = query.ty = H * 0.42;
    firePulse();
  }

  /* Each anchor links to its two nearest neighbours — a sparse, readable
     backbone rather than a hairball. */
  function buildEdges() {
    edges = [];
    adjacency = anchors.map(function () { return []; });
    var seen = {};

    for (var i = 0; i < anchors.length; i++) {
      var order = [];
      for (var j = 0; j < anchors.length; j++) {
        if (i === j) continue;
        var dx = anchors[i].x - anchors[j].x;
        var dy = anchors[i].y - anchors[j].y;
        order.push({ j: j, d: dx * dx + dy * dy });
      }
      order.sort(function (a, b) { return a.d - b.d; });

      for (var n = 0; n < Math.min(2, order.length); n++) {
        var a = Math.min(i, order[n].j);
        var b = Math.max(i, order[n].j);
        var key = a + '-' + b;
        if (seen[key]) continue;
        seen[key] = 1;
        edges.push({ a: a, b: b });
        adjacency[a].push(b);
        adjacency[b].push(a);
      }
    }
  }

  /* Breadth-first hop distances from the anchor nearest the query. This is
     what makes the pulse read as graph traversal instead of a ripple. */
  function firePulse() {
    if (!anchors.length) return;

    var root = 0, best = Infinity;
    for (var i = 0; i < anchors.length; i++) {
      var dx = anchors[i].x - query.tx;
      var dy = anchors[i].y - query.ty;
      var d = dx * dx + dy * dy;
      if (d < best) { best = d; root = i; }
    }

    depth = new Array(anchors.length);
    for (var k = 0; k < depth.length; k++) depth[k] = Infinity;
    depth[root] = 0;

    var queue = [root];
    while (queue.length) {
      var cur = queue.shift();
      var nbrs = adjacency[cur];
      for (var n = 0; n < nbrs.length; n++) {
        if (depth[nbrs[n]] === Infinity) {
          depth[nbrs[n]] = depth[cur] + 1;
          queue.push(nbrs[n]);
        }
      }
    }

    pulseT = 0;
    rings.push({ x: query.tx, y: query.ty, t: 0 });
    if (rings.length > 3) rings.shift();
  }

  /* ══ Sizing ════════════════════════════════════════════════════════ */

  function resize() {
    var w = hero.clientWidth;
    var h = hero.clientHeight;
    if (!w || !h) return;

    DPR = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);

    var prevW = W, prevH = H;
    W = w; H = h;

    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    if (!points.length) {
      build();
    } else if (prevW && prevH) {
      /* Rescale in place so a rotation or resize doesn't reshuffle the field */
      var sx = W / prevW, sy = H / prevH;
      var scale = function (n) { n.x *= sx; n.y *= sy; };
      points.forEach(scale);
      anchors.forEach(scale);
      query.x *= sx; query.tx *= sx;
      query.y *= sy; query.ty *= sy;
    }

    rectDirty = true;
  }

  /* ══ Simulation ════════════════════════════════════════════════════ */

  function wrap(n) {
    if (n.x < -20) n.x = W + 20; else if (n.x > W + 20) n.x = -20;
    if (n.y < -20) n.y = H + 20; else if (n.y > H + 20) n.y = -20;
  }

  function step(dt) {
    elapsed += dt;

    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      wrap(p);
    }
    for (var a = 0; a < anchors.length; a++) {
      var n = anchors[a];
      n.x += n.vx * dt; n.y += n.vy * dt;
      /* Anchors bounce instead of wrapping, so the backbone stays on screen */
      if (n.x < 24 || n.x > W - 24) { n.vx *= -1; n.x = clamp(n.x, 24, W - 24); }
      if (n.y < 24 || n.y > H - 24) { n.vy *= -1; n.y = clamp(n.y, 24, H - 24); }
    }

    /* Autonomous query: a slow Lissajous walk when nobody is pointing */
    if (performance.now() - lastInput > CFG.idleAfter) {
      var t = elapsed * 0.16;
      query.tx = W * (0.5 + 0.33 * Math.sin(t));
      query.ty = H * (0.48 + 0.27 * Math.sin(t * 1.37 + 1.1));
    }

    query.x += (query.tx - query.x) * CFG.ease;
    query.y += (query.ty - query.y) * CFG.ease;

    var mx = query.x - query.px, my = query.y - query.py;
    if (mx * mx + my * my > CFG.queryMoveMin * CFG.queryMoveMin) {
      query.px = query.x; query.py = query.y;
      firePulse();
    }

    pulseT += dt;
    for (var r = rings.length - 1; r >= 0; r--) {
      rings[r].t += dt;
      if (rings[r].t > 1.4) rings.splice(r, 1);
    }
  }

  /* ══ Render ════════════════════════════════════════════════════════ */

  function draw() {
    ctx.clearRect(0, 0, W, H);

    var radius = Math.min(W, H) * CFG.radiusRatio;
    var radius2 = radius * radius;

    /* 1 · Backbone edges, with the traversal pulse riding along them */
    ctx.lineWidth = 1;
    for (var e = 0; e < edges.length; e++) {
      var A = anchors[edges[e].a], B = anchors[edges[e].b];
      var hop = Math.max(depth[edges[e].a] || 0, depth[edges[e].b] || 0);

      var lit = 0;
      if (isFinite(hop) && pulseT < 6) {
        var phase = pulseT - hop * CFG.hopDelay;
        if (phase > 0) {
          var u = (phase - 0.20) / 0.26;
          lit = Math.exp(-u * u);
        }
      }

      ctx.strokeStyle = lit > 0.02
        ? 'rgba(' + GOLD + ',' + (0.05 + lit * 0.45).toFixed(3) + ')'
        : 'rgba(' + ASH + ',0.055)';
      ctx.beginPath();
      ctx.moveTo(A.x, A.y);
      ctx.lineTo(B.x, B.y);
      ctx.stroke();
    }

    /* 2 · Similarity lines from the query to the nearest points */
    var retrieved = [];
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var dx = p.x - query.x, dy = p.y - query.y;
      var d2 = dx * dx + dy * dy;
      if (d2 < radius2) retrieved.push({ p: p, d2: d2 });
    }
    retrieved.sort(function (a, b) { return a.d2 - b.d2; });
    if (retrieved.length > CFG.maxRetrieved) retrieved.length = CFG.maxRetrieved;

    for (var k = 0; k < retrieved.length; k++) {
      var hit = retrieved[k];
      var sim = 1 - Math.sqrt(hit.d2) / radius;     // 1 = closest match
      hit.sim = sim;
      ctx.strokeStyle = 'rgba(' + GOLD + ',' + (sim * sim * 0.42).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(query.x, query.y);
      ctx.lineTo(hit.p.x, hit.p.y);
      ctx.stroke();
    }

    /* 3 · Dormant points */
    for (var j = 0; j < points.length; j++) {
      var q = points[j];
      ctx.fillStyle = 'rgba(' + ASH + ',' + q.base.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(q.x, q.y, q.r, 0, 6.2832);
      ctx.fill();
    }

    /* 4 · Retrieved points — glow sprite + warm core */
    for (var m = 0; m < retrieved.length; m++) {
      var h = retrieved[m], node = h.p;
      var s = 20 + h.sim * 26;
      ctx.globalAlpha = h.sim;
      ctx.drawImage(glow, node.x - s / 2, node.y - s / 2, s, s);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(' + GOLD + ',' + (0.35 + h.sim * 0.6).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.r + h.sim * 1.1, 0, 6.2832);
      ctx.fill();
    }

    /* 5 · Anchors, brightened by how recently the pulse reached them */
    for (var a = 0; a < anchors.length; a++) {
      var n = anchors[a];
      var hop2 = depth[a];
      var heat = 0;
      if (isFinite(hop2) && pulseT < 6) {
        var ph = pulseT - hop2 * CFG.hopDelay;
        if (ph > 0) {
          var v = (ph - 0.16) / 0.30;
          heat = Math.exp(-v * v);
        }
      }

      if (heat > 0.04) {
        var gs = 26 + heat * 22;
        ctx.globalAlpha = heat * 0.85;
        ctx.drawImage(glow, n.x - gs / 2, n.y - gs / 2, gs, gs);
        ctx.globalAlpha = 1;
      }

      ctx.fillStyle = 'rgba(' + ASH + ',' + (0.30 + heat * 0.35).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, 6.2832);
      ctx.fill();

      ctx.strokeStyle = 'rgba(' + GOLD + ',' + (0.14 + heat * 0.6).toFixed(3) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r + 4.5, 0, 6.2832);
      ctx.stroke();
    }

    /* 6 · Query rings */
    for (var r = 0; r < rings.length; r++) {
      var ring = rings[r];
      var prog = ring.t / 1.4;
      ctx.strokeStyle = 'rgba(' + GOLD + ',' + ((1 - prog) * 0.20).toFixed(3) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, prog * radius * 0.85, 0, 6.2832);
      ctx.stroke();
    }

    /* 7 · The query point itself */
    ctx.fillStyle = 'rgba(' + GOLD + ',0.85)';
    ctx.beginPath();
    ctx.arc(query.x, query.y, 2.2, 0, 6.2832);
    ctx.fill();

    if (!ready) { ready = true; canvas.classList.add('is-ready'); }
  }

  /* ══ Loop ══════════════════════════════════════════════════════════ */

  function frame(ts) {
    rafId = requestAnimationFrame(frame);

    if (rectDirty) { rect = hero.getBoundingClientRect(); rectDirty = false; }

    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (!isFinite(dt) || dt <= 0) return;
    if (dt > 0.05) dt = 0.05;            // clamp after a tab switch or stall

    step(dt);
    draw();
  }

  function start() {
    if (running || reduced) return;
    running = true;
    lastTs = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    if (!running) return;
    running = false;
    cancelAnimationFrame(rafId);
  }

  function sync() {
    if (reduced) { stop(); return; }
    if (visible && inView) start(); else stop();
  }

  /* Static composition for reduced motion — still a considered image */
  function drawStatic() {
    query.x = query.tx = W * 0.68;
    query.y = query.ty = H * 0.44;
    pulseT = Infinity;
    rings.length = 0;
    depth = anchors.map(function () { return Infinity; });
    draw();
  }

  /* ══ Input ═════════════════════════════════════════════════════════ */

  function setQuery(clientX, clientY) {
    if (!rect) rect = hero.getBoundingClientRect();
    query.tx = clamp(clientX - rect.left, 0, W);
    query.ty = clamp(clientY - rect.top, 0, H);
    lastInput = performance.now();
  }

  function onPointer(e) { setQuery(e.clientX, e.clientY); }
  function onTouch(e) {
    if (e.touches && e.touches.length) setQuery(e.touches[0].clientX, e.touches[0].clientY);
  }

  function bindInput() {
    if (window.PointerEvent) {
      hero.addEventListener('pointermove', onPointer, { passive: true });
      hero.addEventListener('pointerdown', onPointer, { passive: true });
    } else {
      hero.addEventListener('mousemove', onPointer, { passive: true });
      hero.addEventListener('touchmove', onTouch, { passive: true });
      hero.addEventListener('touchstart', onTouch, { passive: true });
    }
  }

  /* ══ Lifecycle ═════════════════════════════════════════════════════ */

  var resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      coarse = window.matchMedia('(pointer: coarse)').matches;
      resize();
      if (reduced) drawStatic();
    }, 150);
  }

  function init() {
    glow = buildGlow();
    resize();
    bindInput();

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(onResize).observe(hero);
    } else {
      window.addEventListener('resize', onResize);
    }
    window.addEventListener('orientationchange', onResize);

    /* Scroll only invalidates the cached rect; it never reads layout here */
    window.addEventListener('scroll', function () { rectDirty = true; }, { passive: true });

    document.addEventListener('visibilitychange', function () {
      visible = !document.hidden;
      lastTs = performance.now();
      sync();
    });

    if (typeof IntersectionObserver === 'function') {
      new IntersectionObserver(function (entries) {
        inView = entries[0].isIntersecting;
        lastTs = performance.now();
        sync();
      }, { threshold: 0 }).observe(hero);
    }

    var onMotionChange = function () {
      reduced = reduceMQ.matches;
      if (reduced) { stop(); drawStatic(); } else { lastTs = performance.now(); sync(); }
    };
    if (reduceMQ.addEventListener) reduceMQ.addEventListener('change', onMotionChange);
    else if (reduceMQ.addListener) reduceMQ.addListener(onMotionChange);

    if (reduced) drawStatic(); else sync();
  }

  init();
})();
