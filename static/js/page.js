/* DriveMoT project page: clip pickers, video controls, the section marker of the top bar,
   the theme switch, the entrance of section headings and the BibTeX copy button.
   Without JavaScript the first clip of every player stays visible and nothing is hidden. */
(function () {
  "use strict";

  var reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var hasObserver = "IntersectionObserver" in window;

  function each(list, fn) { Array.prototype.forEach.call(list, fn); }

  function clock(t) {
    if (!isFinite(t) || t < 0) t = 0;
    var m = Math.floor(t / 60), s = Math.floor(t % 60);
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function watch(el, fn) {
    if (!hasObserver) { fn(true); return; }
    new IntersectionObserver(function (entries) {
      fn(entries[entries.length - 1].isIntersecting);
    }, { threshold: 0.25 }).observe(el);
  }

  /* A player holds picks (buttons with data-target), a screen with one video or
     image per clip (data-clip), captions (data-clip), and a control bar that is
     shown for videos only. */
  function initPlayer(player) {
    var picks = player.querySelectorAll(".pick");
    var parts = player.querySelectorAll("[data-clip]");
    var screen = player.querySelector(".screen");
    var toggle = player.querySelector(".bar .play");
    var seek = player.querySelector(".bar input");
    var time = player.querySelector(".bar .time");
    var video = null, inView = false, held = false, started = false, seeking = false;

    function paint() {
      if (!video) return;
      var d = video.duration || 0, t = video.currentTime || 0, f = d ? t / d : 0;
      if (seek && !seeking) {
        seek.value = String(Math.round(f * 1000));
        seek.style.setProperty("--p", (f * 100).toFixed(2) + "%");
      }
      if (time) time.textContent = clock(t) + " / " + clock(d);
    }

    function state() {
      var stopped = !video || video.paused;
      player.classList.toggle("stopped", stopped);
      if (toggle) toggle.setAttribute("aria-label", stopped ? "Play" : "Pause");
    }

    function play() {
      var p = video.play();
      if (p && p.catch) p.catch(function () { state(); });
    }

    function sync() {
      if (video) {
        if (inView && !held && (started || !reduceMotion)) play();
        else if (!video.paused) video.pause();
      }
      state();
    }

    function select(key) {
      each(parts, function (el) { el.hidden = el.getAttribute("data-clip") !== key; });
      each(picks, function (p) {
        p.setAttribute("aria-selected", p.getAttribute("data-target") === key ? "true" : "false");
      });
      if (video) video.pause();
      video = screen.querySelector('video[data-clip="' + key + '"]');
      player.classList.toggle("has-video", !!video);
      held = false;
      if (video && video.preload !== "auto") video.preload = "auto";
      paint();
      sync();
    }

    function flip() {
      if (!video) return;
      if (video.paused) { held = false; started = true; play(); }
      else { held = true; video.pause(); }
      state();
    }

    each(screen.querySelectorAll("video"), function (v) {
      ["timeupdate", "loadedmetadata", "durationchange"].forEach(function (e) {
        v.addEventListener(e, function () { if (v === video) paint(); });
      });
      ["play", "pause"].forEach(function (e) {
        v.addEventListener(e, function () { if (v === video) state(); });
      });
    });

    each(picks, function (p) {
      p.addEventListener("click", function () { select(p.getAttribute("data-target")); });
    });
    screen.addEventListener("click", flip);
    if (toggle) toggle.addEventListener("click", flip);
    if (seek) {
      seek.addEventListener("input", function () {
        if (!video || !video.duration) return;
        seeking = true;
        video.currentTime = seek.value / 1000 * video.duration;
        seek.style.setProperty("--p", (seek.value / 10).toFixed(2) + "%");
        if (time) time.textContent = clock(video.currentTime) + " / " + clock(video.duration);
      });
      seek.addEventListener("change", function () { seeking = false; paint(); });
    }

    watch(screen, function (visible) { inView = visible; sync(); });

    var first = player.querySelector('.pick[aria-selected="true"]') || picks[0];
    if (first) select(first.getAttribute("data-target"));
    else {
      video = screen.querySelector("video");
      player.classList.toggle("has-video", !!video);
      sync();
    }
  }

  /* Looping videos outside a player play only while they are in view. With reduced
     motion they stay on their poster; a backdrop then gets no controls. */
  function initLoop(v) {
    if (reduceMotion) {
      v.removeAttribute("autoplay");
      v.pause();
      if (v.getAttribute("data-loop") !== "backdrop") v.controls = true;
      return;
    }
    watch(v, function (visible) {
      if (visible) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      else v.pause();
    });
  }

  /* The top bar marks the section that crosses the middle of the window. At the end of
     the page it marks the last section, which is too short to reach the middle. */
  function initNav(nav) {
    var links = nav.querySelectorAll('a[href^="#"]');
    var byId = {}, current = null, ended = false;
    if (!hasObserver || !links.length) return;
    var lastId = links[links.length - 1].getAttribute("href").slice(1);

    function mark(id) {
      if (id === current) return;
      current = id;
      each(links, function (a) {
        var on = a.getAttribute("href") === "#" + id;
        if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
        if (on && nav.scrollWidth > nav.clientWidth) {
          var left = a.offsetLeft - nav.offsetLeft;
          if (left < nav.scrollLeft || left + a.offsetWidth > nav.scrollLeft + nav.clientWidth) {
            nav.scrollLeft = left - (nav.clientWidth - a.offsetWidth) / 2;
          }
        }
      });
    }

    function update() {
      var hit = null;
      each(links, function (a) {
        var id = a.getAttribute("href").slice(1);
        if (hit === null && byId[id]) hit = id;
      });
      mark(ended ? lastId : hit);
    }

    function atEnd() {
      var d = document.documentElement;
      return d.scrollHeight > window.innerHeight && window.innerHeight + window.scrollY >= d.scrollHeight - 2;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { byId[e.target.id] = e.isIntersecting; });
      update();
    }, { rootMargin: "-45% 0px -54% 0px" });

    each(links, function (a) {
      var el = document.getElementById(a.getAttribute("href").slice(1));
      if (el) io.observe(el);
    });

    window.addEventListener("scroll", function () {
      var e = atEnd();
      if (e !== ended) { ended = e; update(); }
    }, { passive: true });
  }

  /* Section headings and result cards rise into place once. */
  function initReveal() {
    var items = document.querySelectorAll(".eyebrow, .section h2, .lede, .card");
    if (!hasObserver || reduceMotion || !items.length) return;
    document.documentElement.classList.add("js");
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add("in");
        io.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    var cards = 0;
    each(items, function (el) {
      el.classList.add("reveal");
      if (el.classList.contains("card")) el.style.transitionDelay = (cards++ % 4) * 70 + "ms";
      io.observe(el);
    });
  }

  /* The theme switch. The script in the page head has already set data-theme on <html>;
     a click flips it, keeps the choice for the next visit and updates the browser bar color. */
  function initTheme(btn) {
    var root = document.documentElement;
    var bar = document.querySelector('meta[name="theme-color"]');
    function isLight() { return root.getAttribute("data-theme") === "light"; }
    function sync() {
      var light = isLight();
      btn.setAttribute("aria-pressed", light ? "true" : "false");
      btn.setAttribute("title", light ? "Switch to the dark theme" : "Switch to the light theme");
      if (bar) bar.setAttribute("content", light ? "#ffffff" : "#0b0d11");
    }
    btn.addEventListener("click", function () {
      var next = isLight() ? "dark" : "light";
      function apply() { root.setAttribute("data-theme", next); sync(); }
      try { localStorage.setItem("drivemot-theme", next); } catch (e) { /* the choice holds for this view only */ }
      if (document.startViewTransition && !reduceMotion) document.startViewTransition(apply);
      else apply();
    });
    sync();
  }

  function initCopy(btn) {
    var label = btn.textContent;
    btn.addEventListener("click", function () {
      var src = document.querySelector(btn.getAttribute("data-copy"));
      if (!src) return;
      function done() {
        btn.textContent = "Copied";
        setTimeout(function () { btn.textContent = label; }, 1600);
      }
      function fallback() {
        var range = document.createRange(), sel = window.getSelection();
        range.selectNodeContents(src);
        sel.removeAllRanges();
        sel.addRange(range);
        try { if (document.execCommand("copy")) done(); } catch (e) { /* leave the text selected */ }
      }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(src.textContent).then(done, fallback);
      } else fallback();
    });
  }

  each(document.querySelectorAll("[data-player]"), initPlayer);
  each(document.querySelectorAll("video[data-loop]"), initLoop);
  each(document.querySelectorAll(".nav-links"), initNav);
  each(document.querySelectorAll("[data-copy]"), initCopy);
  each(document.querySelectorAll(".theme-toggle"), initTheme);
  initReveal();
})();
