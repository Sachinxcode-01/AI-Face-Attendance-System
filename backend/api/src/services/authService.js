const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const passwordService = require('../modules/auth/credentials/password.service');

dotenv.config();

const SECRET_KEY = process.env.JWT_SECRET || process.env.SECRET_KEY;
if (!SECRET_KEY || SECRET_KEY.trim() === '') {
  throw new Error("CRITICAL SECURITY ERROR: SECRET_KEY/JWT_SECRET environment variable is missing.");
}
const EXPIRE_MINUTES = parseInt(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || "15", 10);

class AuthService {
  static async hashPassword(password) {
    return passwordService.hashPassword(password);
  }

  static async verifyPassword(plainPassword, hashedPassword) {
    return passwordService.verifyPassword(plainPassword, hashedPassword);
  }

  static createAccessToken(payload, expiresDeltaMinutes = null) {
    const minutes = expiresDeltaMinutes !== null ? expiresDeltaMinutes : EXPIRE_MINUTES;
    const expiresIn = minutes * 60; // in seconds
    
    const crypto = require('crypto');
    const enrichedPayload = {
      ...payload,
      jti: crypto.randomUUID()
    };
    
    return jwt.sign(enrichedPayload, SECRET_KEY, { expiresIn });
  }

  static decodeToken(token) {
    try {
      return jwt.verify(token, SECRET_KEY);
    } catch (error) {
      return null;
    }
  }
}

module.exports = AuthService;
