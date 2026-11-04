// Kelir Kencana motion layer. invite.js still owns the real behaviour (cover hide, countdown
// values, music, copy, RSVP/wish/gift calls); this script fills the monogram, rolls the cloth
// up around it, plays the valley clip when motion is allowed, runs the scroll reveals, flips the countdown, keeps the motion pause, and
// drives the demo-only RSVP and guestbook simulators. The scroll parallax is pure CSS.
(function () {
  var doc = document, root = doc.documentElement;
  root.classList.add('kk-js');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // The smoke-and-mist clip is decoration: it only loads and plays when motion is welcome.
  var valley = doc.getElementById('kk-valley'), paused = false;
  function playValley() {
    if (!valley || reduce || paused) return;
    valley.preload = 'auto';
    var p = valley.play();
    if (p && p.catch) p.catch(function () {});
  }
  if (valley) valley.addEventListener('playing', function () { valley.classList.add('is-playing'); });

  var motionBtn = doc.getElementById('motion-toggle');
  if (motionBtn) {
    motionBtn.addEventListener('click', function () {
      paused = root.classList.toggle('is-motion-paused');
      motionBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      motionBtn.textContent = paused ? 'Lanjut gerak' : 'Jeda gerak';
      if (!valley) return;
      if (paused) valley.pause(); else playValley();
    });
  }

  // Monogram: "Rina & Dimas" becomes R and D side by side; any other title keeps one initial.
  // Without this script the ring shows a plain ampersand.
  doc.querySelectorAll('.kk-mono[data-title]').forEach(function (svg) {
    var parts = svg.getAttribute('data-title').split(/\s*(?:&|\+|\bdan\b)\s*/i)
      .map(function (p) { return Array.from(p.trim())[0] || ''; })
      .filter(Boolean);
    if (!parts.length) return;
    var a = svg.querySelector('.kk-mono-a'), b = svg.querySelector('.kk-mono-b');
    a.textContent = parts[0].toUpperCase();
    if (parts.length > 1) {
      a.setAttribute('x', '80');
      b.setAttribute('x', '122');
      b.textContent = parts[parts.length - 1].toUpperCase();
    }
  });

  var revealEls = Array.prototype.slice.call(doc.querySelectorAll('[data-reveal]'));
  function showAll() { revealEls.forEach(function (el) { el.classList.add('is-in'); }); }
  window.addEventListener('error', showAll);

  var started = false;
  function startReveals() {
    if (started) return;
    started = true;
    if (reduce || !('IntersectionObserver' in window)) return showAll();
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    revealEls.forEach(function (el) { io.observe(el); });
  }

  var cover = doc.getElementById('cover'), openBtn = doc.getElementById('open'), main = doc.getElementById('isi');
  if (cover && openBtn && !cover.classList.contains('hide')) {
    root.classList.add('kk-locked');
    // invite.js hides the cover on the same click; hold it on screen while the cloth rolls up.
    openBtn.addEventListener('click', function () {
      // Undo the hide before anything forces a style flush, or display:none restarts the
      // cover's entrance animations mid-exit.
      if (!reduce) {
        cover.classList.remove('hide');
        cover.classList.add('is-leaving');
      }
      root.classList.remove('kk-locked');
      root.classList.add('kk-open');
      if (main) main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      playValley();
      if (reduce) return startReveals();
      setTimeout(startReveals, 1100);
      setTimeout(function () {
        cover.classList.add('hide');
        cover.classList.remove('is-leaving');
      }, 1400);
    });
  } else {
    root.classList.add('kk-open');
    playValley();
    startReveals();
  }

  // Flip a countdown card whenever invite.js writes a new value into it.
  if (!reduce && 'MutationObserver' in window) {
    ['cd-d', 'cd-h', 'cd-m'].forEach(function (id) {
      var el = doc.getElementById(id);
      if (!el) return;
      var last = el.textContent;
      new MutationObserver(function () {
        if (el.textContent === last) return;
        var first = last === '-';
        last = el.textContent;
        if (first) return;
        el.classList.remove('is-tick');
        void el.offsetWidth;
        el.classList.add('is-tick');
      }).observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  doc.querySelectorAll('.copy').forEach(function (btn) {
    var label = btn.textContent;
    btn.addEventListener('click', function () { setTimeout(function () { btn.textContent = label; }, 2000); });
  });

  // Demo only: show what a guest would see after answering, without sending anything.
  var dForm = doc.getElementById('demo-rsvp-form'), dResult = doc.getElementById('demo-rsvp-result');
  if (dForm && dResult) {
    var dText = doc.getElementById('demo-rsvp-text'), dQr = doc.getElementById('demo-rsvp-qr');
    dForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = dForm.demo_name.value.trim() || 'Tamu', att = dForm.demo_att.value;
      dText.textContent = att === 'yes' ? name + ', Anda tercatat hadir.'
        : att === 'virtual' ? name + ', Anda tercatat hadir secara virtual.'
        : 'Terima kasih, ' + name + '. Anda tercatat berhalangan hadir.';
      dQr.style.display = att === 'yes' ? '' : 'none';
      dForm.hidden = true;
      dResult.hidden = false;
      doc.getElementById('demo-rsvp-edit').focus();
    });
    doc.getElementById('demo-rsvp-edit').addEventListener('click', function () {
      dResult.hidden = true;
      dForm.hidden = false;
      dForm.demo_name.focus();
    });
  }

  var wForm = doc.getElementById('demo-wish-form'), wall = doc.getElementById('wishes-wall');
  if (wForm && wall) {
    wForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = wForm.demo_wish_name.value.trim(), msg = wForm.demo_wish_msg.value.trim();
      if (!name || msg.length < 2) return;
      var empty = doc.getElementById('wishes-empty');
      if (empty) empty.remove();
      var note = doc.createElement('article'), who = doc.createElement('strong'), p = doc.createElement('p');
      note.className = 'kk-wish is-new';
      who.textContent = name;
      p.className = 'pre';
      p.textContent = msg;
      note.appendChild(who);
      note.appendChild(p);
      wall.insertBefore(note, wall.firstChild);
      wForm.reset();
    });
  }
})();
