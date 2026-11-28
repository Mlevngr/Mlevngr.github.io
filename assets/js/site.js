/* ==========================================================================
   Homepage behaviour: theme toggle, navigation, project filter and the
   event-driven spiking network that runs in the background.
   No dependencies.
   ========================================================================== */
(function () {
  'use strict';

  var root = document.documentElement;
  var reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var palette = {};
  var network = null;

  function cssVar(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  function readPalette() {
    ['--peach', '--sapphire', '--mauve', '--pink', '--surface0', '--surface1', '--surface2', '--overlay0']
      .forEach(function (k) { palette[k.slice(2)] = cssVar(k); });
    palette.dark = root.getAttribute('data-theme') !== 'latte';
  }
  readPalette();

  /* ---------- Theme -------------------------------------------------------- */
  var toggle = document.getElementById('theme-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'latte' ? 'mocha' : 'latte';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) {}
      readPalette();
      if (network) network.repaint();
    });
  }

  /* ---------- Navigation -------------------------------------------------- */
  var nav = document.getElementById('nav');
  var burger = document.getElementById('nav-burger');
  if (nav && burger) {
    burger.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    nav.querySelectorAll('.nav__links a').forEach(function (a) {
      a.addEventListener('click', function () {
        nav.classList.remove('is-open');
        burger.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // Highlight the section currently in view.
  var spyLinks = {};
  document.querySelectorAll('[data-spy]').forEach(function (a) { spyLinks[a.getAttribute('data-spy')] = a; });
  if ('IntersectionObserver' in window) {
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        Object.keys(spyLinks).forEach(function (id) { spyLinks[id].classList.toggle('is-active', id === en.target.id); });
      });
    }, { rootMargin: '-40% 0px -55% 0px' });
    document.querySelectorAll('main section[id]').forEach(function (s) { spy.observe(s); });

    var reveal = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-in'); reveal.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    document.querySelectorAll('.reveal').forEach(function (el) { reveal.observe(el); });
  } else {
    document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('is-in'); });
  }

  // External links open in a new tab.
  document.querySelectorAll('a[href^="http"]').forEach(function (a) {
    if (a.host !== location.host) { a.target = '_blank'; a.rel = 'noopener'; }
  });
  document.querySelectorAll('a[href$=".pdf"]').forEach(function (a) { a.target = '_blank'; });

  /* ---------- Project filter --------------------------------------------- */
  var filterBox = document.getElementById('project-filter');
  var cards = Array.prototype.slice.call(document.querySelectorAll('#project-grid .project'));
  if (filterBox && cards.length > 1) {
    var counts = {};
    cards.forEach(function (c) {
      (c.getAttribute('data-tags') || '').split('|').forEach(function (t) {
        if (t) counts[t] = (counts[t] || 0) + 1;
      });
    });
    var tags = Object.keys(counts).filter(function (t) { return counts[t] > 1; })
      .sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); });
    if (tags.length) {
      var make = function (label, value) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.setAttribute('data-tag', value);
        b.setAttribute('aria-pressed', value === '' ? 'true' : 'false');
        filterBox.appendChild(b);
      };
      make('all', '');
      tags.forEach(function (t) { make(t + ' ·' + counts[t], t); });
      filterBox.hidden = false;
      filterBox.addEventListener('click', function (ev) {
        var btn = ev.target.closest('button');
        if (!btn) return;
        var tag = btn.getAttribute('data-tag');
        filterBox.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        cards.forEach(function (c) {
          var has = !tag || ('|' + c.getAttribute('data-tags') + '|').indexOf('|' + tag + '|') !== -1;
          c.classList.toggle('is-hidden', !has);
        });
      });
    }
  }

  /* ---------- Spiking network -------------------------------------------- */
  /*
   * Leaky integrate-and-fire neurons placed on a jittered grid and wired with
   * 45-degree PCB-style traces. Neurons receive Poisson input events; when the
   * membrane crosses threshold they fire and send address-event packets along
   * their outgoing traces. Nothing is clocked: every update is caused by an
   * event arriving, and the frame loop only integrates leak and moves packets.
   */
  var canvas = document.getElementById('snn');
  if (!canvas || !canvas.getContext) return;

  var rasterCanvas = document.getElementById('raster');
  var rateEl = document.getElementById('raster-rate');
  var logo = document.querySelector('.nav__logo');

  var P = {
    tau: 0.9,           // membrane leak time constant (s)
    threshold: 1,
    refractory: 0.35,   // s
    inputRate: 0,       // spontaneous Poisson input per neuron per second (0 = silent until touched)
    touchRadius: 16,    // px: the pointer fires a neuron this close to it
    tapRadius: 28,      // px: same for a tap on touch screens
    speed: 150,         // packet speed (px/s)
    inhibitory: 0.2,    // fraction of inhibitory neurons
    maxPackets: 500,
    rasterRows: 32,
    rasterWindow: 8     // s of history in the raster plot
  };

  function Network(cv) {
    this.cv = cv;
    this.ctx = cv.getContext('2d');
    this.layer = document.createElement('canvas');
    this.nodes = [];
    this.packets = [];
    this.spikes = [];   // {row, t, inh} for the raster
    this.time = 0;
    this.build();
  }

  Network.prototype.build = function () {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = window.innerWidth, H = window.innerHeight;
    this.W = W; this.H = H; this.dpr = dpr;
    [this.cv, this.layer].forEach(function (c) { c.width = W * dpr; c.height = H * dpr; });
    this.cv.style.width = W + 'px'; this.cv.style.height = H + 'px';

    var gap = W < 700 ? 46 : 58;
    var nodes = [];
    for (var y = gap * 0.4; y < H + gap * 0.5; y += gap) {
      for (var x = gap * 0.4; x < W + gap * 0.5; x += gap) {
        if (Math.random() > 0.64) continue;
        var nx = Math.round((x + (Math.random() - 0.5) * gap * 0.6) / 6) * 6;
        var ny = Math.round((y + (Math.random() - 0.5) * gap * 0.6) / 6) * 6;
        nodes.push({ x: nx, y: ny, v: 0, last: -1e9, flash: 0, out: [], inh: Math.random() < P.inhibitory, row: -1 });
      }
    }

    // Wire each neuron to 2-3 near neighbours.
    nodes.forEach(function (a) {
      var near = nodes.filter(function (b) {
        if (b === a) return false;
        var d = Math.hypot(b.x - a.x, b.y - a.y);
        return d < gap * 1.9;
      }).sort(function (p, q) {
        return Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y);
      });
      var k = 2 + (Math.random() < 0.5 ? 1 : 0);
      near.slice(0, k).forEach(function (b) {
        var path = route(a, b);
        a.out.push({ to: b, path: path.pts, segs: path.segs, len: path.len,
                     w: a.inh ? -(0.4 + Math.random() * 0.3) : 0.4 + Math.random() * 0.35 });
      });
    });

    // Spread every neuron over the raster rows (a few per row, in random
    // order), so any neuron that is touched shows up in the raster.
    var order = nodes.map(function (_, i) { return i; }).sort(function () { return Math.random() - 0.5; });
    order.forEach(function (idx, k) { nodes[idx].row = k % P.rasterRows; });

    this.nodes = nodes;
    this.packets = [];
    this.repaint();
  };

  // 45-degree routing: straight run + diagonal run, like a PCB trace.
  function route(a, b) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var ax = Math.abs(dx), ay = Math.abs(dy), sx = Math.sign(dx), sy = Math.sign(dy);
    var d = Math.min(ax, ay);
    var mid;
    var straightFirst = Math.random() < 0.5;
    if (ax > ay) {
      mid = straightFirst ? { x: a.x + sx * (ax - d), y: a.y } : { x: a.x + sx * d, y: a.y + sy * d };
    } else {
      mid = straightFirst ? { x: a.x, y: a.y + sy * (ay - d) } : { x: a.x + sx * d, y: a.y + sy * d };
    }
    var pts = [{ x: a.x, y: a.y }, mid, { x: b.x, y: b.y }];
    var segs = [], len = 0;
    for (var i = 1; i < pts.length; i++) {
      var l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      segs.push(l); len += l;
    }
    return { pts: pts, segs: segs, len: len, mid: mid };
  }

  function pointAt(edge, s) {
    s = Math.max(0, Math.min(edge.len, s));
    for (var i = 0; i < edge.segs.length; i++) {
      if (s <= edge.segs[i] || i === edge.segs.length - 1) {
        var f = edge.segs[i] ? s / edge.segs[i] : 0;
        var p = edge.path[i], q = edge.path[i + 1];
        return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
      }
      s -= edge.segs[i];
    }
  }

  // Static layer: traces and vias. Redrawn only on resize / theme change.
  Network.prototype.repaint = function () {
    var g = this.layer.getContext('2d');
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);
    g.lineWidth = 1;
    g.lineJoin = 'round';
    g.strokeStyle = palette.dark ? palette.surface0 : palette.surface1;
    g.globalAlpha = palette.dark ? 0.9 : 0.45;
    this.nodes.forEach(function (n) {
      n.out.forEach(function (e) {
        g.beginPath();
        g.moveTo(e.path[0].x, e.path[0].y);
        for (var i = 1; i < e.path.length; i++) g.lineTo(e.path[i].x, e.path[i].y);
        g.stroke();
      });
    });
    g.fillStyle = palette.surface1;
    this.nodes.forEach(function (n) {
      n.out.forEach(function (e) {
        g.beginPath(); g.arc(e.path[1].x, e.path[1].y, 1.6, 0, Math.PI * 2); g.fill();
      });
    });
    g.globalAlpha = 1;
    this.draw();
  };

  Network.prototype.inject = function (n, w) {
    if (this.time - n.last < P.refractory) return;
    n.v = Math.max(-0.6, n.v + w);
    if (n.v >= P.threshold) this.fire(n);
  };

  Network.prototype.fire = function (n) {
    n.v = 0; n.last = this.time; n.flash = 1;
    if (this.packets.length < P.maxPackets) {
      for (var i = 0; i < n.out.length; i++) this.packets.push({ e: n.out[i], s: 0, inh: n.inh });
    }
    this.spikes.push({ row: n.row, t: this.time, inh: n.inh });
    if (logo) {
      logo.classList.add('is-firing');
      clearTimeout(this._logoT);
      this._logoT = setTimeout(function () { logo.classList.remove('is-firing'); }, 70);
    }
  };

  Network.prototype.step = function (dt) {
    this.time += dt;
    var decay = Math.exp(-dt / P.tau), pIn = P.inputRate * dt, busy = this.packets.length > 0;
    for (var i = 0; i < this.nodes.length; i++) {
      var n = this.nodes[i];
      n.v *= decay;
      if (Math.abs(n.v) < 0.005) n.v = 0;
      n.flash = Math.max(0, n.flash - dt * 2.2);
      if (pIn && Math.random() < pIn) this.inject(n, 0.5 + Math.random() * 0.6);
      if (n.v || n.flash) busy = true;
    }
    this.busy = busy;
    var keep = [];
    for (var j = 0; j < this.packets.length; j++) {
      var p = this.packets[j];
      p.s += P.speed * dt;
      if (p.s >= p.e.len) this.inject(p.e.to, p.e.w);
      else keep.push(p);
    }
    this.packets = keep;
    var cutoff = this.time - P.rasterWindow;
    while (this.spikes.length && this.spikes[0].t < cutoff) this.spikes.shift();
  };

  Network.prototype.draw = function () {
    var c = this.ctx, dark = palette.dark;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    c.drawImage(this.layer, 0, 0);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Packets: a short glowing streak travelling along the trace.
    c.globalCompositeOperation = dark ? 'lighter' : 'source-over';
    c.lineCap = 'round';
    for (var j = 0; j < this.packets.length; j++) {
      var p = this.packets[j];
      var col = p.inh ? palette.sapphire : palette.peach;
      var head = pointAt(p.e, p.s), tail = pointAt(p.e, p.s - 16);
      c.strokeStyle = col; c.globalAlpha = 0.55; c.lineWidth = 2;
      c.beginPath(); c.moveTo(tail.x, tail.y); c.lineTo(head.x, head.y); c.stroke();
      c.globalAlpha = 1; c.fillStyle = col;
      c.beginPath(); c.arc(head.x, head.y, 1.9, 0, Math.PI * 2); c.fill();
    }
    c.globalCompositeOperation = 'source-over';

    // Neurons: a pad whose fill shows the membrane potential, a ring when it fires.
    for (var i = 0; i < this.nodes.length; i++) {
      var n = this.nodes[i];
      c.globalAlpha = 1;
      c.fillStyle = palette.surface1;
      c.fillRect(n.x - 3, n.y - 3, 6, 6);
      if (n.v > 0.02) {
        c.globalAlpha = Math.min(1, n.v) * 0.9;
        c.fillStyle = n.inh ? palette.sapphire : palette.mauve;
        c.fillRect(n.x - 3, n.y - 3, 6, 6);
      }
      if (n.flash > 0) {
        var r = 4 + (1 - n.flash) * 16;
        c.globalAlpha = n.flash * 0.9;
        c.strokeStyle = n.inh ? palette.sapphire : palette.pink;
        c.lineWidth = 1.5;
        c.beginPath(); c.arc(n.x, n.y, r, 0, Math.PI * 2); c.stroke();
        c.fillStyle = n.inh ? palette.sapphire : palette.pink;
        c.fillRect(n.x - 3, n.y - 3, 6, 6);
      }
    }
    c.globalAlpha = 1;
  };

  Network.prototype.nearest = function (x, y, maxD) {
    var best = null, bd = maxD;
    this.nodes.forEach(function (n) {
      var d = Math.hypot(n.x - x, n.y - y);
      if (d < bd) { bd = d; best = n; }
    });
    return best;
  };

  /* Raster plot of the sampled neurons. */
  function Raster(cv) {
    this.cv = cv; this.ctx = cv.getContext('2d');
    this.resize();
  }
  Raster.prototype.resize = function () {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = this.cv.clientWidth; this.H = this.cv.clientHeight;
    this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = true;   // draw the empty grid once, even before any spike
  };
  Raster.prototype.draw = function (net) {
    var c = this.ctx, W = this.W, H = this.H, rows = P.rasterRows, now = net.time;
    c.clearRect(0, 0, W, H);
    c.globalAlpha = 0.35; c.fillStyle = palette.surface1;
    for (var r = 0; r < rows; r += 4) c.fillRect(0, (r + 0.5) * H / rows, W, 1);
    for (var i = 0; i < net.spikes.length; i++) {
      var s = net.spikes[i];
      if (s.row < 0) continue;
      var age = now - s.t;
      var x = W - (age / P.rasterWindow) * W;
      var y = (s.row + 0.5) * H / rows;
      c.globalAlpha = Math.max(0.25, 1 - age / P.rasterWindow);
      c.fillStyle = s.inh ? palette.sapphire : palette.pink;
      c.fillRect(x - 1, y - 2.5, 2.5, 5);
    }
    c.globalAlpha = 1;
  };

  network = new Network(canvas);
  var raster = rasterCanvas ? new Raster(rasterCanvas) : null;

  if (reduceMotion) {
    // Static wiring only; no animation.
    var card = rasterCanvas && rasterCanvas.closest('.raster');
    if (card) card.hidden = true;
    return;
  }

  // The network is silent until touched: a neuron fires when the pointer
  // reaches it, and its spikes travel on to its neighbours. Neurons hidden
  // behind cards, the navigation, links or buttons cannot be touched.
  function touch(ev, radius) {
    if (ev.target && ev.target.closest && ev.target.closest('.card, .nav, a, button')) return;
    var n = network.nearest(ev.clientX, ev.clientY, radius);
    if (n && network.time - n.last >= P.refractory) network.fire(n);
  }
  window.addEventListener('pointermove', function (ev) { touch(ev, P.touchRadius); }, { passive: true });
  window.addEventListener('pointerdown', function (ev) {
    touch(ev, ev.pointerType === 'mouse' ? P.touchRadius : P.tapRadius);
  }, { passive: true });

  var running = true, prev = performance.now(), lastRate = 0;
  function frame(now) {
    if (!running) return;
    var dt = Math.min((now - prev) / 1000, 0.05);
    prev = now;
    network.step(dt);
    // Redraw only while something is happening (plus one frame to settle).
    if (network.busy || network.wasBusy) network.draw();
    network.wasBusy = network.busy;
    if (raster && (network.spikes.length || raster.dirty)) {
      raster.draw(network);
      raster.dirty = network.spikes.length > 0;
    }
    if (rateEl && now - lastRate > 400) {
      lastRate = now;
      var t0 = network.time - 2, k = 0;
      for (var i = network.spikes.length - 1; i >= 0 && network.spikes[i].t >= t0; i--) k++;
      rateEl.textContent = (k / 2).toFixed(1);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { running = false; }
    else if (!running) { running = true; prev = performance.now(); requestAnimationFrame(frame); }
  });

  var resizeT;
  window.addEventListener('resize', function () {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () {
      if (Math.abs(window.innerWidth - network.W) < 2 && Math.abs(window.innerHeight - network.H) < 120) {
        if (raster) raster.resize();     // ignore mobile URL-bar height jitter
        return;
      }
      network.build();
      if (raster) raster.resize();
    }, 200);
  });
})();
