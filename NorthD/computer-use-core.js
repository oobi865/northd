
// NorthD/computer-use-core.js — pure orchestration for Veyra Computer Use.
// No DOM, no network. The app injects chat/runCommand adapters.
(function (global) {
  'use strict';

  function parseAction(text) {
    var t = String(text == null ? '' : text).trim();
    var m = /^DONE\s*:\s*([\s\S]*)$/i.exec(t);
    if (m) return { type: 'done', answer: m[1].trim() };
    m = /^CMD\s*:\s*([\s\S]*)$/i.exec(t);
    if (m) return { type: 'cmd', command: m[1].trim() };
    return { type: 'answer', answer: t };
  }

  async function runComputerUseLoop(opts) {
    opts = opts || {};
    var chat = opts.chat, runCommand = opts.runCommand;
    var maxSteps = opts.maxSteps || 6;
    var shouldStop = opts.shouldStop || function () { return false; };
    var onStep = opts.onStep || function () {};
    var systemPrompt = opts.systemPrompt || '';
    var task = opts.task || '';
    var maxOut = opts.maxOutputChars || 20000;
    var getSteer = opts.getSteer || function () { return ''; };
    var consumeSteer = opts.consumeSteer || function () {};
    var waitIfPaused = opts.waitIfPaused || function () { return Promise.resolve(); };

    if (typeof chat !== 'function' || typeof runCommand !== 'function') {
      throw new Error('computerUseLoop: chat and runCommand are required');
    }
    var history = [];
    for (var step = 1; step <= maxSteps; step++) {
      if (shouldStop()) return { answer: '', steps: history, stopped: true, limit: false };
      if (typeof waitIfPaused === 'function') await waitIfPaused();
      if (shouldStop()) return { answer: '', steps: history, stopped: true, limit: false };
      var prior = history.map(function (h) {
        return 'Step ' + h.step + '\nCOMMAND:\n' + h.command + '\nOUTPUT:\n' + String(h.output).slice(0, maxOut);
      }).join('\n\n');
      var tail = 'Continue. Reply with exactly one of:\nCMD:<shell command to run next>\nDONE:<final answer>';
      var steer = (typeof getSteer === 'function' ? getSteer() : '') || '';
      var user = 'Task: ' + task + '\n\n' + (prior ? 'Previous steps:\n' + prior + '\n\n' : '');
      if (steer) {
        user += 'USER STEER (adjust your next command to this): ' + steer + '\n\n' + tail;
        if (typeof consumeSteer === 'function') consumeSteer();
      } else {
        user += tail;
      }
      var raw = await chat({ system: systemPrompt, user: user });
      var action = parseAction(raw);
      if (action.type === 'done') return { answer: action.answer, steps: history, stopped: false, limit: false };
      if (action.type === 'answer') return { answer: action.answer, steps: history, stopped: false, limit: false, noCommand: true };
      onStep({ step: step, command: action.command, phase: 'run' });
      var res = await runCommand(action.command);
      var output = (res && res.output) || '';
      history.push({ step: step, command: action.command, output: output });
      onStep({ step: step, command: action.command, output: output, exitCode: res && res.exitCode });
      if (shouldStop()) return { answer: '', steps: history, stopped: true, limit: false };
    }
    return { answer: '', steps: history, stopped: false, limit: true };
  }

  function looksUnreadable(text) {
    var t = String(text == null ? '' : text).trim();
    if (t.length < 400) return true;
    if (/just a moment|enable javascript|access denied|captcha|403 forbidden|cloudflare|checking your browser/i.test(t) && t.length < 4000) return true;
    var words = t.split(/\s+/).filter(Boolean).length;
    if (words < 80) return true;
    var links = (t.match(/https?:\/\//g) || []).length;
    if (links > t.length / 120) return true;
    return false;
  }

  function chunkPageText(text, maxChars) {
    maxChars = maxChars || 60000;
    var t = String(text == null ? '' : text);
    if (t.length <= maxChars) return t;
    var head = t.slice(0, Math.floor(maxChars * 0.65));
    var tail = t.slice(-Math.floor(maxChars * 0.35));
    return head + '\n\n[...middle omitted…]\n\n' + tail;
  }

  function buildSummaryPrompt(page) {
    var text = chunkPageText(page.text, 60000);
    var system = 'You are a precise editor summarizing a web page for a browser user. Use only the provided text. Do not invent facts. If the text is not readable, say so in one line.';
    var user = 'URL: ' + (page.url || '') + '\nTitle: ' + (page.title || '') + '\n\n' + text +
      '\n\nReturn exactly:\nTL;DR: <one sentence>\nKey points:\n- <5-8 short bullets>\nNumbers/dates: <only facts present, else "none">\nIf you only read one thing: <one line>';
    return { system: system, user: user, truncated: String(page.text || '').length > 60000 };
  }

  function buildSelectionPrompt(selection, page, mode) {
    var isSum = mode === 'summarize';
    var system = 'You explain or summarize a selected passage. Use only the provided text. Do not invent facts. Flag anything uncertain, ambiguous, or context-dependent.';
    var src = (page && (page.title || page.url)) ? 'Source: ' + (page.title || page.url) + (page.url ? ' — ' + page.url : '') + '\n\n' : '';
    var fmt = isSum
      ? 'Summary: <1-3 sentences>\nKey points:\n- <3-6 short bullets>\nUncertain / needs context: <bullets, or "none">\nIf you only read one thing: <one line>'
      : 'Meaning: <plain-language explanation>\nSummary: <1-3 sentences>\nUncertain / needs context: <bullets, or "none">\nIf you only read one thing: <one line>';
    var user = src + 'Selection:\n' + String(selection == null ? '' : selection) + '\n\nReturn exactly:\n' + fmt;
    return { system: system, user: user };
  }

  function extractSourceUrl(url) {
    var u = String(url == null ? '' : url);
    return /^https?:\/\//i.test(u) ? u : null;
  }

  function hashText(text) {
    var s = String(text == null ? '' : text);
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  function needsUpdate(page, newText) {
    if (!page || !page.sourceHash) return true;
    return hashText(newText) !== page.sourceHash;
  }

  function buildRefreshPrompt(page, newText) {
    var system = 'You update an existing web page to reflect fresh source content. Preserve its design, structure, and tone. Use only the provided new content; do not invent facts. Reply with ONLY one complete HTML document, no fences or explanation.';
    var user = 'Existing page title: ' + (page.title || '') + '\n\nNew source content:\n' + String(newText || '').slice(0, 60000) +
      '\n\nUpdate the page so it reflects this new content while keeping its look. Return only the full HTML document.';
    return { system: system, user: user };
  }

  function parseData(text, format) {
    var t = String(text == null ? '' : text).trim();
    if (!t) return { rows: [], error: 'empty' };
    try {
      var looksCsv = format === 'csv' || (format !== 'json' && /^\s*["']?[A-Za-z_][^,\r\n]*,[^\r\n]*\r?\n/.test(t));
      if (looksCsv) {
        var lines = t.split(/\r?\n/).filter(function (l) { return l.trim() !== ''; });
        if (!lines.length) return { rows: [], error: 'empty' };
        function split(line) {
          var out = [], cur = '', q = false;
          for (var i = 0; i < line.length; i++) {
            var c = line[i];
            if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
            else { if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; }
          }
          out.push(cur);
          return out;
        }
        var header = split(lines[0]).map(function (h) { return h.trim(); });
        var rows = lines.slice(1).map(function (l) {
          var vals = split(l), o = {};
          header.forEach(function (h, i) { o[h] = vals[i] != null ? vals[i] : ''; });
          return o;
        });
        return { rows: rows, error: null };
      }
      var j = JSON.parse(t);
      var arr = Array.isArray(j) ? j : (j.data || j.items || j.rows || j.results || (j && typeof j === 'object' ? [j] : []));
      if (!Array.isArray(arr)) return { rows: [], error: 'no array' };
      return { rows: arr.map(function (r) { return (r && typeof r === 'object') ? r : { value: r }; }), error: null };
    } catch (e) { return { rows: [], error: e.message }; }
  }

  function rowsToTableHtml(rows) {
    if (!rows || !rows.length) return '<p class="small muted">No data.</p>';
    var cols = Array.from(new Set(rows.flatMap(function (r) { return Object.keys(r || {}); })));
    function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
    var head = '<tr>' + cols.map(function (c) { return '<th style="text-align:left;padding:6px 10px;border-bottom:1px solid #ddd">' + esc(c) + '</th>'; }).join('') + '</tr>';
    var body = rows.slice(0, 200).map(function (r) {
      return '<tr>' + cols.map(function (c) { return '<td style="padding:6px 10px;border-bottom:1px solid #eee">' + esc(r[c]) + '</td>'; }).join('') + '</tr>';
    }).join('');
    return '<div style="overflow:auto;max-height:50vh"><table style="border-collapse:collapse;font-size:13px">' + head + body + '</table></div>';
  }

  function buildDataPrompt(page, dataText) {
    var system = 'You build or update a small web page from structured data. Render the data as a clean table (and/or cards), preserve the page design, use only the provided data, and invent no facts. Reply with ONLY one complete HTML document, no fences or explanation.';
    var user = 'Page title: ' + (page.title || '') + '\n\nData (rows as JSON):\n' + String(dataText || '').slice(0, 60000) +
      '\n\nRender the data in the page (a table is fine) while keeping its look. Return only the full HTML document.';
    return { system: system, user: user };
  }

  function shouldPollNow(page, now) {
    if (!page) return false;
    if (!(page.dataUrl || page.data)) return false;
    var mins = Number(page.pollMinutes || 0);
    if (!(mins > 0)) return false;
    var last = Number(page.lastPolledAt || 0);
    return (now - last) >= mins * 60000;
  }

  function nextPollAt(page, now) {
    if (!page || !(page.dataUrl || page.data)) return null;
    var mins = Number(page.pollMinutes || 0);
    if (!(mins > 0)) return null;
    var last = Number(page.lastPolledAt || 0);
    return last + mins * 60000;
  }

  function computerUsePlan(task) {
    return 'Task: ' + String(task || '').trim() + '\n' +
      'Commands run on the NorthD host (not an isolated VM). Each step runs one command and shows its output.\n' +
      'Review and confirm to start; use Stop to cancel at any time.';
  }

  global.ComputerUseCore = { runComputerUseLoop: runComputerUseLoop, parseAction: parseAction, looksUnreadable: looksUnreadable, chunkPageText: chunkPageText, buildSummaryPrompt: buildSummaryPrompt, buildSelectionPrompt: buildSelectionPrompt, extractSourceUrl: extractSourceUrl, hashText: hashText, needsUpdate: needsUpdate, buildRefreshPrompt: buildRefreshPrompt, parseData: parseData, rowsToTableHtml: rowsToTableHtml, buildDataPrompt: buildDataPrompt, shouldPollNow: shouldPollNow, nextPollAt: nextPollAt, computerUsePlan: computerUsePlan };
})(typeof window !== 'undefined' ? window : globalThis);
