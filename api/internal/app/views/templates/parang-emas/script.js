// Parang Emas interactive layer. Shared invitation actions (cover hide, countdown,
// live RSVP/wish/gift API calls) stay in invite.js; this script adds motion, audio,
// gallery controls, navigation state, and preview-mode simulators.
(function () {
  var doc = document;
  var body = doc.body;
  if (!body) return;

  doc.documentElement.classList.add('pe-js');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var cover = doc.getElementById('cover');
  var openBtn = doc.getElementById('open');
  var reopenBtn = doc.getElementById('reopen-cover');
  var mainEl = doc.getElementById('undangan');
  var revealEls = Array.prototype.slice.call(doc.querySelectorAll('[data-reveal]'));

  function showAllReveals() {
    revealEls.forEach(function (el) { el.classList.add('is-in'); });
  }

  window.addEventListener('error', showAllReveals);

  var revealStarted = false;
  function initReveals() {
    if (revealStarted) return;
    revealStarted = true;
    if (reduce || !('IntersectionObserver' in window)) {
      showAllReveals();
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });
    revealEls.forEach(function (el) { io.observe(el); });
  }

  if (cover && openBtn && !cover.classList.contains('hide')) {
    body.classList.add('pe-locked');
    openBtn.addEventListener('click', function () {
      body.classList.remove('pe-locked');
      if (!doc.getElementById('music')) {
        playBonangPhrase([349.23, 440.0, 523.25]);
      }
      window.setTimeout(function () {
        initReveals();
        if (mainEl) mainEl.focus({ preventScroll: true });
      }, 90);
    });
  } else {
    initReveals();
  }

  if (cover && reopenBtn) {
    reopenBtn.addEventListener('click', function () {
      cover.classList.remove('hide');
      body.classList.add('pe-locked');
      if (openBtn) openBtn.focus();
    });
  }

  // Pause toggle required whenever ambient motion runs past 5 seconds.
  var motionBtn = doc.getElementById('motion-toggle');
  if (motionBtn) {
    motionBtn.addEventListener('click', function () {
      var paused = body.classList.toggle('is-motion-paused');
      motionBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      motionBtn.textContent = paused ? 'Lanjut gerak' : 'Jeda gerak';
    });
  }

  // Synthesize gentle Javanese bonang/gender bell tones when no MP3 is uploaded.
  var audioCtx = null;
  var gamelanTimer = null;
  var usePelog = false;
  var scales = {
    slendro: [261.63, 301.4, 348.8, 401.2, 463.8, 523.25],
    pelog: [261.63, 281.0, 349.23, 392.0, 422.5, 523.25]
  };
  var noteStep = 0;

  function ensureAudio() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function strikeBonang(freq, delaySec, durationSec) {
    var ctx = ensureAudio();
    if (!ctx) return;
    var startAt = ctx.currentTime + (delaySec || 0);
    var dur = durationSec || 1.25;

    var fund = ctx.createOscillator();
    var overtone = ctx.createOscillator();
    var env = ctx.createGain();
    var overEnv = ctx.createGain();

    fund.type = 'sine';
    fund.frequency.setValueAtTime(freq, startAt);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2.76, startAt);

    env.gain.setValueAtTime(0.0008, startAt);
    env.gain.exponentialRampToValueAtTime(0.042, startAt + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0008, startAt + dur);

    overEnv.gain.setValueAtTime(0.0005, startAt);
    overEnv.gain.exponentialRampToValueAtTime(0.012, startAt + 0.015);
    overEnv.gain.exponentialRampToValueAtTime(0.0005, startAt + dur * 0.45);

    fund.connect(env);
    overtone.connect(overEnv);
    env.connect(ctx.destination);
    overEnv.connect(ctx.destination);

    fund.start(startAt);
    overtone.start(startAt);
    fund.stop(startAt + dur + 0.03);
    overtone.stop(startAt + dur + 0.03);
  }

  function playBonangPhrase(freqs) {
    freqs.forEach(function (f, idx) {
      strikeBonang(f, idx * 0.18, 1.35);
    });
  }

  var coverChimeBtn = doc.getElementById('cover-chime');
  var coverArch = doc.querySelector('.pe-kayon-arch');
  if (coverChimeBtn) {
    coverChimeBtn.addEventListener('click', function () {
      var active = coverChimeBtn.getAttribute('aria-pressed') === 'true';
      var nextState = !active;
      coverChimeBtn.setAttribute('aria-pressed', nextState ? 'true' : 'false');
      coverChimeBtn.textContent = nextState ? 'Bunyikan Lagi Gending' : 'Bunyikan Gending Pembuka';
      if (coverArch) coverArch.classList.toggle('is-glowing', nextState);
      var pool = usePelog ? scales.pelog : scales.slendro;
      playBonangPhrase([pool[0], pool[2], pool[4], pool[5]]);
    });
  }

  var musicEl = doc.getElementById('music');
  var musicBtn = doc.getElementById('music-btn');
  if (musicEl && musicBtn) {
    var syncMusicState = function () {
      musicBtn.classList.toggle('is-playing', !musicEl.paused);
    };
    musicEl.addEventListener('play', syncMusicState);
    musicEl.addEventListener('pause', syncMusicState);
    syncMusicState();
  }

  var gamelanBtn = doc.getElementById('gamelan-btn');
  var larasBtn = doc.getElementById('laras-btn');
  var pattern = [0, 2, 4, 3, 2, 5, 4, 1];

  function stopGamelan() {
    if (gamelanTimer) {
      window.clearInterval(gamelanTimer);
      gamelanTimer = null;
    }
    if (gamelanBtn) {
      gamelanBtn.classList.remove('is-playing');
      gamelanBtn.setAttribute('aria-pressed', 'false');
      gamelanBtn.textContent = '♪';
    }
  }

  function stepGamelan() {
    var pool = usePelog ? scales.pelog : scales.slendro;
    var pitch = pool[pattern[noteStep % pattern.length] % pool.length];
    strikeBonang(pitch, 0, 1.45);
    if (noteStep % 4 === 0) {
      strikeBonang(pool[0] * 0.5, 0.02, 2.1);
    }
    noteStep++;
  }

  function startGamelan() {
    stopGamelan();
    if (!ensureAudio()) return;
    stepGamelan();
    gamelanTimer = window.setInterval(stepGamelan, 1150);
    if (gamelanBtn) {
      gamelanBtn.classList.add('is-playing');
      gamelanBtn.setAttribute('aria-pressed', 'true');
      gamelanBtn.textContent = '❚❚';
    }
  }

  if (gamelanBtn) {
    gamelanBtn.addEventListener('click', function () {
      if (gamelanTimer) stopGamelan();
      else startGamelan();
    });
  }

  if (larasBtn) {
    larasBtn.addEventListener('click', function () {
      usePelog = !usePelog;
      larasBtn.setAttribute('aria-pressed', usePelog ? 'true' : 'false');
      larasBtn.textContent = usePelog ? 'Pelog' : 'Slendro';
      larasBtn.setAttribute('aria-label', usePelog ? 'Ganti tangga nada gamelan ke Slendro' : 'Ganti tangga nada gamelan ke Pelog');
      var pool = usePelog ? scales.pelog : scales.slendro;
      playBonangPhrase([pool[0], pool[2], pool[3]]);
    });
  }

  // Kayon two-sided philosophy card.
  var kayonFront = doc.getElementById('kayon-front');
  var kayonBack = doc.getElementById('kayon-back');
  var kayonOpen = doc.getElementById('kayon-open');
  var kayonClose = doc.getElementById('kayon-close');
  if (kayonFront && kayonBack && kayonOpen && kayonClose) {
    kayonOpen.addEventListener('click', function () {
      kayonFront.hidden = true;
      kayonBack.hidden = false;
      kayonOpen.setAttribute('aria-expanded', 'true');
      kayonClose.focus();
    });
    kayonClose.addEventListener('click', function () {
      kayonBack.hidden = true;
      kayonFront.hidden = false;
      kayonOpen.setAttribute('aria-expanded', 'false');
      kayonOpen.focus();
    });
  }

  // Session filter pills and per-session attendance bookmark.
  var filterBtns = doc.querySelectorAll('[data-session-filter]');
  var sessionCards = doc.querySelectorAll('[data-session-item]');
  if (filterBtns.length && sessionCards.length) {
    filterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-session-filter') || 'all';
        filterBtns.forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        sessionCards.forEach(function (card) {
          var key = card.getAttribute('data-session-item');
          card.hidden = !(target === 'all' || key === target);
        });
      });
    });
  }

  sessionCards.forEach(function (card) {
    var planBtn = card.querySelector('[data-plan-btn]');
    var planLabel = card.querySelector('[data-plan-label]');
    if (!planBtn || !planLabel) return;
    planBtn.addEventListener('click', function () {
      var planned = card.classList.toggle('is-planned');
      planBtn.setAttribute('aria-pressed', planned ? 'true' : 'false');
      planBtn.textContent = planned ? 'Ditandai' : 'Tandai hadir';
      planLabel.textContent = planned ? 'Tersimpan di rencana kehadiran Anda' : 'Belum ditandai di agenda Anda';
    });
  });

  // Story chapter accordion.
  doc.querySelectorAll('.pe-chapter').forEach(function (chap) {
    var btn = chap.querySelector('.pe-chapter-btn');
    var bodyDiv = chap.querySelector('.pe-chapter-body');
    var toggleSpan = chap.querySelector('.pe-chapter-toggle');
    if (!btn || !bodyDiv) return;
    btn.addEventListener('click', function () {
      var collapsed = bodyDiv.toggleAttribute('hidden');
      btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      if (toggleSpan) toggleSpan.textContent = collapsed ? 'Buka' : 'Lipat';
    });
  });

  // Gallery layout switcher, warm sogan filter, and accessible lightbox.
  var galEl = doc.getElementById('pe-gallery');
  if (galEl) {
    var viewBtns = doc.querySelectorAll('[data-gal-view]');
    viewBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.getAttribute('data-gal-view') || 'carousel';
        galEl.setAttribute('data-view', mode);
        viewBtns.forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
    });

    var toneBtn = doc.getElementById('sogan-tone-btn');
    if (toneBtn) {
      toneBtn.addEventListener('click', function () {
        var sogan = galEl.classList.toggle('is-sogan');
        toneBtn.setAttribute('aria-pressed', sogan ? 'true' : 'false');
      });
    }
  }

  var lb = doc.getElementById('pe-lightbox');
  var lbImg = doc.getElementById('pe-lb-img');
  var lbCap = doc.getElementById('pe-lb-caption');
  var lbCount = doc.getElementById('pe-lb-counter');
  var lbClose = doc.getElementById('pe-lb-close');
  var lbPrev = doc.getElementById('pe-lb-prev');
  var lbNext = doc.getElementById('pe-lb-next');
  var lbTriggers = Array.prototype.slice.call(doc.querySelectorAll('[data-lb-src]'));
  var lbIdx = 0;
  var lbOrigin = null;

  function renderLightbox(index) {
    if (!lb || !lbImg || !lbCap || !lbTriggers.length) return;
    lbIdx = (index + lbTriggers.length) % lbTriggers.length;
    var item = lbTriggers[lbIdx];
    var src = item.getAttribute('data-lb-src') || '';
    var cap = item.getAttribute('data-lb-cap') || '';
    lbImg.src = src;
    lbImg.alt = cap;
    lbCap.textContent = cap;
    if (lbCount) lbCount.textContent = (lbIdx + 1) + ' / ' + lbTriggers.length;
  }

  function closeLightbox() {
    if (!lb || lb.hidden) return;
    lb.hidden = true;
    if (lbOrigin && lbOrigin.focus) lbOrigin.focus();
  }

  if (lb && lbTriggers.length) {
    lbTriggers.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        lbOrigin = btn;
        renderLightbox(idx);
        lb.hidden = false;
        if (lbClose) lbClose.focus();
      });
    });
    if (lbClose) lbClose.addEventListener('click', closeLightbox);
    doc.querySelectorAll('[data-lb-close]').forEach(function (el) {
      el.addEventListener('click', closeLightbox);
    });
    if (lbPrev) lbPrev.addEventListener('click', function () { renderLightbox(lbIdx - 1); });
    if (lbNext) lbNext.addEventListener('click', function () { renderLightbox(lbIdx + 1); });
    doc.addEventListener('keydown', function (e) {
      if (lb.hidden) return;
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') renderLightbox(lbIdx - 1);
      else if (e.key === 'ArrowRight') renderLightbox(lbIdx + 1);
    });
  }

  // Collapsible digital gift drawer and copy button label reset.
  var giftBtn = doc.getElementById('gift-drawer-btn');
  var giftDrawer = doc.getElementById('gift-drawer');
  if (giftBtn && giftDrawer) {
    giftBtn.addEventListener('click', function () {
      var nowHidden = giftDrawer.toggleAttribute('hidden');
      giftBtn.setAttribute('aria-expanded', nowHidden ? 'false' : 'true');
      giftBtn.textContent = nowHidden ? 'Tampilkan Rincian Amplop Digital' : 'Sembunyikan Rincian Amplop Digital';
    });
  }

  doc.querySelectorAll('.copy').forEach(function (btn) {
    var initialLabel = btn.textContent || 'Salin Nomor Rekening';
    btn.addEventListener('click', function () {
      window.setTimeout(function () {
        btn.textContent = initialLabel;
      }, 2200);
    });
  });

  // Preview-mode RSVP and wish simulators (active only on /demo/:tid).
  var demoRsvpForm = doc.getElementById('demo-rsvp-form');
  var demoRsvpPass = doc.getElementById('demo-rsvp-pass');
  var demoRsvpText = doc.getElementById('demo-rsvp-text');
  var demoQrWrap = doc.getElementById('demo-qr-wrap');
  var demoRsvpEdit = doc.getElementById('demo-rsvp-edit');

  if (demoRsvpForm && demoRsvpPass && demoRsvpText) {
    demoRsvpForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var guestName = (demoRsvpForm.demo_name && demoRsvpForm.demo_name.value.trim()) || 'Tamu Undangan';
      var att = (demoRsvpForm.demo_att && demoRsvpForm.demo_att.value) || 'yes';
      var pax = (demoRsvpForm.demo_pax && demoRsvpForm.demo_pax.value) || '1';
      if (att === 'yes') {
        demoRsvpText.textContent = guestName + ' tercatat hadir di Pendopo (' + pax + ' orang).';
        if (demoQrWrap) demoQrWrap.hidden = false;
      } else if (att === 'virtual') {
        demoRsvpText.textContent = guestName + ' tercatat mengikuti rangkaian acara secara virtual.';
        if (demoQrWrap) demoQrWrap.hidden = true;
      } else {
        demoRsvpText.textContent = 'Terima kasih ' + guestName + ', konfirmasi berhalangan hadir telah tercatat.';
        if (demoQrWrap) demoQrWrap.hidden = true;
      }
      demoRsvpForm.hidden = true;
      demoRsvpPass.hidden = false;
      if (demoRsvpEdit) demoRsvpEdit.focus();
    });

    if (demoRsvpEdit) {
      demoRsvpEdit.addEventListener('click', function () {
        demoRsvpPass.hidden = true;
        demoRsvpForm.hidden = false;
      });
    }
  }

  var demoWishForm = doc.getElementById('demo-wish-form');
  var wishesWall = doc.getElementById('wishes-wall');
  var demoWishFeedback = doc.getElementById('demo-wish-feedback');
  if (demoWishForm && wishesWall) {
    demoWishForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var sender = (demoWishForm.demo_wish_name && demoWishForm.demo_wish_name.value.trim()) || '';
      var msg = (demoWishForm.demo_wish_msg && demoWishForm.demo_wish_msg.value.trim()) || '';
      var seal = (demoWishForm.demo_seal && demoWishForm.demo_seal.value) || 'Rahayu';
      if (!sender || msg.length < 2) return;

      var emptyMsg = doc.getElementById('wishes-empty');
      if (emptyMsg) emptyMsg.remove();

      var item = doc.createElement('article');
      item.className = 'pe-wish-item';
      var top = doc.createElement('div');
      top.className = 'pe-wish-top';
      var author = doc.createElement('strong');
      author.className = 'pe-wish-author';
      author.textContent = sender;
      var badge = doc.createElement('span');
      badge.className = 'pe-wish-seal';
      badge.textContent = 'Segel ' + seal;
      top.appendChild(author);
      top.appendChild(badge);

      var bodyP = doc.createElement('p');
      bodyP.className = 'pe-wish-body pre';
      bodyP.textContent = msg;

      item.appendChild(top);
      item.appendChild(bodyP);
      wishesWall.insertBefore(item, wishesWall.firstChild);

      demoWishForm.reset();
      if (demoWishFeedback) {
        demoWishFeedback.textContent = 'Doa contoh berhasil disematkan pada lembar pratinjau.';
      }
    });
  }

  // Scroll-spy keeps the thumb-zone dock synced with the visible section.
  var dockLinks = Array.prototype.slice.call(doc.querySelectorAll('[data-dock-link]'));
  var navSecs = Array.prototype.slice.call(doc.querySelectorAll('[data-nav-sec]'));
  if (dockLinks.length && navSecs.length && 'IntersectionObserver' in window) {
    var setCurrentDock = function (id) {
      dockLinks.forEach(function (link) {
        var match = link.getAttribute('data-dock-link') === id;
        link.classList.toggle('is-current', match);
        if (match) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    };
    setCurrentDock(navSecs[0].id);

    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          setCurrentDock(entry.target.id);
        }
      });
    }, { rootMargin: '-28% 0px -55% 0px', threshold: 0 });

    navSecs.forEach(function (sec) { spy.observe(sec); });
  }
})();
