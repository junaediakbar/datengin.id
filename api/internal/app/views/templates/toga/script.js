// Toga motion layer. invite.js still owns the real behaviour (cover hide, countdown values,
// music, copy, RSVP/wish/gift calls); this script choreographs the diploma, the cap toss and
// the tassel around it, and runs the demo-only RSVP and guestbook simulators.
(function () {
  var doc = document, body = doc.body;
  doc.documentElement.classList.add('tg-js');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // Split the hero title into letters that rise out of their line. Screen readers keep the plain title.
  doc.querySelectorAll('[data-letters]').forEach(function (el) {
    var text = el.textContent.trim(), n = 0;
    el.setAttribute('aria-label', text);
    el.textContent = '';
    text.split(/\s+/).forEach(function (word, wi) {
      if (wi) el.appendChild(doc.createTextNode(' '));
      var w = doc.createElement('span');
      w.className = 'tg-w';
      w.setAttribute('aria-hidden', 'true');
      Array.from(word).forEach(function (ch) {
        var l = doc.createElement('span');
        l.className = 'tg-l';
        l.style.setProperty('--i', n++);
        l.textContent = ch;
        w.appendChild(l);
      });
      el.appendChild(w);
    });
  });

  var hero = doc.querySelector('.tg-hero');
  var revealEls = Array.prototype.slice.call(doc.querySelectorAll('[data-reveal],[data-letters]'));
  function showAll() {
    revealEls.forEach(function (el) { el.classList.add('is-in'); });
    if (hero) hero.classList.add('is-lit');
  }
  window.addEventListener('error', showAll);

  var started = false;
  function startReveals() {
    if (started) return;
    started = true;
    if (hero) hero.classList.add('is-lit');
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

  // Throw a handful of caps up from a point, the way a graduating class does once.
  function tossCaps(x, y) {
    var box = doc.createElement('div'), ns = 'http://www.w3.org/2000/svg';
    box.className = 'tg-toss';
    box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 9; i++) {
      var svg = doc.createElementNS(ns, 'svg'), use = doc.createElementNS(ns, 'use');
      svg.setAttribute('class', 'tg-flying');
      svg.setAttribute('viewBox', '0 0 120 80');
      use.setAttribute('href', '#tg-cap');
      svg.appendChild(use);
      var spread = (i - 4) / 4;
      svg.style.left = x + 'px';
      svg.style.top = y + 'px';
      svg.style.setProperty('--x', Math.round(spread * 150 + (Math.random() * 40 - 20)) + 'px');
      svg.style.setProperty('--y', Math.round(-(260 + Math.random() * 180)) + 'px');
      svg.style.setProperty('--r', Math.round(spread * 200 + (Math.random() * 120 - 60)) + 'deg');
      svg.style.setProperty('--d', Math.round(Math.random() * 160) + 'ms');
      svg.style.setProperty('--t', Math.round(1400 + Math.random() * 400) + 'ms');
      box.appendChild(svg);
    }
    body.appendChild(box);
    setTimeout(function () { box.remove(); }, 2300);
  }

  var cover = doc.getElementById('cover'), openBtn = doc.getElementById('open'), main = doc.getElementById('isi');
  if (cover && openBtn && !cover.classList.contains('hide')) {
    doc.documentElement.classList.add('tg-locked');
    // invite.js hides the cover on the same click; hold it on screen while the diploma rolls up.
    openBtn.addEventListener('click', function () {
      // Undo the hide before anything forces a style flush, or display:none restarts the
      // cover's entrance animations mid-exit.
      if (!reduce) {
        cover.classList.remove('hide');
        cover.classList.add('is-leaving');
      }
      doc.documentElement.classList.remove('tg-locked');
      if (main) main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      if (reduce) return startReveals();
      var b = openBtn.getBoundingClientRect();
      tossCaps(b.left + b.width / 2, b.top);
      setTimeout(startReveals, 500);
      setTimeout(function () {
        cover.classList.add('hide');
        cover.classList.remove('is-leaving');
      }, 840);
    });
  } else {
    startReveals();
  }

  // A second toss when the guest reaches the end, once.
  var closing = doc.getElementById('penutup');
  if (closing && !reduce && 'IntersectionObserver' in window) {
    var cio = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting || !started) return;
      cio.disconnect();
      var r = closing.getBoundingClientRect();
      tossCaps(r.left + r.width / 2, Math.min(window.innerHeight - 40, r.bottom));
    }, { threshold: 0.6 });
    cio.observe(closing);
  }

  // Roll a countdown seal whenever invite.js writes a new value into it.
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

  var motionBtn = doc.getElementById('motion-toggle');
  if (motionBtn) {
    motionBtn.addEventListener('click', function () {
      var paused = body.classList.toggle('is-motion-paused');
      motionBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      motionBtn.textContent = paused ? 'Lanjut gerak' : 'Jeda gerak';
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
      note.className = 'tg-wish is-new';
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
