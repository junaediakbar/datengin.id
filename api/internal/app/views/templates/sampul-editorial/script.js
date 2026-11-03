// Sampul Editorial: masthead kinetik, reveal bertahap, pita yang bisa dijeda,
// dan pemindahan fokus setelah sampul dibuka. Semua langkah melewati elemen
// yang tidak ada supaya template tetap aman saat runtime tidak merender bagian.
(function () {
  var doc = document, body = doc.body;
  if (!body) return;
  body.classList.add('ed-js');

  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // Masthead dipecah per kata dan huruf: tiap huruf masuk satu per satu, dan
  // ukuran font dikecilkan sampai kata terpanjang muat, supaya satu kata tidak
  // pernah terpotong di tengah jalan. Teks asli tetap utuh saat gerak dikurangi
  // atau JS tidak berjalan.
  var mast = doc.querySelector('.mast');
  if (mast && !reduce) {
    var words = (mast.textContent || '').trim().split(/\s+/);
    var frag = doc.createDocumentFragment(), index = 0, wi, ci, wordEl, glyph;
    for (wi = 0; wi < words.length; wi++) {
      if (!words[wi]) continue;
      wordEl = doc.createElement('span');
      wordEl.className = 'word';
      for (ci = 0; ci < words[wi].length; ci++) {
        glyph = doc.createElement('span');
        glyph.className = 'glyph';
        glyph.textContent = words[wi].charAt(ci);
        glyph.style.setProperty('--i', String(index++));
        wordEl.appendChild(glyph);
      }
      frag.appendChild(wordEl);
    }
    if (index) {
      mast.textContent = '';
      mast.appendChild(frag);
      mast.classList.add('is-split');
      fitMast();
      var fitTimer;
      window.addEventListener('resize', function () {
        window.clearTimeout(fitTimer);
        fitTimer = window.setTimeout(fitMast, 150);
      });
    }
  }

  function fitMast() {
    mast.style.fontSize = '';
    var size = parseFloat(window.getComputedStyle(mast).fontSize) || 0;
    var guard = 0;
    while (size > 26 && mast.scrollWidth > mast.clientWidth + 1 && guard < 60) {
      size -= 2;
      mast.style.fontSize = size + 'px';
      guard++;
    }
  }

  var reveals = doc.querySelectorAll('[data-reveal]');
  function show(el) { el.classList.add('is-in'); }

  if (reduce || !('IntersectionObserver' in window)) {
    Array.prototype.forEach.call(reveals, show);
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { show(entry.target); io.unobserve(entry.target); }
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -6% 0px' });
    Array.prototype.forEach.call(reveals, function (el) { io.observe(el); });
  }

  // Pita berjalan terus, jadi butuh kontrol jeda yang jelas (termasuk keyboard).
  var toggle = doc.getElementById('ribbon-toggle');
  if (toggle && !reduce) {
    toggle.addEventListener('click', function () {
      var paused = body.classList.toggle('is-paused');
      toggle.setAttribute('aria-pressed', paused ? 'true' : 'false');
      toggle.setAttribute('aria-label', paused ? 'Lanjutkan gerak pita' : 'Jeda gerak pita');
      var ico = toggle.querySelector('.tg-ico');
      if (ico) ico.textContent = paused ? '>' : 'II';
    });
  }

  // Setelah sampul disembunyikan runtime, fokus pindah ke judul bagian pertama
  // supaya pengguna keyboard tidak kehilangan posisi.
  var open = doc.getElementById('open');
  if (open) {
    open.addEventListener('click', function () {
      window.setTimeout(function () {
        var target = doc.querySelector('.ed-main h2') || doc.querySelector('.ed-main');
        if (!target) return;
        target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }, 80);
    });
  }
})();
