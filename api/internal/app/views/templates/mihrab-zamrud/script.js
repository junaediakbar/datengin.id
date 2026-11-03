// Mihrab Zamrud. Presentation only. The shared runtime (invite.js) owns cover dismissal,
// countdown, music, copy buttons and every form submit; this file adds scroll reveals,
// the arch curtain transition, the sheen triggers and a calm-motion switch.
(function () {
  var d = document, b = d.body;
  var reduce = false;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (err) {}

  // Calm switch: pauses the ambient girih drift on demand. Hidden when the OS already
  // asks for reduced motion, because then nothing is moving in the first place.
  var toggle = d.getElementById('motion-toggle');
  if (toggle) {
    if (reduce) {
      toggle.parentNode.removeChild(toggle);
    } else {
      toggle.hidden = false;
      toggle.addEventListener('click', function () {
        var calm = b.classList.toggle('calm');
        toggle.setAttribute('aria-pressed', calm ? 'true' : 'false');
        toggle.textContent = calm ? 'Nyalakan animasi latar' : 'Hentikan animasi latar';
      });
    }
  }

  // Stop the two girih layers while the tab is in the background.
  d.addEventListener('visibilitychange', function () {
    if (d.hidden) { b.classList.add('is-idle'); } else { b.classList.remove('is-idle'); }
  });

  // Scroll reveal. Each section declares its own gesture (rise, left, right, zoom, veil),
  // so the page never reads as one repeated fade-up.
  var reveals = [].slice.call(d.querySelectorAll('[data-reveal]'));
  var sheens = [].slice.call(d.querySelectorAll('[data-sheen]'));
  if (reduce || !('IntersectionObserver' in window)) {
    reveals.forEach(function (el) { el.classList.add('is-in'); });
    sheens.forEach(function (el) { el.classList.add('is-in'); });
  } else {
    b.classList.add('motion-ready');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) { return; }
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { threshold: .12, rootMargin: '0px 0px -8% 0px' });
    reveals.forEach(function (el) { io.observe(el); });

    // The gold sheen fires when the arch or the closing frame is properly on screen.
    var so = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) { return; }
        entry.target.classList.add('is-in');
        so.unobserve(entry.target);
      });
    }, { threshold: .35 });
    sheens.forEach(function (el) { so.observe(el); });
  }

  function focusMain() {
    var main = d.getElementById('main');
    if (!main) { return; }
    main.tabIndex = -1;
    try { main.focus({ preventScroll: true }); } catch (err) { main.focus(); }
  }

  // Arch dismissal. The runtime replaces the cover with .hide instantly; hold its handler
  // back for one beat so the clip-path curtain from the stylesheet can finish lifting.
  var open = d.getElementById('open'), cover = d.getElementById('cover');
  var music = d.getElementById('music');
  if (open && cover && typeof open.onclick === 'function') {
    var afterOpen = open.onclick;
    open.onclick = function (ev) {
      if (reduce) {
        afterOpen.call(open, ev);
        focusMain();
        return;
      }
      // Start the music inside the click gesture; the runtime's later play() is a no-op.
      if (music) {
        var playing = music.play();
        if (playing && playing.catch) { playing.catch(function () {}); }
      }
      b.classList.add('is-opening');
      open.disabled = true;
      window.setTimeout(function () {
        afterOpen.call(open, ev);
        open.disabled = false;
        b.classList.remove('is-opening');
        focusMain();
      }, 640);
    };
  }

  // A short lift on countdown digits whenever the runtime rewrites them.
  var cd = d.getElementById('cd');
  if (cd && 'MutationObserver' in window) {
    var mo = new MutationObserver(function (records) {
      records.forEach(function (record) {
        var el = record.target.nodeType === 3 ? record.target.parentNode : record.target;
        if (!el || !el.classList) { return; }
        el.classList.remove('tick');
        void el.offsetWidth;
        el.classList.add('tick');
      });
    });
    [].forEach.call(cd.querySelectorAll('b'), function (el) {
      mo.observe(el, { childList: true, characterData: true, subtree: true });
    });
  }
})();
