/* NorthD/veyora-browser.js: browser actions for Veyora.
   Adds OPEN / CLICK / TYPE / READ / SCROLL / BACK as commands Veyora can send in its
   CMD: loop. They run on the page in the main viewer; anything else still goes to the shell. */
(function () {
  'use strict';
  var core = window.ComputerUseCore;
  if (!core || core.__browser) return;
  core.__browser = true;

  var ACT = /^(open|click|type|read|scroll|back|wait)\b\s*([\s\S]*)$/i;
  function frame() { return document.getElementById('mainFrame'); }
  function doc() { try { return frame().contentDocument; } catch (e) { return null; } }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function waitLoad(ms) {
    return new Promise(function (res) {
      var f = frame(), done = false;
      function fin() { if (!done) { done = true; f.removeEventListener('load', fin); setTimeout(res, 300); } }
      f.addEventListener('load', fin);
      setTimeout(fin, ms || 15000);
    });
  }

  function visible(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function label(el) {
    return (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  }
  // Numbered list of things Veyora can click or type into.
  function controls(d) {
    var els = Array.prototype.slice.call(d.querySelectorAll('a[href],button,input:not([type=hidden]),textarea,select,[role=button],[onclick]')).filter(visible).slice(0, 120);
    els.forEach(function (el, i) { el.setAttribute('data-vx-id', String(i + 1)); });
    return els.map(function (el, i) {
      var tag = el.tagName.toLowerCase(), type = el.type ? '[' + el.type + ']' : '';
      return '#' + (i + 1) + ' ' + tag + type + ' ' + (label(el) || '(no label)');
    }).join('\n');
  }
  function find(d, ref) {
    ref = String(ref || '').trim();
    var m = /^#?(\d+)$/.exec(ref);
    if (m) return d.querySelector('[data-vx-id="' + m[1] + '"]');
    try { var q = d.querySelector(ref); if (q) return q; } catch (e) { /* not a selector */ }
    var low = ref.toLowerCase().replace(/^["']|["']$/g, '');
    return Array.prototype.slice.call(d.querySelectorAll('a,button,input,textarea,select,[role=button]')).filter(visible)
      .find(function (el) { return label(el).toLowerCase().indexOf(low) !== -1; }) || null;
  }
  function snapshot(d) {
    var url = '';
    try { url = new URL(frame().src, location.href).searchParams.get('url') || ''; } catch (e) { /* ignore */ }
    var text = (d.body && d.body.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
    return 'Page: ' + (d.title || '(untitled)') + (url ? ' ' + url : '') + '\n\n' + text.slice(0, 3500) +
      (text.length > 3500 ? '\n[page text cut]' : '') + '\n\nControls:\n' + (controls(d) || '(none)');
  }

  async function run(verb, arg) {
    verb = verb.toLowerCase(); arg = arg.trim();
    if (verb === 'open') {
      var addr = document.getElementById('address'), form = document.getElementById('navForm');
      if (!addr || !form) return { output: 'No address bar found.', exitCode: 1 };
      addr.value = arg;
      var loaded = waitLoad();
      form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
      await loaded;
    }
    if (verb === 'wait') await sleep(Math.min(10000, (parseFloat(arg) || 2) * 1000));
    var d = doc();
    if (!d || !d.body) return { output: 'No page is open, or the page blocks access. Use OPEN <url> first.', exitCode: 1 };
    if (verb === 'back') { var l = waitLoad(8000); try { frame().contentWindow.history.back(); } catch (e) { /* ignore */ } await l; d = doc(); }
    if (verb === 'scroll') { d.defaultView.scrollBy(0, /up/i.test(arg) ? -700 : 700); await sleep(300); }
    if (verb === 'click') {
      var el = find(d, arg);
      if (!el) return { output: 'Nothing matches "' + arg + '". Use READ to see the controls.', exitCode: 1 };
      var nav = el.tagName === 'A' || el.type === 'submit';
      var wl = nav ? waitLoad(8000) : null;
      el.scrollIntoView({ block: 'center' }); el.click();
      if (wl) await wl; else await sleep(500);
      d = doc() || d;
    }
    if (verb === 'type') {
      var m = /^(\S+|"[^"]+")\s+([\s\S]*)$/.exec(arg);
      if (!m) return { output: 'Use: TYPE <#n or field> <text>', exitCode: 1 };
      var f = find(d, m[1].replace(/"/g, ''));
      if (!f) return { output: 'No field matches "' + m[1] + '".', exitCode: 1 };
      var text = m[2].replace(/\s*\[enter\]$/i, ''), enter = /\[enter\]$/i.test(m[2]);
      if (/password/i.test(f.type)) return { output: 'Veyora does not type into password fields.', exitCode: 1 };
      f.focus();
      var proto = Object.getPrototypeOf(f), setter = Object.getOwnPropertyDescriptor(proto, 'value');
      if (setter && setter.set) setter.set.call(f, text); else f.value = text;
      f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true }));
      if (enter) {
        var wl2 = waitLoad(8000);
        if (f.form) { f.form.requestSubmit ? f.form.requestSubmit() : f.form.submit(); await wl2; }
        else f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        d = doc() || d;
      }
    }
    return { output: snapshot(d), exitCode: 0 };
  }

  var BROWSER_PROMPT = [
    '',
    'You can also use the page open in NorthD. These go after CMD: like shell commands:',
    'OPEN <url>               load a page',
    'READ                     page text plus a numbered list of controls',
    'CLICK <#n | text>        click control number n (from READ) or a link/button by its text',
    'TYPE <#n> <text>         fill a field; end with [enter] to submit',
    'SCROLL down|up, BACK, WAIT <seconds>',
    'Every browser action returns the page again. Use page actions for websites and shell commands for files and programs.',
    'Never enter passwords or payment details, and never buy, send or delete anything unless the task says so.',
  ].join('\n');

  var loop = core.runComputerUseLoop;
  core.runComputerUseLoop = function (opts) {
    opts = Object.assign({}, opts);
    var shell = opts.runCommand;
    opts.persona = (opts.persona ? String(opts.persona) + '\n' : '') + BROWSER_PROMPT;
    opts.runCommand = function (cmd) {
      var m = ACT.exec(String(cmd || '').trim());
      if (m) return run(m[1], m[2] || '').catch(function (e) { return { output: 'Browser action failed: ' + e.message, exitCode: 1 }; });
      return shell(cmd);
    };
    return loop.call(core, opts);
  };
  core.browserAction = function (cmd) { var m = ACT.exec(String(cmd || '').trim()); return m ? run(m[1], m[2] || '') : Promise.resolve({ output: 'Not a browser action.', exitCode: 1 }); };
})();
