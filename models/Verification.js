const db = require('../database/db');
const crypto = require('crypto');

const VerificationModel = {
    // Create verification token
    create: (phoneNumberId) => {
        const token = crypto.randomBytes(32).toString('hex');
        // Store expiration time in UTC ISO format
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        
        console.log(`📝 Creating verification token for phone ${phoneNumberId}, expires: ${expiresAt}`);
        
        // Revoke any existing pending verifications
        const revokeStmt = db.prepare(`
            DELETE FROM verifications 
            WHERE phone_number_id = ? AND verified_at IS NULL
        `);
        revokeStmt.run(phoneNumberId);
        
        const stmt = db.prepare(`
            INSERT INTO verifications (phone_number_id, token, expires_at)
            VALUES (?, ?, ?)
        `);
        const result = stmt.run(phoneNumberId, token, expiresAt);
        return { id: result.lastInsertRowid, token, expiresAt };
    },

    // Find by token (returns verification regardless of is_used status)
    findByToken: (token) => {
        console.log(`🔍 Looking for token: ${token.substring(0, 10)}...`);
        
        const stmt = db.prepare(`
            SELECT v.*, pn.phone_number, pn.user_id, u.email
            FROM verifications v
            JOIN phone_numbers pn ON v.phone_number_id = pn.id
            JOIN users u ON pn.user_id = u.id
            WHERE v.token = ?
        `);
        const verification = stmt.get(token);
        
        if (!verification) {
            console.log(`❌ Token not found in database`);
            return null;
        }
        
        console.log(`📝 Token found, verified_at: ${verification.verified_at}, expires_at: ${verification.expires_at}`);
        return verification;
    },

    // Check if token is valid (not used and not expired)
    isTokenValid: (verification) => {
        if (!verification) return false;
        
        // Check if already verified/used
        if (verification.verified_at) {
            console.log(`❌ Token already used at ${verification.verified_at}`);
            return false;
        }
        
        // Check expiration
        const expiresAt = new Date(verification.expires_at);
        const now = new Date();
        
        console.log(`📝 Now: ${now.toISOString()}, Expires: ${expiresAt.toISOString()}`);
        
        if (now > expiresAt) {
            console.log(`❌ Token expired`);
            return false;
        }
        
        console.log(`✅ Token is valid`);
        return true;
    },

    // Mark as verified
    markVerified: (token) => {
        const stmt = db.prepare(`
            UPDATE verifications 
            SET verified_at = CURRENT_TIMESTAMP
            WHERE token = ?
        `);
        return stmt.run(token);
    },

    // Get pending verifications for phone number
    getPending: (phoneNumberId) => {
        const stmt = db.prepare(`
            SELECT * FROM verifications 
            WHERE phone_number_id = ? 
            AND verified_at IS NULL 
            AND expires_at > datetime('now')
        `);
        return stmt.get(phoneNumberId);
    },

    // Cleanup expired verifications
    cleanupExpired: () => {
        const stmt = db.prepare(`
            DELETE FROM verifications 
            WHERE expires_at < datetime('now') AND verified_at IS NULL
        `);
        return stmt.run();
    }
};

module.exports = VerificationModel;
