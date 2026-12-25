'use strict';
// Auth helpers: scrypt password hashing + opaque session tokens. No I/O.
const crypto = require('crypto');

function newToken() { return crypto.randomBytes(32).toString('hex'); }

function hashPassword(password, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  const a = Buffer.from(crypto.scryptSync(String(password), salt, 64).toString('hex'), 'hex');
  const b = Buffer.from(String(hash || ''), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sessionValid(session, now) {
  now = now || Date.now();
  return !!(session && session.username && (!session.exp || now < session.exp));
}

module.exports = { newToken, hashPassword, verifyPassword, sessionValid };
