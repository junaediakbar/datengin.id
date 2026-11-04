// Taman Merak motion layer. invite.js still owns the real behaviour (cover hide, countdown
// values, music, copy, RSVP/wish/gift calls); this script parts the garden around it, plays
// the waterfall when motion is allowed, runs the scroll reveals, keeps the motion pause, and
// drives the demo-only RSVP and guestbook simulators.
(function () {
  var doc = document, root = doc.documentElement;
  root.classList.add('tm-js');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // The waterfall clip is decoration: it only loads and plays when motion is welcome.
  var falls = doc.getElementById('tm-falls'), paused = false;
  function playFalls() {
    if (!falls || reduce || paused) return;
    falls.preload = 'auto';
    var p = falls.play();
    if (p && p.catch) p.catch(function () {});
  }
  if (falls) falls.addEventListener('playing', function () { falls.classList.add('is-playing'); });
  playFalls();

  var motionBtn = doc.getElementById('motion-toggle');
  if (motionBtn) {
    motionBtn.addEventListener('click', function () {
      paused = root.classList.toggle('is-motion-paused');
      motionBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      motionBtn.textContent = paused ? 'Lanjut gerak' : 'Jeda gerak';
      if (!falls) return;
      if (paused) falls.pause(); else playFalls();
    });
  }

  // Split the hero title into letters that settle out of the mist. Screen readers keep the plain title.
  doc.querySelectorAll('[data-letters]').forEach(function (el) {
    var text = el.textContent.trim(), n = 0;
    el.setAttribute('aria-label', text);
    el.textContent = '';
    text.split(/\s+/).forEach(function (word, wi) {
      if (wi) el.appendChild(doc.createTextNode(' '));
      var w = doc.createElement('span');
      w.className = 'tm-w';
      w.setAttribute('aria-hidden', 'true');
      Array.from(word).forEach(function (ch) {
        var l = doc.createElement('span');
        l.className = 'tm-l';
        l.style.setProperty('--i', n++);
        l.textContent = ch;
        w.appendChild(l);
      });
      el.appendChild(w);
    });
  });

  var revealEls = Array.prototype.slice.call(doc.querySelectorAll('[data-reveal],[data-letters]'));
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
    root.classList.add('tm-locked');
    // invite.js hides the cover on the same click; hold it on screen while the garden parts.
    openBtn.addEventListener('click', function () {
      // Undo the hide before anything forces a style flush, or display:none restarts the
      // cover's entrance animations mid-exit.
      if (!reduce) {
        cover.classList.remove('hide');
        cover.classList.add('is-leaving');
      }
      root.classList.remove('tm-locked');
      root.classList.add('tm-open');
      if (main) main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      if (reduce) return startReveals();
      setTimeout(startReveals, 700);
      setTimeout(function () {
        cover.classList.add('hide');
        cover.classList.remove('is-leaving');
      }, 900);
    });
  } else {
    root.classList.add('tm-open');
    startReveals();
  }

  // Roll a countdown figure whenever invite.js writes a new value into it.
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
      note.className = 'tm-wish is-new';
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
