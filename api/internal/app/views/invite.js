// Shared invitation runtime: cover, countdown, music, copy buttons and the
// RSVP/wish/gift/report forms. Every template, built-in or custom, may include
// the same element ids; the script skips anything the page does not render.
(function () {
  var b = document.body, slug = b.dataset.slug, token = b.dataset.token;
  var music = document.getElementById('music'), mbtn = document.getElementById('music-btn');
  var cover = document.getElementById('cover'), openBtn = document.getElementById('open');
  if (openBtn && cover) {
    openBtn.onclick = function () {
      cover.classList.add('hide');
      if (music) { music.play().catch(function () {}); }
    };
  }
  if (mbtn) {
    mbtn.onclick = function () {
      if (!music) return;
      if (music.paused) {
        music.play();
        mbtn.textContent = '♪';
        mbtn.setAttribute('aria-label', 'Matikan musik');
      } else {
        music.pause();
        mbtn.textContent = '✕';
        mbtn.setAttribute('aria-label', 'Putar musik');
      }
    };
  }
  var start = b.dataset.start && new Date(b.dataset.start);
  var cdD = document.getElementById('cd-d'), cdH = document.getElementById('cd-h'), cdM = document.getElementById('cd-m');
  function tick() {
    if (!start || !cdD) return;
    var s = Math.max(0, (start - new Date()) / 1000);
    cdD.textContent = Math.floor(s / 86400);
    cdH.textContent = Math.floor(s % 86400 / 3600);
    cdM.textContent = Math.floor(s % 3600 / 60);
  }
  if (start) { tick(); setInterval(tick, 30000); }
  document.querySelectorAll('.copy').forEach(function (el) {
    el.onclick = function () {
      navigator.clipboard && navigator.clipboard.writeText(el.dataset.v).then(function () { el.textContent = 'Tersalin'; });
    };
  });

  function send(url, body, form, done) {
    var btn = form.querySelector('button[type=submit]'), msg = form.querySelector('.msg');
    btn.disabled = true; msg.textContent = 'Mengirim...';
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) })
      .then(function (r) { if (r.status === 204) return {}; return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Gagal'); return j; }); })
      .then(done).catch(function (e) { msg.textContent = e.message; btn.disabled = false; });
  }
  var rf = document.getElementById('rsvp-form');
  if (rf) {
    var attFields = document.getElementById('att-fields');
    var sync = function () { if (attFields) attFields.style.display = rf.att.value === 'yes' ? '' : 'none'; };
    rf.querySelectorAll('[name=att]').forEach(function (r) { r.onchange = sync; }); sync();
    rf.onsubmit = function (e) {
      e.preventDefault();
      var ids = [].map.call(rf.querySelectorAll('[name=session]:checked'), function (x) { return x.value; });
      var body = { attending: rf.att.value !== 'no', virtual: rf.att.value === 'virtual', pax: +rf.pax.value, session_ids: ids };
      if (token) { send('/v1/invite/' + token + '/rsvp', body, rf, function () { location.reload(); }); }
      else {
        body.name = rf.name.value; body.phone = rf.phone.value; body.website = rf.website.value;
        send('/v1/u/' + slug + '/rsvp', body, rf, function (j) { if (j.token) { location.href = '/u/' + slug + '?t=' + j.token + '#rsvp'; } });
      }
    };
  }
  var wf = document.getElementById('wish-form');
  if (wf) {
    wf.onsubmit = function (e) {
      e.preventDefault();
      var body = { message: wf.message.value };
      var url = token ? '/v1/invite/' + token + '/wish' : '/v1/u/' + slug + '/wish';
      if (!token) { body.name = wf.name.value; body.website = wf.website.value; }
      send(url, body, wf, function () { wf.querySelector('.msg').textContent = 'Terima kasih, ucapan Anda terkirim.'; wf.reset(); wf.querySelector('button').disabled = false; });
    };
  }
  var gf = document.getElementById('gift-form');
  if (gf) {
    gf.onsubmit = function (e) {
      e.preventDefault();
      var amt = gf.amount.value.replace(/\D/g, '');
      send('/v1/invite/' + token + '/gift', { method: gf.method.value, amount: amt ? +amt : null, note: gf.note.value }, gf, function () { gf.querySelector('.msg').textContent = 'Terima kasih, konfirmasi terkirim.'; });
    };
  }
  var rep = document.getElementById('report');
  if (rep) {
    rep.onclick = function (e) {
      e.preventDefault();
      var reason = prompt('Apa yang ingin Anda laporkan dari undangan ini?');
      if (!reason) return;
      fetch('/v1/u/' + slug + '/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: reason }) })
        .then(function (r) { alert(r.ok ? 'Terima kasih, laporan Anda kami tinjau.' : 'Laporan gagal dikirim.'); });
    };
  }
})();
