'use strict';
// Pure scheduling helpers for the background data poller (no I/O).
const crypto = require('crypto');

function hashText(text) {
  return crypto.createHash('sha256').update(String(text == null ? '' : text)).digest('hex');
}

function isValidUrl(u) {
  try { const x = new URL(String(u)); return x.protocol === 'http:' || x.protocol === 'https:'; }
  catch { return false; }
}

function normalizeJob(raw) {
  const j = raw && typeof raw === 'object' ? raw : {};
  const intervalMinutes = Math.min(1440, Math.max(1, Number(j.intervalMinutes) || 0));
  return {
    id: String(j.id || crypto.randomBytes(8).toString('hex')),
    userId: String(j.userId || ''),
    token: String(j.token || ''),
    url: String(j.url || ''),
    format: j.format === 'csv' ? 'csv' : 'json',
    intervalMinutes,
    lastPolledAt: Number(j.lastPolledAt || 0),
    lastHash: j.lastHash || null,
    lastStatus: j.lastStatus || 'new',
    lastError: j.lastError || null,
    lastFetchedAt: Number(j.lastFetchedAt || 0),
    sample: j.sample || null,
  };
}

function dueJobs(jobs, now) {
  return (Array.isArray(jobs) ? jobs : []).map(normalizeJob)
    .filter((j) => j.url && isValidUrl(j.url) && (now - j.lastPolledAt) >= j.intervalMinutes * 60000);
}

function nextPollAt(job, now) {
  const j = normalizeJob(job);
  if (!j.url || !isValidUrl(j.url)) return null;
  return j.lastPolledAt + j.intervalMinutes * 60000;
}

module.exports = { hashText, isValidUrl, normalizeJob, dueJobs, nextPollAt };
