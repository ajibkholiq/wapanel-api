const db = require('../database/db');
const crypto = require('crypto');

const RefreshTokenModel = {
    // Create refresh token
    create: (userId, token, deviceInfo, ipAddress, expiresAt) => {
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const stmt = db.prepare(`
            INSERT INTO refresh_tokens (user_id, token_hash, device_info, ip_address, expires_at)
            VALUES (?, ?, ?, ?, ?)
        `);
        const result = stmt.run(userId, tokenHash, deviceInfo, ipAddress, expiresAt);
        return result.lastInsertRowid;
    },

    // Find by token
    findByToken: (token) => {
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const stmt = db.prepare(`
            SELECT rt.*, u.email, u.role, u.is_active 
            FROM refresh_tokens rt
            JOIN users u ON rt.user_id = u.id
            WHERE rt.token_hash = ? AND rt.revoked_at IS NULL AND rt.expires_at > datetime('now')
        `);
        return stmt.get(tokenHash);
    },

    // Revoke token
    revoke: (token) => {
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const stmt = db.prepare(`
            UPDATE refresh_tokens 
            SET revoked_at = CURRENT_TIMESTAMP 
            WHERE token_hash = ?
        `);
        return stmt.run(tokenHash);
    },

    // Revoke all user tokens (logout all devices)
    revokeAllUserTokens: (userId) => {
        const stmt = db.prepare(`
            UPDATE refresh_tokens 
            SET revoked_at = CURRENT_TIMESTAMP 
            WHERE user_id = ? AND revoked_at IS NULL
        `);
        return stmt.run(userId);
    },

    // Revoke specific session by ID
    revokeById: (id, userId) => {
        const stmt = db.prepare(`
            UPDATE refresh_tokens 
            SET revoked_at = CURRENT_TIMESTAMP 
            WHERE id = ? AND user_id = ?
        `);
        return stmt.run(id, userId);
    },

    // Get user's active sessions
    getUserSessions: (userId) => {
        const stmt = db.prepare(`
            SELECT id, device_info, ip_address, created_at, expires_at
            FROM refresh_tokens 
            WHERE user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')
            ORDER BY created_at DESC
        `);
        return stmt.all(userId);
    },

    // Cleanup expired tokens
    cleanupExpired: () => {
        const stmt = db.prepare(`
            DELETE FROM refresh_tokens 
            WHERE expires_at < datetime('now') OR revoked_at IS NOT NULL
        `);
        return stmt.run();
    }
};

module.exports = RefreshTokenModel;
