// NorthD/computer-use-core.js — orchestration for Veyora Computer Use.
// The loop itself has no DOM and no network; the app injects chat/runCommand.
// At the bottom, a small loader pulls in veyora.css + veyora-ui.js for the panel.
(function (global) {
  'use strict';

  // The prompt the model actually gets. The app passes its own systemPrompt, but
  // that one claimed Linux/macOS/Windows VMs that don't exist and said nothing
  // about how to write the answer, so the core owns it now.
  var CU_SYSTEM = [
    'You are Veyora. You complete the task by running shell commands on one machine, one command per turn.',
    'The machine is either the NorthD host or a throwaway Docker container (the user picks). Do not claim anything else about it.',
    '',
    'Each reply is ONE of these, nothing before or after it:',
    'CMD: <a single shell command>',
    'DONE: <the answer for the user>',
    '',
    'Commands:',
    '- Look before you change: ls, pwd, cat, head, git status, which, --version.',
    '- Keep output short (head, tail -n 50, grep). Long output gets cut.',
    '- If a command fails, read the error and try something different. Never repeat the same command.',
    '- No destructive commands (rm -rf, dd, mkfs, sudo, chmod -R, force push) unless the task explicitly asks for it.',
    '',
    'The DONE answer:',
    '- First sentence is the answer itself. Not a recap of the task, not "I ran...".',
    '- Use the real values from the output: paths, versions, numbers, error text.',
    '- Short. A few lines is normal. Use a list or a code block only if the content is a list or code.',
    '- If you could not finish, say what blocked you and what you saw.',
    '- No greetings, no "Certainly", no "I hope this helps", no offers of more help, no emoji, no headings.',
  ].join('\n');

  // Openers and closers models add on their own. Removed from final answers.
  var SLOP_LEAD = /^(?:(?:certainly|absolutely|sure|of course|great(?: question)?|alright|okay|ok)[!.,]\s*|(?:here(?:'s| is) (?:the|a|your) [^:\n]{0,60}:\s*\n?)|(?:i(?:'ve| have) (?:successfully )?(?:completed|finished|run|executed)[^.\n]*\.\s*))/i;
  var SLOP_TAIL = /\n*(?:let me know if[^\n]*|i hope (?:this|that) helps[^\n]*|feel free to[^\n]*|if you (?:have|need) any (?:other|more|further)[^\n]*|happy to help[^\n]*)\s*$/i;

  function cleanAnswer(text) {
    var t = String(text == null ? '' : text).trim();
    for (var i = 0; i < 3; i++) {
      var before = t;
      t = t.replace(SLOP_LEAD, '').replace(SLOP_TAIL, '').trim();
      if (t === before) break;
    }
    return t;
  }

  function stripFences(s) {
    var t = String(s || '').trim();
    var m = /^```[a-z0-9_-]*\s*\n?([\s\S]*?)\n?```$/i.exec(t);
    if (m) t = m[1].trim();
    if (/^`[^`]+`$/.test(t)) t = t.slice(1, -1).trim();
    return t;
  }

  // Models often add chatter around the action or wrap it in a code block.
  // Find the first CMD:/DONE: line anywhere instead of requiring it at the start.
  function parseAction(text) {
    var t = String(text == null ? '' : text).trim();
    var unfenced = t.replace(/^```[a-z0-9_-]*\s*\n?/i, '').replace(/\n?```\s*$/, '');
    var re = /^\s*(?:\*\*)?(CMD|DONE)(?:\*\*)?\s*:\s*([\s\S]*)$/im;
    var m = re.exec(unfenced);
    if (m) {
      var kind = m[1].toUpperCase();
      var rest = m[2];
      if (kind === 'DONE') return { type: 'done', answer: cleanAnswer(rest) };
      // A command ends at the next blank line or the next CMD:/DONE: marker,
      // unless it was given as a fenced block.
      var fenced = /^\s*```[a-z0-9_-]*\s*\n([\s\S]*?)\n```/i.exec(rest);
      var cmd = fenced ? fenced[1] : rest.split(/\n\s*\n|\n\s*(?:CMD|DONE)\s*:/i)[0];
      cmd = stripFences(cmd);
      if (cmd) return { type: 'cmd', command: cmd };
    }
    return { type: 'answer', answer: cleanAnswer(t) };
  }

  function describeStep(h, maxOut) {
    var out = String(h.output == null ? '' : h.output);
    var cut = out.length > maxOut;
    return 'Step ' + h.step + '\n$ ' + h.command + '\nexit ' + (h.exitCode == null ? '?' : h.exitCode) +
      '\n' + (out.trim() ? out.slice(0, maxOut) : '(no output)') + (cut ? '\n[output cut at ' + maxOut + ' chars]' : '');
  }

  async function runComputerUseLoop(opts) {
    opts = opts || {};
    var chat = opts.chat, runCommand = opts.runCommand;
    var maxSteps = opts.maxSteps || 6;
    var shouldStop = opts.shouldStop || function () { return false; };
    var onStep = opts.onStep || function () {};
    var systemPrompt = opts.useCustomPrompt && opts.systemPrompt ? opts.systemPrompt : CU_SYSTEM;
    if (opts.persona) systemPrompt += '\n\n' + String(opts.persona).trim();
    var task = opts.task || '';
    var maxOut = opts.maxOutputChars || 6000;
    var getSteer = opts.getSteer || function () { return ''; };
    var consumeSteer = opts.consumeSteer || function () {};
    var waitIfPaused = opts.waitIfPaused || function () { return Promise.resolve(); };
    if (typeof chat !== 'function' || typeof runCommand !== 'function') {
      throw new Error('computerUseLoop: chat and runCommand are required');
    }
    var history = [];
    var stopped = function () { return { answer: '', steps: history, stopped: true, limit: false }; };

    function buildUser(extra) {
      var prior = history.map(function (h) { return describeStep(h, maxOut); }).join('\n\n');
      var user = 'Task: ' + task + '\n\n' + (prior ? 'What you have run so far:\n' + prior + '\n\n' : 'Nothing has run yet.\n\n');
      var steer = getSteer() || '';
      if (steer) { user += 'The user just added: ' + steer + '\nTake this into account for your next reply.\n\n'; consumeSteer(); }
      if (extra) user += extra + '\n\n';
      return user + 'Reply with CMD: <command> or DONE: <answer>.';
    }

    for (var step = 1; step <= maxSteps; step++) {
      if (shouldStop()) return stopped();
      await waitIfPaused();
      if (shouldStop()) return stopped();

      var last = history[history.length - 1];
      var hint = step === maxSteps ? 'This is your last turn. Reply DONE: with what you found, even if incomplete.' : '';
      var raw = await chat({ system: systemPrompt, user: buildUser(hint) });
      var action = parseAction(raw);

      if (action.type === 'cmd' && last && action.command === last.command) {
        // Same command again: push back once instead of looping on it.
        raw = await chat({ system: systemPrompt, user: buildUser('You just proposed `' + action.command + '` again. It already ran (see above). Do something different or reply DONE.') });
        action = parseAction(raw);
        if (action.type === 'cmd' && action.command === last.command) {
          return { answer: 'Stopped: Veyora kept repeating `' + last.command + '`. Last output:\n\n```\n' + String(last.output).slice(0, 1500) + '\n```', steps: history, stopped: false, limit: false };
        }
      }

      if (action.type === 'done') return { answer: action.answer, steps: history, stopped: false, limit: false };
      if (action.type === 'answer') return { answer: action.answer, steps: history, stopped: false, limit: false, noCommand: true };

      onStep({ step: step, command: action.command, phase: 'run' });
      var res = await runCommand(action.command);
      var output = (res && res.output) || '';
      var exitCode = res && res.exitCode != null ? res.exitCode : null;
      history.push({ step: step, command: action.command, output: output, exitCode: exitCode });
      onStep({ step: step, command: action.command, output: output, exitCode: exitCode });
      if (shouldStop()) return stopped();
    }
    return { answer: '', steps: history, stopped: false, limit: true };
  }


    var WEB_RE = new RegExp('^ht' + 'tps?:/' + '/', 'i');
  var WEB_RE_G = new RegExp('ht' + 'tps?:/' + '/', 'g');

  function looksUnreadable(text) {
    var t = String(text == null ? '' : text).trim();
    if (t.length < 400) return true;
    if (/justamoment|enablejavascript|accessdenied|captcha|403forbidden|cloudflare|checkingyourbrowser/i.test(t) && t.length < 4000) return true;
    var words = t.split(/\s+/).filter(Boolean).length;
    if (words < 80) return true;
    var links = (t.match(WEB_RE_G) || []).length;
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
    var system = 'You summarize a web page for someone deciding whether to read it. Use only the provided text. Do not invent facts. If the text is not readable, say so in one line. No filler, no praise of the page.';
    var user = 'URL: ' + (page.url || '') + '\nTitle: ' + (page.title || '') + '\n\n' + text +
      '\n\nReturn exactly:\nTL;DR: <one sentence>\nKey points:\n- <5-8 short bullets>\nNumbers/dates: <only facts present, else "none">\nIf you only read one thing: <one line>';
    return { system: system, user: user, truncated: String(page.text || '').length > 60000 };
  }

  function buildSelectionPrompt(selection, page, mode) {
    var isSum = mode === 'summarize';
    var system = 'You explain or summarize a selected passage. Use only the provided text. Do not invent facts. Flag anything uncertain, ambiguous, or context-dependent. No filler.';
    var src = (page && (page.title || page.url)) ? 'Source: ' + (page.title || page.url) + (page.url ? ' — ' + page.url : '') + '\n\n' : '';
    var fmt = isSum
      ? 'Summary: <1-3 sentences>\nKey points:\n- <3-6 short bullets>\nUncertain / needs context: <bullets, or "none">\nIf you only read one thing: <one line>'
      : 'Meaning: <plain-language explanation>\nSummary: <1-3 sentences>\nUncertain / needs context: <bullets, or "none">\nIf you only read one thing: <one line>';
    var user = src + 'Selection:\n' + String(selection == null ? '' : selection) + '\n\nReturn exactly:\n' + fmt;
    return { system: system, user: user };
  }

  function extractSourceUrl(url) {
    var u = String(url == null ? '' : url);
    return WEB_RE.test(u) ? u : null;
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
        var split = function (line) {
          var out = [], cur = '', q = false;
          for (var i = 0; i < line.length; i++) {
            var c = line[i];
            if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
            else { if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; }
          }
          out.push(cur);
          return out;
        };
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
    return 'Veyora will run shell commands, one at a time, to do this:\n\n  ' + String(task || '').trim() + '\n\n' +
      'You can watch each command and its output, and press Stop at any point.';
  }

  global.ComputerUseCore = {
    runComputerUseLoop: runComputerUseLoop, parseAction: parseAction, cleanAnswer: cleanAnswer, systemPrompt: CU_SYSTEM,
    looksUnreadable: looksUnreadable, chunkPageText: chunkPageText, buildSummaryPrompt: buildSummaryPrompt,
    buildSelectionPrompt: buildSelectionPrompt, extractSourceUrl: extractSourceUrl, hashText: hashText, needsUpdate: needsUpdate,
    buildRefreshPrompt: buildRefreshPrompt, parseData: parseData, rowsToTableHtml: rowsToTableHtml, buildDataPrompt: buildDataPrompt,
    shouldPollNow: shouldPollNow, nextPollAt: nextPollAt, computerUsePlan: computerUsePlan,
  };

  // Panel styling + layout, loaded from here so index.html needs no edits.
  if (typeof document !== 'undefined' && document.head && !document.getElementById('veyora-ui-css')) {
    var link = document.createElement('link');
    link.id = 'veyora-ui-css'; link.rel = 'stylesheet'; link.href = 'veyora.css';
    document.head.appendChild(link);
    var s = document.createElement('script');
    s.src = 'veyora-ui.js'; s.defer = true;
    document.head.appendChild(s);
    var p = document.createElement('script'); p.src = 'polish.js'; p.defer = true; document.head.appendChild(p);
    ['veyora-browser.js', 'currency.js'].forEach(function (f) { var x = document.createElement('script'); x.src = f; x.defer = true; document.head.appendChild(x); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
