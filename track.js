/* 홈페이지 방문 기록 (TapeVault 자체 분석 — 관리자 대시보드 "방문 분석" 탭에서 본다).
 * 무엇을: 본 페이지·섹션, 머문 시간, 스크롤, 주요 버튼(다운로드·구매·가입) 클릭, 유입 경로(광고 gclid·utm, 검색 사이트).
 * 무엇을 안 하나: 쿠키를 만들지 않고, IP·이메일·입력값을 보내지 않는다. 방문자 번호는 이 브라우저에 만든 무작위 값.
 * 동의: Google 태그와 같은 규칙(consent.js) — 쿠키 설정에서 거부했으면 보내지 않고, 유럽 시간대는 동의한 경우에만 보낸다.
 * 보내는 곳: Worker POST /t (navigator.sendBeacon, 본문 text/plain JSON). */
(function () {
  var URL_T = 'https://support-mail.daniel-sanam.workers.dev/t';
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function rid() {
    var a = new Uint8Array(12);
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < a.length; i++) a[i] = Math.random() * 256; }
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function needsConsent() {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      if (!tz) return true;
      return /^(Europe\/|Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|Arctic\/)/.test(tz);
    } catch (e) { return true; }
  }
  function allowed() {
    var c = ls('tv-consent');
    if (c === 'denied') return false;
    if (c === 'granted') return true;
    return !needsConsent();
  }

  // 유입 정보: 이번 방문(세션)의 첫 페이지에서 정해 두고, 다음 페이지에도 같이 보낸다.
  // 주소에 광고·캠페인 표시(gclid, utm_…)가 있으면 그것이 새 유입이므로 덮어쓴다.
  var src, q = new URLSearchParams(location.search);
  var tagged = !!(q.get('gclid') || q.get('gbraid') || q.get('wbraid') || q.get('utm_source') || q.get('utm_medium') || q.get('utm_campaign'));
  try { src = tagged ? null : JSON.parse(ss('tv-src') || 'null'); } catch (e) { src = null; }
  if (!src) {
    var ref = '';
    try { var h = new URL(document.referrer).hostname; if (h && !/(^|\.)tapevault\.net$|^localhost$/.test(h)) ref = h; } catch (e) {}
    var um = (q.get('utm_medium') || '').toLowerCase();
    src = {
      r: ref, us: q.get('utm_source') || '', um: q.get('utm_medium') || '', uc: q.get('utm_campaign') || '',
      ad: !!(q.get('gclid') || q.get('gbraid') || q.get('wbraid') || /^(cpc|ppc|paid|paidsearch|paid_search|display|cpm)$/.test(um)),
    };
    ss('tv-src', JSON.stringify(src));
  }

  function ids() {
    var v = ls('tv-vid'); if (!v) { v = rid(); ls('tv-vid', v); }
    var s = ss('tv-sid'); if (!s) { s = rid(); ss('tv-sid', s); }
    return { v: v, s: s };
  }
  function send(kind, extra) {
    if (!allowed()) return;
    var id = ids(), e = {
      k: kind, v: id.v, s: id.s, p: location.pathname + (extra && extra.hash ? extra.hash : ''),
      r: src.r, us: src.us, um: src.um, uc: src.uc, ad: src.ad,
      l: (document.documentElement.lang || '').slice(0, 5), d: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
    };
    if (extra) for (var k in extra) if (k !== 'hash') e[k] = extra[k];
    var body = JSON.stringify(e);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(URL_T, new Blob([body], { type: 'text/plain' }))) return;
    } catch (err) {}
    try { fetch(URL_T, { method: 'POST', body: body, keepalive: true, mode: 'cors', credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }); } catch (err) {}
  }

  // ── 페이지 보기 (동의를 나중에 하면 그때 보낸다) ──
  var viewed = false;
  function view() { if (!viewed && allowed()) { viewed = true; send('view'); } }
  view();
  window.addEventListener('tv-consent', function () { view(); });

  // ── 홈페이지 섹션(요금제·다운로드 등)을 실제로 본 경우 ──
  var seen = {};
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        var id = en.target.id;
        if (en.isIntersecting && !seen[id]) { seen[id] = 1; send('view', { hash: '#' + id }); }
      });
    }, { threshold: 0.4 });
    ['pricing', 'download', 'features', 'care', 'faq'].forEach(function (id) { var el = document.getElementById(id); if (el) io.observe(el); });
  }

  // ── 머문 시간(화면에 보이던 시간)·스크롤 ──
  var shown = document.visibilityState === 'visible' ? Date.now() : 0, total = 0, maxScroll = 0, left = false;
  function scrollPct() {
    var d = document.documentElement, h = Math.max(1, d.scrollHeight - window.innerHeight);
    return Math.min(100, Math.round(((window.scrollY || d.scrollTop) / h) * 100));
  }
  window.addEventListener('scroll', function () { var p = scrollPct(); if (p > maxScroll) maxScroll = p; }, { passive: true });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { if (shown) { total += Date.now() - shown; shown = 0; } leave(); }
    else { shown = Date.now(); left = false; }
  });
  window.addEventListener('pagehide', function () { if (shown) { total += Date.now() - shown; shown = 0; } leave(); });
  function leave() { if (left) return; left = true; send('leave', { t: total, sc: Math.max(maxScroll, scrollPct()) }); }

  // ── 주요 클릭 ──
  var lastDl = 'win';
  function what(el) {
    if (el.getAttribute('data-track')) return el.getAttribute('data-track');
    var oc = el.getAttribute('onclick') || '';
    var m = oc.match(/showDownloadWarning\(\s*'?(\w*)'?/);
    if (m) { lastDl = m[1] || 'win'; return 'dl_intent_' + lastDl; }
    if (/proceedDownload\(/.test(oc)) return 'download_' + lastDl;
    if (el.id === 'payBtn') { var c = document.querySelector('#curs .cur.on'); return 'buy_pay_' + (c ? c.getAttribute('data-cur') : 'KRW').toLowerCase(); }
    if (el.classList && el.classList.contains('cur') && el.getAttribute('data-cur')) return 'buy_currency_' + el.getAttribute('data-cur').toLowerCase();
    if (el.id === 'langTg') return 'lang_toggle';
    var href = el.getAttribute('href') || '';
    if (!href) return '';
    var u; try { u = new URL(href, location.href); } catch (e) { return ''; }
    if (u.protocol === 'mailto:') return 'contact_mail';
    if (u.hostname && !/(^|\.)tapevault\.net$|^localhost$/.test(u.hostname)) {
      if (/\.(exe|dmg)$/i.test(u.pathname)) return 'download_' + (/\.exe$/i.test(u.pathname) ? 'win' : /x64/i.test(u.pathname) ? 'mac_intel' : 'mac');
      return 'out_' + u.hostname.replace(/^www\./, '');
    }
    var p = u.pathname.replace(/^\//, '') || 'index.html';
    if (/\.pdf$/i.test(p)) return 'manual_pdf';
    if (p === 'buy.html') return u.searchParams.get('ed') ? 'pricing_buy_' + u.searchParams.get('ed') : 'buy_link';
    if (p === 'login.html') return u.searchParams.get('mode') === 'signup' ? 'signup' : 'login';
    if (u.hash === '#pricing') return 'pricing';
    if (u.hash === '#download') return 'download_section';
    if (p === 'how-to-install.html') return 'install_guide';
    if (p === 'manual.html') return 'manual';
    return '';
  }
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('a,button,[data-track]') : null;
    if (!el) return;
    var x = what(el);
    if (x) send('click', { x: x });
  }, true);
})();
