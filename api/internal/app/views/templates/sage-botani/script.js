// Sage Botani motion: sway dan kelopak hidup di CSS. File ini hanya menambah reveal saat
// section masuk, parallax ringan untuk lapisan daun, dan tombol jeda gerak.
(function () {
  var body = document.body;
  var root = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  root.classList.add('js-motion');

  var items = [].slice.call(document.querySelectorAll('.reveal,.anim'));
  var layers = [].slice.call(document.querySelectorAll('[data-drift]'));
  var stillBtn = document.getElementById('still-btn');
  var still = false;
  try { still = window.localStorage.getItem('sage-botani-still') === '1'; } catch (e) {}

  function revealAll() {
    items.forEach(function (el) { el.classList.add('is-in'); });
  }

  function drift() {
    if (still || reduce.matches) return;
    var mid = window.innerHeight / 2;
    for (var i = 0; i < layers.length; i++) {
      var el = layers[i];
      var box = el.getBoundingClientRect();
      if (box.bottom < -160 || box.top > window.innerHeight + 160) continue;
      var speed = parseFloat(el.getAttribute('data-drift')) || 0.2;
      var offset = ((box.top + box.height / 2 - mid) / window.innerHeight) * speed * 70;
      el.style.setProperty('--drift-y', offset.toFixed(2) + 'px');
    }
  }

  var frame = 0;
  function queueDrift() {
    if (frame || still || reduce.matches) return;
    frame = window.requestAnimationFrame(function () { frame = 0; drift(); });
  }

  function applyMotion() {
    var quiet = still || reduce.matches;
    body.classList.toggle('is-still', quiet);
    if (stillBtn) {
      // Saat sistem meminta gerak minim, semua animasi sudah berhenti sendiri.
      stillBtn.hidden = reduce.matches;
      stillBtn.setAttribute('aria-pressed', quiet ? 'true' : 'false');
      stillBtn.textContent = still ? 'Mulai gerak' : 'Jeda gerak';
    }
    if (reduce.matches) revealAll();
    if (!quiet) queueDrift();
  }

  if (stillBtn) {
    stillBtn.addEventListener('click', function () {
      still = !still;
      try { window.localStorage.setItem('sage-botani-still', still ? '1' : '0'); } catch (e) {}
      applyMotion();
    });
  }
  if (reduce.addEventListener) reduce.addEventListener('change', applyMotion);
  else if (reduce.addListener) reduce.addListener(applyMotion);

  if (reduce.matches || !('IntersectionObserver' in window)) {
    revealAll();
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });
    items.forEach(function (el) { io.observe(el); });
  }

  window.addEventListener('scroll', queueDrift, { passive: true });
  window.addEventListener('resize', queueDrift, { passive: true });
  applyMotion();

  var openBtn = document.getElementById('open');
  var page = document.getElementById('main');
  if (openBtn && page) {
    openBtn.addEventListener('click', function () {
      window.setTimeout(function () { page.focus({ preventScroll: true }); }, 80);
    });
  }
})();
