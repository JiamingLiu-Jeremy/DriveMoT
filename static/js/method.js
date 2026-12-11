/* DriveMoT method flow: a diagram that is built up in six steps.
   The markup, the timing and the camera windows come from tools/build_method_flow.py (attribute data-flow).
   Each step has phases. A clock moves through the phases of the step in view, also after a manual choice.
   Autoplay only decides whether the next step follows by itself. It runs while the diagram is in view,
   and any manual choice pauses it. The first step always starts from an empty stage: when a later step
   is in view, the stage is cleared first. ?step=N[&phase=K][&target=depth] shows one state without motion.
   Without JavaScript the complete diagram and all six captions are shown. */
(function () {
  'use strict';
  var NARROW_BELOW = 760, PAN_MS = 900, BAND_MS = 700, WIPE_MS = 240;
  var params = new URLSearchParams(location.search);
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function list(v) { return v ? v.split(',').map(Number) : null; }
  function has(a, n) { return !!a && a.indexOf(n) >= 0; }

  function init(root) {
    var cfg = JSON.parse(root.getAttribute('data-flow'));
    var STEPS = cfg.dur.length;
    var svg = root.querySelector('.mflow__svg');
    function all(sel) { return [].slice.call(root.querySelectorAll(sel)); }
    /* every part carries the step and the phase that add it, the steps that keep it in focus (data-f),
       and the steps in which it is left out (data-off), shown as a ghost (data-ghost) or shown at all (data-only) */
    var parts = all('.mf-p').map(function (el) {
      var d = el.dataset;
      return { el: el, s: +d.s, p: +(d.p || 0), f: list(d.f), off: list(d.off), ghost: list(d.ghost), only: list(d.only) };
    });
    var chips = all('[data-go]'), caps = all('.mflow__cap'), segs = all('[data-target-btn]');
    var capList = root.querySelector('.mflow__caps'), playBtn = root.querySelector('[data-play]');
    var now = root.querySelector('.mflow__now'), nowN = root.querySelector('[data-now-n]');
    var nowT = root.querySelector('[data-now-t]'), nowC = root.querySelector('[data-now-c]');
    var titles = caps.map(function (c) { return c.firstElementChild.textContent; });
    var texts = caps.map(function (c) { return c.lastElementChild.innerHTML; });

    var cur = 0, phase = 0, elapsed = 0, shown = 0;
    var playing = false, visible = false, started = false, timer = 0, last = 0;
    var targetAuto = true, narrow = false, vb = null, vbTo = null, vbAnim = 0;
    /* the outline of the visual expert ends with the backbone box in step 4 and grows to its full width in step 5 */
    var band = root.querySelector('[data-band]'), bandW = band ? band.getAttribute('data-band').split(',').map(Number) : null;
    var bandFull = null, bandNow = 0, bandAnim = 0, lastCur = 0, wipeTimer = 0;

    var qs = parseInt(params.get('step'), 10);
    var isStatic = qs >= 1 && qs <= STEPS;
    var forced = isStatic && params.get('target') === 'depth' ? 'depth' : '';

    root.classList.add('js');
    if (isStatic) root.classList.add('is-static');

    function lastPhase(n) { return cfg.phases[n - 1].length - 1; }
    function phaseAt(ms) {
      var a = cfg.phases[cur - 1], k = 0;
      for (var i = 0; i < a.length; i++) if (ms >= a[i]) k = i;
      return k;
    }

    function setTarget(t) {
      root.dataset.target = t;
      segs.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.targetBtn === t)); });
    }

    function render() {
      root.dataset.step = cur;
      root.dataset.phase = phase;
      parts.forEach(function (q) {
        var c = q.el.classList, was = c.contains('on');
        var on = q.s < cur || (q.s === cur && q.p <= phase);
        if (on && q.only && !has(q.only, cur)) on = false;
        var off = on && has(q.off, cur);
        var ghost = on && !off && has(q.ghost, cur);
        var dim = on && !off && !ghost && !!q.f && !has(q.f, cur);
        c.toggle('on', on); c.toggle('off', off); c.toggle('ghost', ghost); c.toggle('dim', dim);
        /* only the parts that the step in view adds are staged one after another;
           parts of earlier steps come back, or are filled in after a jump, almost at once */
        c.toggle('q', on && (was || q.s < cur));
      });
      chips.forEach(function (c) {
        if (+c.dataset.go === cur) c.setAttribute('aria-current', 'step'); else c.removeAttribute('aria-current');
      });
      caps.forEach(function (c, i) {
        var on = i + 1 === cur;
        c.classList.toggle('is-active', on);
        c.setAttribute('aria-hidden', on ? 'false' : 'true');
      });
      if (cur && shown !== cur && now) {
        shown = cur;
        nowN.textContent = cur; nowT.textContent = titles[cur - 1]; nowC.innerHTML = texts[cur - 1];
        now.classList.remove('is-in'); void now.offsetWidth; now.classList.add('is-in');
      }
      if (forced) setTarget(forced);
      else if (targetAuto) setTarget(cur === 5 && phase >= 2 ? 'depth' : 'dino');
      if (band && cur >= 4 && (cur >= 5) !== bandFull) { bandFull = cur >= 5; setBand(bandFull, lastCur >= 4); }
      lastCur = cur;
      pan(false);
    }

    function setBand(full, animate) {
      var to = bandW[full ? 1 : 0];
      cancelAnimationFrame(bandAnim);
      if (!animate || isStatic || reduce || !bandNow) { bandNow = to; band.setAttribute('width', to); return; }
      var from = bandNow, t0 = performance.now();
      (function frame(t) {
        var k = Math.min(1, Math.max(0, (t - t0) / BAND_MS));
        k = 1 - Math.pow(1 - k, 3);
        bandNow = from + (to - from) * k;
        band.setAttribute('width', bandNow.toFixed(1));
        if (k < 1) bandAnim = requestAnimationFrame(frame);
      })(t0);
    }

    function enter(n) {
      cur = n; elapsed = 0; targetAuto = true;
      phase = reduce || isStatic ? lastPhase(cur) : 0;
      render(); setBar(); clockStart();
    }

    function go(n, manual) {
      var to = ((n - 1 + STEPS) % STEPS) + 1;
      if (manual) setPlaying(false);
      if (wipeTimer) { clearTimeout(wipeTimer); wipeTimer = 0; root.classList.remove('is-wipe'); }
      if (to === 1 && cur > 1 && !reduce && !isStatic) {
        /* back to the first step: the stage fades out, is emptied without motion, and is built up again */
        clockStop();
        root.classList.add('is-wipe');
        wipeTimer = setTimeout(function () {
          wipeTimer = 0;
          root.classList.add('is-cut');
          cur = 0; phase = 0; render(); pan(true);
          void root.offsetWidth;
          root.classList.remove('is-cut'); root.classList.remove('is-wipe');
          enter(1);
        }, WIPE_MS);
        return;
      }
      enter(to);
    }

    function setPlaying(p) {
      playing = !!p && !isStatic;
      root.classList.toggle('is-playing', playing);
      if (playBtn) playBtn.setAttribute('aria-label', playing ? 'Pause autoplay' : 'Play autoplay');
      if (capList) capList.setAttribute('aria-live', playing ? 'off' : 'polite');
      if (playing) clockStart();
      setBar();
    }

    function setBar() {
      root.style.setProperty('--mf-p', playing && cur ? String(Math.min(1, elapsed / cfg.dur[cur - 1])) : '0');
    }

    function clockStart() {
      if (timer || isStatic || !cur) return;
      last = performance.now();
      timer = setInterval(tick, 50);
    }
    function clockStop() { if (timer) { clearInterval(timer); timer = 0; } }
    function tick() {
      if (!visible || document.hidden) { clockStop(); return; }
      var t = performance.now();
      elapsed += Math.max(0, Math.min(250, t - last)); last = t;
      var ph = reduce ? lastPhase(cur) : phaseAt(elapsed);
      if (ph !== phase) { phase = ph; render(); }
      if (playing) {
        if (elapsed >= cfg.dur[cur - 1]) { go(cur + 1, false); return; }
        setBar();
      } else if (phase === lastPhase(cur)) clockStop();
    }

    /* camera: a window over the canvas per step on wide screens, per step and phase on narrow ones */
    function camera() {
      var n = cur || 1;
      if (narrow) {
        var a = cfg.narrow[n], q = a[Math.min(phase, a.length - 1)], w = q[2] || cfg.narrowSize[0];
        return [q[0], q[1], w, w * cfg.narrowSize[1] / cfg.narrowSize[0]];
      }
      return cfg.wide[n].slice();
    }
    function apply() { svg.setAttribute('viewBox', vb.map(function (v) { return v.toFixed(1); }).join(' ')); }
    function pan(instant) {
      var to = camera();
      if (!instant && vbTo && to.join() === vbTo.join()) return;
      vbTo = to;
      cancelAnimationFrame(vbAnim);
      if (instant || isStatic || reduce || !vb) { vb = to.slice(); apply(); return; }
      var from = vb.slice(), t0 = performance.now();
      (function frame(t) {
        var k = Math.min(1, Math.max(0, (t - t0) / PAN_MS));
        k = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        vb = from.map(function (v, i) { return v + (to[i] - v) * k; });
        apply();
        if (k < 1) vbAnim = requestAnimationFrame(frame);
      })(t0);
    }
    function layout() {
      var n = root.clientWidth < NARROW_BELOW;
      if (n !== narrow) { narrow = n; root.classList.toggle('is-narrow', n); }
      svg.style.aspectRatio = n ? cfg.narrowSize[0] + ' / ' + cfg.narrowSize[1] : '';
      pan(true);
    }

    chips.forEach(function (c) { c.addEventListener('click', function () { go(+c.dataset.go, true); }); });
    var prev = root.querySelector('[data-prev]'), next = root.querySelector('[data-next]');
    if (prev) prev.addEventListener('click', function () { go((cur || 1) - 1, true); });
    if (next) next.addEventListener('click', function () { go((cur || 1) + 1, true); });
    if (playBtn) playBtn.addEventListener('click', function () {
      if (!cur) { start(); return; }
      setPlaying(!playing);
    });
    segs.forEach(function (b) {
      b.addEventListener('click', function () { setPlaying(false); targetAuto = false; setTarget(b.dataset.targetBtn); });
    });
    root.addEventListener('keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go((cur || 1) + 1, true); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go((cur || 1) - 1, true); }
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && cur) clockStart(); });

    if ('ResizeObserver' in window) new ResizeObserver(layout).observe(root);
    window.addEventListener('resize', layout);
    layout();

    function start() {
      if (started) return;
      started = true;
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        go(1, false); setPlaying(!reduce);
      }); });
    }

    if (isStatic) {
      cur = qs;
      var k = parseInt(params.get('phase'), 10);
      phase = k >= 0 && k <= lastPhase(cur) ? k : lastPhase(cur);
      visible = true; started = true;
      render(); setBar();
    } else if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        visible = es[es.length - 1].isIntersecting;
        root.classList.toggle('is-offscreen', !visible);
        if (visible) { if (!started) start(); else clockStart(); }
      }, { threshold: 0.25 }).observe(root);
    } else { visible = true; start(); }
  }

  function ready() {
    [].forEach.call(document.querySelectorAll('[data-method-flow]'), init);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
