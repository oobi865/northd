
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

    if (typeof chat !== 'function' || typeof runCommand !== 'function') {
      throw new Error('computerUseLoop: chat and runCommand are required');
    }
    var history = [];
    for (var step = 1; step <= maxSteps; step++) {
      if (shouldStop()) return { answer: '', steps: history, stopped: true, limit: false };
      var prior = history.map(function (h) {
        return 'Step ' + h.step + '\nCOMMAND:\n' + h.command + '\nOUTPUT:\n' + String(h.output).slice(0, maxOut);
      }).join('\n\n');
      var user = 'Task: ' + task + '\n\n' + (prior ? 'Previous steps:\n' + prior + '\n\n' : '') +
        'Continue. Reply with exactly one of:\nCMD:<shell command to run next>\nDONE:<final answer>';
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

  global.ComputerUseCore = { runComputerUseLoop: runComputerUseLoop, parseAction: parseAction, looksUnreadable: looksUnreadable, chunkPageText: chunkPageText, buildSummaryPrompt: buildSummaryPrompt, buildSelectionPrompt: buildSelectionPrompt, extractSourceUrl: extractSourceUrl, hashText: hashText, needsUpdate: needsUpdate, buildRefreshPrompt: buildRefreshPrompt };
})(typeof window !== 'undefined' ? window : globalThis);
