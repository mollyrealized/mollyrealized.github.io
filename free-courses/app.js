(function () {
  // sidebar toggles
  document.querySelectorAll('.nav-toggle').forEach(function (b) {
    b.addEventListener('click', function () {
      var li = b.closest('.nav-item');
      var open = li.classList.toggle('open');
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });
  var active = document.querySelector('.nav-item.active');
  if (active) active.scrollIntoView({ block: 'center' });

  // mobile menu
  var menu = document.getElementById('menuBtn'), scrim = document.getElementById('scrim');
  function setNav(open) {
    document.body.classList.toggle('nav-open', open);
    scrim.hidden = !open;
    menu.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  menu.addEventListener('click', function () { setNav(!document.body.classList.contains('nav-open')); });
  scrim.addEventListener('click', function () { setNav(false); });
  document.querySelectorAll('.sidebar a').forEach(function (a) { a.addEventListener('click', function () { setNav(false); }); });

  // outline highlighting
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.toc a'));
  var subLinks = Array.prototype.slice.call(document.querySelectorAll('.nav-item.active .nav-sub a'));
  var heads = tocLinks.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); }).filter(Boolean);
  if (!heads.length) {
    heads = subLinks.map(function (a) { return document.getElementById(a.getAttribute('href').split('#')[1]); }).filter(Boolean);
  }
  function mark() {
    var cur = null;
    heads.forEach(function (h) { if (h.getBoundingClientRect().top < 120) cur = h.id; });
    tocLinks.forEach(function (a) { a.classList.toggle('cur', a.getAttribute('href') === '#' + cur); });
    subLinks.forEach(function (a) { a.classList.toggle('cur', a.getAttribute('href').split('#')[1] === cur); });
  }
  if (heads.length) { window.addEventListener('scroll', mark, { passive: true }); mark(); }

  // search
  var q = document.getElementById('q'), box = document.getElementById('results');
  var data = window.COURSES || [];
  var norm = function (s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
  var hay = data.map(function (r) { return norm(r[0] + ' ' + r[1] + ' ' + r[2]); });
  var sel = -1;
  function escH(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function hl(text, terms) {
    var out = escH(text);
    terms.forEach(function (t) {
      if (!t) return;
      var re = new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  function run() {
    var v = norm(q.value.trim());
    if (!v) { box.hidden = true; box.innerHTML = ''; return; }
    var terms = v.split(/\s+/);
    var hits = [];
    for (var i = 0; i < data.length && hits.length < 60; i++) {
      if (terms.every(function (t) { return hay[i].indexOf(t) !== -1; })) hits.push(i);
    }
    hits.sort(function (a, b) {
      var ta = norm(data[a][0]).indexOf(terms[0]) === -1 ? 1 : 0, tb = norm(data[b][0]).indexOf(terms[0]) === -1 ? 1 : 0;
      return ta - tb;
    });
    sel = -1;
    box.innerHTML = hits.length ? hits.map(function (i) {
      var r = data[i];
      return '<a href="' + escH(r[4]) + '" target="_blank" rel="noopener" role="option">' + hl(r[0], terms) +
        '<small>' + escH(r[5]) + ' · ' + escH(r[1]) + (r[2] ? ' › ' + escH(r[2]) : '') + '</small></a>';
    }).join('') : '<div class="empty">No courses match.</div>';
    box.hidden = false;
  }
  q.addEventListener('input', run);
  q.addEventListener('focus', run);
  q.addEventListener('keydown', function (e) {
    var items = box.querySelectorAll('a');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach(function (a, k) { a.classList.toggle('sel', k === sel); });
      items[sel].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && items.length) {
      (items[sel >= 0 ? sel : 0]).click();
    } else if (e.key === 'Escape') { box.hidden = true; q.blur(); }
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.search')) box.hidden = true; });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); q.select(); }
    else if (e.key === '/' && document.activeElement !== q) { e.preventDefault(); q.focus(); }
  });
})();
