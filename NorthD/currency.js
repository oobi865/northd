/* NorthD/currency.js: shows plan prices in the visitor's chosen currency.
   Whop still charges in SAR; other currencies are converted from SAR and marked "≈". */
(function () {
  'use strict';
  if (window.NorthDCurrency) return;
  var KEY = 'northd.currency.v1', RATE_KEY = 'northd.rates.v1';
  // Fallback: units of each currency per 1 SAR. SAR is pegged at 3.75 per USD.
  var RATES = { SAR: 1, USD: 0.2667, EUR: 0.229, GBP: 0.198, AED: 0.9793 };
  var SYM = { SAR: 'SAR ', USD: '$', EUR: '€', GBP: '£', AED: 'AED ' };
  var cur = localStorage.getItem(KEY) || guess();

  function guess() {
    var l = (navigator.language || '').toUpperCase();
    if (/-SA$|^AR-SA/.test(l)) return 'SAR';
    if (/-AE$/.test(l)) return 'AED';
    if (/-GB$/.test(l)) return 'GBP';
    if (/-(DE|FR|ES|IT|NL|IE|PT|AT|BE|FI|GR)$/.test(l)) return 'EUR';
    if (/-US$/.test(l)) return 'USD';
    return 'SAR';
  }
  try { var saved = JSON.parse(localStorage.getItem(RATE_KEY) || 'null'); if (saved && saved.rates) Object.keys(RATES).forEach(function (k) { if (saved.rates[k]) RATES[k] = saved.rates[k]; }); } catch (e) { /* ignore */ }
  fetch('https://open.er-api.com/v6/latest/SAR').then(function (r) { return r.json(); }).then(function (j) {
    if (!j || !j.rates) return;
    Object.keys(RATES).forEach(function (k) { if (j.rates[k]) RATES[k] = j.rates[k]; });
    localStorage.setItem(RATE_KEY, JSON.stringify({ at: Date.now(), rates: RATES }));
    repaint();
  }).catch(function () { /* keep fallback rates */ });

  function convert(sar) {
    if (cur === 'SAR') return sar;
    var v = sar * RATES[cur];
    return Math.max(0.99, Math.ceil(v) - 0.01); // end in .99
  }
  function fmt(sar) { return (cur === 'SAR' ? '' : '≈ ') + SYM[cur] + convert(sar).toFixed(2); }

  var RE = /SAR\s?(\d+(?:\.\d{1,2})?)/g;
  function walk(root) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n, list = [];
    while ((n = w.nextNode())) if (n.parentNode && !n.parentNode.closest('script,style,textarea,input,#mainFrame') && (/SAR/.test(n.nodeValue) || n.__sar)) list.push(n);
    list.forEach(function (t) {
      if (!t.__sar) t.__sar = t.nodeValue; // keep the SAR original so switching back works
      t.nodeValue = t.__sar.replace(/Prices in SAR/, 'Prices in ' + cur + (cur === 'SAR' ? '' : ' (charged in SAR)'))
        .replace(RE, function (_, p) { return fmt(parseFloat(p)); });
    });
  }
  function picker(root) {
    (root.querySelectorAll ? root.querySelectorAll('p') : []).forEach(function (p) {
      if (p.querySelector('.nd-cur') || !/Prices in /.test(p.textContent)) return;
      var s = document.createElement('select');
      s.className = 'nd-cur'; s.setAttribute('aria-label', 'Currency'); s.style.marginLeft = '8px';
      Object.keys(RATES).forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = k; if (k === cur) o.selected = true; s.appendChild(o); });
      s.addEventListener('change', function () { set(s.value); });
      p.appendChild(s);
    });
  }
  function repaint() { walk(document.body); picker(document.body); }
  function set(c) { if (!RATES[c]) return; cur = c; localStorage.setItem(KEY, c); repaint(); document.querySelectorAll('.nd-cur').forEach(function (s) { s.value = c; }); }

  var busy = false;
  new MutationObserver(function () { if (busy) return; busy = true; requestAnimationFrame(function () { repaint(); busy = false; }); })
    .observe(document.body, { childList: true, subtree: true });
  repaint();
  window.NorthDCurrency = { set: set, get: function () { return cur; }, convert: convert, rates: RATES };
})();
