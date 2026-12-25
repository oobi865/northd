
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

  global.ComputerUseCore = { runComputerUseLoop: runComputerUseLoop, parseAction: parseAction };
})(typeof window !== 'undefined' ? window : globalThis);
