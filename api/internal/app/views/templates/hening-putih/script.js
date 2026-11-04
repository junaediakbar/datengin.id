// Hening Putih motion layer. invite.js still owns the real behaviour (cover hide, countdown
// values, music, copy, RSVP/wish/gift calls); this script opens the envelope around it, runs
// the scroll reveals, and drives the demo-only RSVP and guestbook simulators.
(function () {
  var doc = document;
  doc.documentElement.classList.add('hp-js');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // Split the hero title into letters that settle like ink. Screen readers keep the plain title.
  doc.querySelectorAll('[data-letters]').forEach(function (el) {
    var text = el.textContent.trim(), n = 0;
    el.setAttribute('aria-label', text);
    el.textContent = '';
    text.split(/\s+/).forEach(function (word, wi) {
      if (wi) el.appendChild(doc.createTextNode(' '));
      var w = doc.createElement('span');
      w.className = 'hp-w';
      w.setAttribute('aria-hidden', 'true');
      Array.from(word).forEach(function (ch) {
        var l = doc.createElement('span');
        l.className = 'hp-l';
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
    }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
    revealEls.forEach(function (el) { io.observe(el); });
  }

  var cover = doc.getElementById('cover'), openBtn = doc.getElementById('open'), main = doc.getElementById('isi');
  var env = doc.getElementById('hp-env');
  if (cover && openBtn && !cover.classList.contains('hide')) {
    doc.documentElement.classList.add('hp-locked');
    // The envelope is part of the same control; the button stays the keyboard path.
    if (env) env.addEventListener('click', function () { openBtn.click(); });
    // invite.js hides the cover on the same click; hold it on screen while the envelope opens.
    openBtn.addEventListener('click', function () {
      // Undo the hide before anything forces a style flush, or display:none restarts the
      // cover's entrance animations mid-exit.
      if (!reduce) {
        cover.classList.remove('hide');
        cover.classList.add('is-leaving');
      }
      doc.documentElement.classList.remove('hp-locked');
      if (main) main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      if (reduce) return startReveals();
      setTimeout(startReveals, 1150);
      setTimeout(function () {
        cover.classList.add('hide');
        cover.classList.remove('is-leaving');
      }, 1600);
    });
  } else {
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
      dResult.classList.remove('is-in');
      void dResult.offsetWidth;
      dResult.classList.add('is-in');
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
      note.className = 'hp-wish is-new';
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
