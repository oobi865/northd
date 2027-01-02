/* NorthD/veyora-ui.js — reorganizes the Veyora panel and cleans up its log.
   Moves the existing nodes (same IDs, same listeners), so app.js keeps working. */
(function () {
  'use strict';
  var panel = document.getElementById('panel-veyora');
  if (!panel || panel.dataset.vx) return;
  panel.dataset.vx = '1';
  panel.classList.add('vx');

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function labelOf(input) { return input && input.closest('label'); }
  function relabel(id, text, hint) {
    var lab = labelOf($(id)); if (!lab) return;
    var spans = lab.querySelectorAll(':scope > span');
    var last = spans[spans.length - 1];
    if (last && !last.classList.contains('track')) last.innerHTML = text + (hint ? '<em>' + hint + '</em>' : '');
    else lab.appendChild(el('span', '', text + (hint ? '<em>' + hint + '</em>' : '')));
  }

  // Header: logo + name. The badge and tagline said nothing.
  var head = panel.querySelector('.nd-panel-head');
  panel.querySelectorAll('.veyora-tagline, .nd-panel-head .badge').forEach(function (n) { n.remove(); });
  var tag = document.querySelector('.nt-tag');
  if (tag && /intelligent companion/i.test(tag.textContent)) tag.textContent = 'A browser with an agent that reads pages and runs commands.';

  var task = $('veyoraTask');
  var cu = $('veyoraComputerUse');
  var run = $('veyoraRun'), stop = $('veyoraStop'), mic = $('veyoraMic');
  var steer = $('veyoraSteer'), setSteer = $('veyoraSetSteer'), pause = $('veyoraPause');
  var activity = $('veyoraActivity'), output = $('veyoraOutput');
  if (!task || !run || !activity || !output) return;

  // Mode switch: two plain choices instead of six toggles.
  var mode = el('div', 'vx-mode', '' +
    '<button type="button" data-mode="web">Answer from the web</button>' +
    '<button type="button" data-mode="cmd">Run commands</button>');
  var modeHint = el('p', 'vx-hint');
  var PH = {
    web: 'Ask about a page or topic, or type /call +966… message to phone someone.',
    cmd: 'Describe a job for the shell, e.g. "Which Node version does this repo need, and is it installed?"',
  };
  var HINT = {
    web: 'Veyora fetches one page (or searches), reads it, and answers. /call +<number> <message> places an outgoing call after you confirm.',
    cmd: 'Veyora runs commands one at a time, reads the output, and stops when it has the answer. You see every command.',
  };
  function paintMode() {
    var m = cu && cu.checked ? 'cmd' : 'web';
    mode.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-pressed', b.dataset.mode === m); });
    task.placeholder = PH[m];
    modeHint.textContent = HINT[m];
    panel.dataset.mode = m;
  }
  mode.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !cu) return;
    cu.checked = b.dataset.mode === 'cmd';
    cu.dispatchEvent(new Event('change', { bubbles: true }));
    paintMode();
  });
  if (cu) cu.addEventListener('change', paintMode);

  // Task box with the mic inside its corner.
  var taskWrap = el('div', 'vx-task');
  task.rows = 3;
  task.parentNode.insertBefore(taskWrap, task);
  taskWrap.appendChild(task);
  if (mic) { mic.className = 'vx-mic'; mic.textContent = ''; mic.setAttribute('aria-label', 'Speak the task'); mic.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12h-2Z"/></svg>'; taskWrap.appendChild(mic); }

  // Run / Stop.
  var actions = el('div', 'vx-actions');
  actions.appendChild(run);
  if (stop) { stop.textContent = 'Stop'; actions.appendChild(stop); }
  if (pause) actions.appendChild(pause);

  // Steer only matters mid-run; CSS shows it while Stop is visible.
  var live = el('div', 'vx-live');
  if (steer) { steer.placeholder = 'Tell Veyora something mid-run…'; live.appendChild(steer); }
  if (setSteer) { setSteer.textContent = 'Send'; live.appendChild(setSteer); }
  if (steer && setSteer) steer.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); setSteer.click(); } });

  // Everything else goes under Options, with names that say what they do.
  var opts = el('details', 'vx-opts', '<summary>Options</summary>');
  // Agent bar stays visible right under the header: pick, edit, or create one.
  var agentRow = $('veyoraAgentSelect') && $('veyoraAgentSelect').closest('.row');
  if (agentRow) {
    agentRow.classList.add('vx-agent');
    var bar = el('div', 'vx-agentbar');
    var lab = el('label', 'vx-agentlab', 'Agent');
    lab.setAttribute('for', 'veyoraAgentSelect');
    agentRow.querySelector('label') && agentRow.querySelector('label').remove();
    agentRow.insertBefore(lab, agentRow.firstChild);
    bar.appendChild(agentRow);
    if (head && head.nextSibling) panel.insertBefore(bar, head.nextSibling); else panel.insertBefore(bar, panel.firstChild);
  }
  relabel('veyoraSandbox', 'Run commands in a Docker container', 'Off = commands run on your real machine');
  relabel('veyoraComputer', 'Run commands written in the task', 'Web mode: a ```block``` or run: line gets executed first');
  relabel('veyoraPlan', 'Show a checklist', 'Web mode only');
  relabel('veyoraBrowse', 'Fetch pages');
  relabel('veyoraAI', 'Use the model');
  ['veyoraSandbox', 'veyoraComputer', 'veyoraPlan', 'veyoraBrowse', 'veyoraAI'].forEach(function (id) { var l = labelOf($(id)); if (l) opts.appendChild(l); });
  var forms = labelOf($('veyoraForms')); if (forms) forms.remove(); // disabled, never worked here
  if (cu) { var cuLab = labelOf(cu); if (cuLab) cuLab.hidden = true; } // replaced by the mode switch
  var permBlock = panel.querySelector('.perm-block'); if (permBlock) permBlock.remove();
  var cloudBtn = $('openCloudVeyora');
  if (cloudBtn) { cloudBtn.textContent = 'Open the Computer tab'; cloudBtn.className = 'vx-link'; opts.appendChild(cloudBtn); }
  panel.querySelectorAll(':scope > .nd-quick-actions').forEach(function (n) { if (!n.children.length) n.remove(); });

  // Results.
  var stepsHead = el('div', 'vx-steps-head', 'Steps');
  activity.classList.add('vx-steps');
  output.classList.add('vx-answer');
  var callBox = $('veyoraCall');
  var mailBox = $('veyoraMail');

  // Rebuild order.
  var order = [mode, modeHint, taskWrap, actions, live, output, callBox, mailBox, stepsHead, activity, opts];
  panel.querySelectorAll(':scope > .row').forEach(function (r) { if (!r.children.length) r.remove(); });
  order.forEach(function (n) { if (n) panel.appendChild(n); });
  if (head) panel.insertBefore(head, panel.firstChild);
  panel.querySelectorAll(':scope > .row').forEach(function (r) { if (!r.querySelector('input,select,button,textarea')) r.remove(); });
  paintMode();

  // Log cleanup: app.js writes generic status lines. Drop the noise, render
  // commands as commands and output as output.
  var NOISE_TITLES = /^(computer use|plan|done|analyze)$/i;
  function tidy(item) {
    if (item.dataset.vx) return; item.dataset.vx = '1';
    var t = item.querySelector('.a-title');
    var title = t ? t.textContent.trim() : '';
    var body = item.lastElementChild ? item.lastElementChild.textContent : '';
    if (NOISE_TITLES.test(title)) { item.remove(); return; }
    var dot = item.querySelector('.a-dot');
    var state = dot ? (dot.className.match(/\b(run|done|error|stopped)\b/) || [])[1] : '';
    if (/^step \d+$/i.test(title)) {
      if (/^Running: /.test(body)) {
        item.className = 'vx-cmd';
        item.innerHTML = '';
        item.appendChild(el('span', 'vx-n', title.replace(/\D/g, '')));
        item.appendChild(el('code')).textContent = body.replace(/^Running: /, '');
      } else {
        item.className = 'vx-out' + (state === 'error' ? ' err' : '');
        item.innerHTML = '';
        item.appendChild(el('pre')).textContent = body.trim() || '(no output)';
      }
      return;
    }
    item.className = 'vx-note' + (state ? ' ' + state : '');
    item.innerHTML = '';
    var text = body.trim()
      .replace(/^Saved this job to memory\.md\.$/, 'Saved to memory.')
      .replace(/^Step limit reached\.$/, 'Hit the step limit before finishing.')
      .replace(/^Stopped by the user\.$/, 'Stopped.');
    item.textContent = (title && !/^(fetch|search|memory|stopped|limit|error|cancelled)$/i.test(title) ? title + ': ' : '') + text;
  }
  new MutationObserver(function (muts) {
    muts.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1 && n.classList.contains('activity-item')) tidy(n); }); });
    panel.classList.toggle('vx-has-steps', !!activity.children.length);
  }).observe(activity, { childList: true });

  // Strip boilerplate openers/closers from web-mode answers too.
  var clean = window.ComputerUseCore && window.ComputerUseCore.cleanAnswer;
  new MutationObserver(function () {
    var a = output.querySelector('.answer'); if (!a || !clean || a.dataset.vx) return;
    a.dataset.vx = '1';
    var ps = a.querySelectorAll('p');
    [ps[0], ps[ps.length - 1]].forEach(function (p) {
      if (!p) return;
      var c = clean(p.textContent);
      if (!c) p.remove(); else if (c !== p.textContent.trim()) p.textContent = c;
    });
    panel.classList.toggle('vx-has-answer', !!output.textContent.trim());
  }).observe(output, { childList: true, subtree: true });
})();
