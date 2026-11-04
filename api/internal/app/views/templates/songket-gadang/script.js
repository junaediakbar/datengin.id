// Songket Gadang motion layer. invite.js still owns the real behaviour (cover hide, countdown
// values, music, copy, RSVP/wish/gift calls); this script fills the monogram, swings the doors open
// behind it, plays the valley mist clip when motion is allowed, runs the scroll reveals, keeps
// the motion pause, and drives the demo-only RSVP and guestbook simulators. The scroll drift is
// pure CSS.
(function () {
  var doc = document, root = doc.documentElement;
  root.classList.add('sg-js');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // The clip is decoration: it only loads and plays when motion is welcome.
  var loop = doc.getElementById('sg-loop'), paused = false;
  function playLoop() {
    if (!loop || reduce || paused) return;
    loop.preload = 'auto';
    var p = loop.play();
    if (p && p.catch) p.catch(function () {});
  }
  if (loop) loop.addEventListener('playing', function () { loop.classList.add('is-playing'); });

  var motionBtn = doc.getElementById('motion-toggle');
  if (motionBtn) {
    motionBtn.addEventListener('click', function () {
      paused = root.classList.toggle('is-motion-paused');
      motionBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      motionBtn.textContent = paused ? 'Lanjut gerak' : 'Jeda gerak';
      if (!loop) return;
      if (paused) loop.pause(); else playLoop();
    });
  }

  // Monogram: "Puti & Rangga" becomes P and R side by side; any other title keeps one initial.
  // Without this script it shows a plain ampersand.
  doc.querySelectorAll('.sg-mono[data-title]').forEach(function (svg) {
    var parts = svg.getAttribute('data-title').split(/\s*(?:&|\+|\bdan\b)\s*/i)
      .map(function (p) { return Array.from(p.trim())[0] || ''; })
      .filter(Boolean);
    if (!parts.length) return;
    var a = svg.querySelector('.sg-mono-a'), b = svg.querySelector('.sg-mono-b');
    a.textContent = parts[0].toUpperCase();
    if (parts.length > 1) {
      a.setAttribute('x', '66');
      b.setAttribute('x', '134');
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
    root.classList.add('sg-locked');
    // invite.js hides the cover on the same click; hold it on screen while the doors swing open.
    openBtn.addEventListener('click', function () {
      // Undo the hide before anything forces a style flush, or display:none restarts the
      // cover's entrance animations mid-exit.
      if (!reduce) {
        cover.classList.remove('hide');
        cover.classList.add('is-leaving');
      }
      root.classList.remove('sg-locked');
      root.classList.add('sg-open');
      if (main) main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      playLoop();
      if (reduce) return startReveals();
      setTimeout(startReveals, 1100);
      setTimeout(function () {
        cover.classList.add('hide');
        cover.classList.remove('is-leaving');
      }, 1600);
    });
  } else {
    root.classList.add('sg-open');
    playLoop();
    startReveals();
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
      note.className = 'sg-wish is-new';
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
