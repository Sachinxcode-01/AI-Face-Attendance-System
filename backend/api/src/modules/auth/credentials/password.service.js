'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const MAX_CONCURRENT_VERIFICATIONS = 8;

let activeVerifications = 0;
const waitQueue = [];

function acquireSlot() {
  if (activeVerifications < MAX_CONCURRENT_VERIFICATIONS) {
    activeVerifications += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push(resolve);
  });
}

function releaseSlot() {
  const next = waitQueue.shift();
  if (next) {
    next();
  } else {
    activeVerifications = Math.max(0, activeVerifications - 1);
  }
}

function scryptAsync(password, salt, N, r, p, keylen) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(String(password), salt, SCRYPT_N, SCRYPT_R, SCRYPT_P, SCRYPT_KEYLEN);
  return `$scrypt$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

async function verifyPassword(plainPassword, storedHash) {
  if (!plainPassword || !storedHash || typeof storedHash !== 'string') return false;
  await acquireSlot();
  try {
    if (storedHash.startsWith('$scrypt$')) {
      const parts = storedHash.split('$');
      // ['', 'scrypt', 'N=...,r=...,p=...', '<salt>', '<hex>']
      if (parts.length !== 5) return false;
      const paramMap = Object.fromEntries(parts[2].split(',').map((kv) => kv.split('=')));
      const N = Number(paramMap.N) || SCRYPT_N;
      const r = Number(paramMap.r) || SCRYPT_R;
      const p = Number(paramMap.p) || SCRYPT_P;
      const salt = parts[3];
      const expectedHex = parts[4];
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const derived = await scryptAsync(String(plainPassword), salt, N, r, p, expectedBuf.length);
      return derived.length === expectedBuf.length && crypto.timingSafeEqual(derived, expectedBuf);
    }
    // Legacy bcrypt ($2a$, $2b$, $2y$)
    return await bcrypt.compare(String(plainPassword), storedHash);
  } finally {
    releaseSlot();
  }
}

function needsRehash(storedHash) {
  return typeof storedHash === 'string' && !storedHash.startsWith('$scrypt$');
}

// Constant-effort dummy verification to mitigate user-enumeration timing side-channels
const DUMMY_SALT = '00112233445566778899aabbccddeeff';
async function verifyDummy() {
  await acquireSlot();
  try {
    await scryptAsync('dummy_password_for_timing', DUMMY_SALT, SCRYPT_N, SCRYPT_R, SCRYPT_P, SCRYPT_KEYLEN);
  } finally {
    releaseSlot();
  }
}

module.exports = {
  hashPassword,
  verifyPassword,
  needsRehash,
  verifyDummy,
};
