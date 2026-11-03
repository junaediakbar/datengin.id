(function () {
  var doc = document;
  var body = doc.body;
  if (!body) return;

  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var cover = doc.getElementById('cover');
  var openBtn = doc.getElementById('open');
  var reopenBtn = doc.getElementById('reopen-cover');
  var mainEl = doc.getElementById('isi-undangan');

  if (cover && openBtn && !cover.classList.contains('hide')) {
    body.classList.add('g-locked');
    openBtn.addEventListener('click', function () {
      body.classList.remove('g-locked');
      window.setTimeout(function () {
        if (mainEl) mainEl.focus({ preventScroll: true });
      }, 120);
    });
  }

  if (cover && reopenBtn) {
    reopenBtn.addEventListener('click', function () {
      cover.classList.remove('hide');
      body.classList.add('g-locked');
      if (openBtn) openBtn.focus();
    });
  }

  var coverSpinBtn = doc.getElementById('cover-spin');
  var coverDisc = doc.getElementById('cover-disc');
  if (coverSpinBtn && coverDisc) {
    coverSpinBtn.addEventListener('click', function () {
      var spinning = coverDisc.classList.toggle('is-spinning');
      coverSpinBtn.setAttribute('aria-pressed', spinning ? 'true' : 'false');
      coverSpinBtn.textContent = spinning ? 'Hentikan Piringan' : 'Putar Piringan';
      playNeedleChord();
    });
  }

  var title = doc.querySelector('.g-title');
  if (title && !reduce) {
    var words = (title.textContent || '').trim().split(/\s+/);
    title.textContent = '';
    words.forEach(function (word, idx) {
      var span = doc.createElement('span');
      span.className = 'g-word';
      span.style.setProperty('--i', String(idx));
      span.textContent = word;
      title.appendChild(span);
      if (idx < words.length - 1) title.appendChild(doc.createTextNode(' '));
    });
  }

  var reveals = doc.querySelectorAll('[data-reveal]');
  if (reduce || !('IntersectionObserver' in window)) {
    reveals.forEach(function (el) { el.classList.add('is-in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -6% 0px' });
    reveals.forEach(function (el) { io.observe(el); });
  }

  var cd = doc.getElementById('cd');
  if (cd && !reduce && 'MutationObserver' in window) {
    new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        var el = m.target && m.target.nodeType === 3 ? m.target.parentElement : m.target;
        if (!el || el.tagName !== 'B') return;
        el.classList.remove('g-tick');
        void el.offsetWidth;
        el.classList.add('g-tick');
      });
    }).observe(cd, { childList: true, subtree: true, characterData: true });
  }

  // Pause control required for continuous motion running longer than 5 seconds.
  var motionBtn = doc.getElementById('motion-toggle');
  if (motionBtn) {
    motionBtn.addEventListener('click', function () {
      var paused = body.classList.toggle('is-motion-paused');
      motionBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      motionBtn.textContent = paused ? 'Lanjut gerak' : 'Jeda gerak';
    });
  }

  // Web Audio warm 1970s electric-organ loop when the space has no uploaded MP3.
  var audioCtx = null;
  var grooveTimer = null;
  var fastRpm = false;

  function ensureAudio() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function playChord(freqs, duration) {
    var ctx = ensureAudio();
    if (!ctx) return;
    var now = ctx.currentTime;
    freqs.forEach(function (f) {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * (fastRpm ? 1.18 : 1), now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.032, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    });
  }

  function playNeedleChord() {
    playChord([293.66, 369.99, 440.0, 554.37], 0.55);
  }

  var audio = doc.getElementById('music');
  var musicBtn = doc.getElementById('music-btn');
  if (audio && musicBtn) {
    var syncMusic = function () {
      musicBtn.classList.toggle('is-playing', !audio.paused);
    };
    audio.addEventListener('play', syncMusic);
    audio.addEventListener('pause', syncMusic);
    syncMusic();
  }

  var synthBtn = doc.getElementById('synth-btn');
  var chordProg = [
    [293.66, 369.99, 440.0, 523.25],
    [246.94, 329.63, 392.0, 493.88],
    [220.0, 277.18, 329.63, 415.3],
    [261.63, 329.63, 392.0, 493.88]
  ];
  var stepIdx = 0;

  function stopGroove() {
    if (grooveTimer) {
      window.clearInterval(grooveTimer);
      grooveTimer = null;
    }
    if (synthBtn) {
      synthBtn.classList.remove('is-playing');
      synthBtn.setAttribute('aria-pressed', 'false');
      synthBtn.textContent = '♪';
    }
  }

  function startGroove() {
    stopGroove();
    if (!ensureAudio()) return;
    playChord(chordProg[stepIdx % chordProg.length], 0.9);
    stepIdx++;
    grooveTimer = window.setInterval(function () {
      playChord(chordProg[stepIdx % chordProg.length], 0.9);
      stepIdx++;
    }, fastRpm ? 950 : 1300);
    if (synthBtn) {
      synthBtn.classList.add('is-playing');
      synthBtn.setAttribute('aria-pressed', 'true');
      synthBtn.textContent = '❚❚';
    }
  }

  if (synthBtn) {
    synthBtn.addEventListener('click', function () {
      if (grooveTimer) stopGroove();
      else startGroove();
    });
  }

  // invite.js rewrites #music-btn textContent, so RPM lives on a sibling button.
  var rpmBtn = doc.getElementById('rpm-btn');
  if (rpmBtn) {
    rpmBtn.addEventListener('click', function () {
      fastRpm = !fastRpm;
      rpmBtn.setAttribute('aria-pressed', fastRpm ? 'true' : 'false');
      rpmBtn.textContent = fastRpm ? '45 RPM' : '33 RPM';
      doc.documentElement.style.setProperty('--g-spin-dur', fastRpm ? '2.1s' : '3.4s');
      if (audio) audio.playbackRate = fastRpm ? 1.15 : 1;
      if (grooveTimer) startGroove();
    });
  }

  var flipBtn = doc.getElementById('flip-liner');
  var unflipBtn = doc.getElementById('unflip-liner');
  var flipCard = doc.getElementById('liner-flip-card');
  if (flipBtn && unflipBtn && flipCard) {
    var front = flipCard.querySelector('.g-flip-front');
    var back = doc.getElementById('liner-back');
    flipBtn.addEventListener('click', function () {
      if (!front || !back) return;
      front.hidden = true;
      back.hidden = false;
      flipBtn.setAttribute('aria-expanded', 'true');
      unflipBtn.focus();
    });
    unflipBtn.addEventListener('click', function () {
      if (!front || !back) return;
      back.hidden = true;
      front.hidden = false;
      flipBtn.setAttribute('aria-expanded', 'false');
      flipBtn.focus();
    });
  }

  doc.querySelectorAll('[data-ticket]').forEach(function (ticket) {
    var btn = ticket.querySelector('[data-tear-btn]');
    var status = ticket.querySelector('[data-stub-label]');
    if (!btn || !status) return;
    btn.addEventListener('click', function () {
      var torn = ticket.classList.toggle('is-torn');
      btn.setAttribute('aria-pressed', torn ? 'true' : 'false');
      btn.textContent = torn ? 'Satukan tiket' : 'Sobek tiket';
      status.textContent = torn ? 'Siap Hadir' : 'Potongan Utuh';
    });
  });

  doc.querySelectorAll('.g-track').forEach(function (track) {
    var btn = track.querySelector('.g-track-btn');
    var bodyDiv = track.querySelector('.g-track-body');
    var toggleTxt = track.querySelector('.g-track-toggle');
    if (!btn || !bodyDiv) return;
    btn.addEventListener('click', function () {
      var hidden = bodyDiv.toggleAttribute('hidden');
      btn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
      if (toggleTxt) toggleTxt.textContent = hidden ? 'Buka kisah' : 'Tutup kisah';
    });
  });

  var galStage = doc.getElementById('gal-stage');
  var polaroids = galStage ? Array.prototype.slice.call(galStage.querySelectorAll('[data-polaroid]')) : [];
  var deckOffset = 0;

  function renderDeckPositions() {
    polaroids.forEach(function (el, idx) {
      var rel = (idx - deckOffset + polaroids.length) % polaroids.length;
      el.setAttribute('data-stack', rel < 3 ? String(rel) : 'rest');
    });
  }

  if (galStage && polaroids.length) {
    renderDeckPositions();
    doc.querySelectorAll('[data-gal-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.getAttribute('data-gal-mode') || 'grid';
        galStage.setAttribute('data-mode', mode);
        doc.querySelectorAll('[data-gal-mode]').forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
    });

    var shuffleBtn = doc.getElementById('gal-shuffle');
    if (shuffleBtn) {
      shuffleBtn.addEventListener('click', function () {
        deckOffset = (deckOffset + 1) % polaroids.length;
        if (galStage.getAttribute('data-mode') === 'grid') {
          var first = galStage.firstElementChild;
          if (first) galStage.appendChild(first);
        } else {
          renderDeckPositions();
        }
      });
    }

    var filterBtn = doc.getElementById('gal-filter');
    if (filterBtn) {
      filterBtn.addEventListener('click', function () {
        var on = galStage.classList.toggle('is-vintage');
        filterBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
  }

  var lightbox = doc.getElementById('g-lightbox');
  var lbImg = doc.getElementById('g-lightbox-img');
  var lbCap = doc.getElementById('g-lightbox-cap');
  var lbClose = doc.getElementById('g-lightbox-close');
  var lbPrev = doc.getElementById('g-lightbox-prev');
  var lbNext = doc.getElementById('g-lightbox-next');
  var lbButtons = Array.prototype.slice.call(doc.querySelectorAll('[data-lightbox-src]'));
  var lbIndex = 0;
  var lastTrigger = null;

  function showLightboxAt(idx) {
    if (!lightbox || !lbImg || !lbCap || !lbButtons.length) return;
    lbIndex = (idx + lbButtons.length) % lbButtons.length;
    var trigger = lbButtons[lbIndex];
    lbImg.src = trigger.getAttribute('data-lightbox-src') || '';
    var cap = trigger.getAttribute('data-lightbox-cap') || '';
    lbImg.alt = cap;
    lbCap.textContent = cap;
  }

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    if (lastTrigger && lastTrigger.focus) lastTrigger.focus();
  }

  if (lightbox && lbButtons.length) {
    lbButtons.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        lastTrigger = btn;
        showLightboxAt(idx);
        lightbox.hidden = false;
        if (lbClose) lbClose.focus();
      });
    });
    if (lbClose) lbClose.addEventListener('click', closeLightbox);
    doc.querySelectorAll('[data-lightbox-close]').forEach(function (el) {
      el.addEventListener('click', closeLightbox);
    });
    if (lbPrev) lbPrev.addEventListener('click', function () { showLightboxAt(lbIndex - 1); });
    if (lbNext) lbNext.addEventListener('click', function () { showLightboxAt(lbIndex + 1); });
    doc.addEventListener('keydown', function (e) {
      if (lightbox.hidden) return;
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') showLightboxAt(lbIndex - 1);
      else if (e.key === 'ArrowRight') showLightboxAt(lbIndex + 1);
    });
  }

  var demoRsvpForm = doc.getElementById('demo-rsvp-form');
  var demoRsvpResult = doc.getElementById('demo-rsvp-result');
  var demoRsvpSummary = doc.getElementById('demo-rsvp-summary');
  var demoQrBox = doc.getElementById('demo-qr-box');
  var demoRsvpReset = doc.getElementById('demo-rsvp-reset');

  if (demoRsvpForm && demoRsvpResult && demoRsvpSummary) {
    demoRsvpForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var gName = (demoRsvpForm.demo_name && demoRsvpForm.demo_name.value.trim()) || 'Tamu Undangan';
      var att = (demoRsvpForm.demo_att && demoRsvpForm.demo_att.value) || 'yes';
      var pax = (demoRsvpForm.demo_pax && demoRsvpForm.demo_pax.value) || '1';
      if (att === 'yes') {
        demoRsvpSummary.textContent = gName + ' tercatat hadir di lokasi (' + pax + ' orang).';
        if (demoQrBox) demoQrBox.hidden = false;
      } else if (att === 'virtual') {
        demoRsvpSummary.textContent = gName + ' tercatat mengikuti acara secara virtual.';
        if (demoQrBox) demoQrBox.hidden = true;
      } else {
        demoRsvpSummary.textContent = 'Terima kasih ' + gName + ', konfirmasi berhalangan hadir sudah tercatat.';
        if (demoQrBox) demoQrBox.hidden = true;
      }
      demoRsvpForm.hidden = true;
      demoRsvpResult.hidden = false;
      if (demoRsvpReset) demoRsvpReset.focus();
    });
    if (demoRsvpReset) {
      demoRsvpReset.addEventListener('click', function () {
        demoRsvpResult.hidden = true;
        demoRsvpForm.hidden = false;
      });
    }
  }

  var demoWishForm = doc.getElementById('demo-wish-form');
  var wishesWall = doc.getElementById('wishes-wall');
  var demoWishStatus = doc.getElementById('demo-wish-status');
  if (demoWishForm && wishesWall) {
    demoWishForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var sender = (demoWishForm.demo_wish_name && demoWishForm.demo_wish_name.value.trim()) || '';
      var msg = (demoWishForm.demo_wish_msg && demoWishForm.demo_wish_msg.value.trim()) || '';
      var stamp = (demoWishForm.demo_stamp && demoWishForm.demo_stamp.value) || 'LP 70';
      if (!sender || msg.length < 2) return;

      var emptyEl = doc.getElementById('wishes-empty');
      if (emptyEl) emptyEl.remove();

      var card = doc.createElement('article');
      card.className = 'g-wish';
      var head = doc.createElement('div');
      head.className = 'g-wish-head';
      var strong = doc.createElement('strong');
      strong.textContent = sender;
      var badge = doc.createElement('span');
      badge.className = 'g-wish-stamp';
      badge.textContent = stamp;
      head.appendChild(strong);
      head.appendChild(badge);
      var p = doc.createElement('p');
      p.className = 'pre';
      p.textContent = msg;
      card.appendChild(head);
      card.appendChild(p);
      wishesWall.insertBefore(card, wishesWall.firstChild);

      demoWishForm.reset();
      if (demoWishStatus) demoWishStatus.textContent = 'Kartu ucapan ditempelkan ke papan pratinjau.';
    });
  }
})();
