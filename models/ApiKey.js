const db = require('../database/db');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');

const ApiKeyModel = {
    // Generate new API key for specific phone number (default rate limit: 10)
    generate: (userId, phoneNumberId, name) => {
        const key = `wa_${uuidv4().replace(/-/g, '')}`;
        const stmt = db.prepare(`
            INSERT INTO api_keys (user_id, phone_number_id, key, name, rate_limit, reset_at)
            VALUES (?, ?, ?, ?, 10, datetime('now'))
        `);
        const result = stmt.run(userId, phoneNumberId, key, name);
        return { id: result.lastInsertRowid, key };
    },

    // Find by key with phone number info
    findByKey: (key) => {
        const stmt = db.prepare(`
            SELECT ak.*, u.email, u.is_active as user_active, 
                   pn.phone_number, pn.is_verified as phone_verified, pn.status as phone_status
            FROM api_keys ak
            JOIN users u ON ak.user_id = u.id
            LEFT JOIN phone_numbers pn ON ak.phone_number_id = pn.id
            WHERE ak.key = ? AND ak.is_active = 1
        `);
        return stmt.get(key);
    },

    // Find by ID
    findById: (id) => {
        const stmt = db.prepare('SELECT * FROM api_keys WHERE id = ?');
        return stmt.get(id);
    },

    // Get user's API keys with phone info
    getUserKeys: (userId) => {
        const stmt = db.prepare(`
            SELECT ak.id, ak.key, ak.name, ak.is_active, ak.rate_limit, 
                   ak.requests_count, ak.reset_at, ak.created_at, ak.phone_number_id,
                   pn.phone_number
            FROM api_keys ak
            LEFT JOIN phone_numbers pn ON ak.phone_number_id = pn.id
            WHERE ak.user_id = ?
            ORDER BY ak.created_at DESC
        `);
        return stmt.all(userId);
    },

    // Get API keys for specific phone number
    getKeysForPhone: (phoneNumberId) => {
        const stmt = db.prepare(`
            SELECT id, key, name, is_active, rate_limit, requests_count, reset_at, created_at
            FROM api_keys 
            WHERE phone_number_id = ?
            ORDER BY created_at DESC
        `);
        return stmt.all(phoneNumberId);
    },

    // Update request count
    incrementRequestCount: (id) => {
        const stmt = db.prepare(`
            UPDATE api_keys 
            SET requests_count = requests_count + 1 
            WHERE id = ?
        `);
        return stmt.run(id);
    },

    // Reset request count
    resetRequestCount: (id) => {
        const stmt = db.prepare(`
            UPDATE api_keys 
            SET requests_count = 0, reset_at = datetime('now')
            WHERE id = ?
        `);
        return stmt.run(id);
    },

    // Update rate limit (admin)
    updateRateLimit: (id, rateLimit) => {
        const stmt = db.prepare(`
            UPDATE api_keys 
            SET rate_limit = ?
            WHERE id = ?
        `);
        return stmt.run(rateLimit, id);
    },

    // Deactivate API key
    deactivate: (id, userId) => {
        const stmt = db.prepare(`
            UPDATE api_keys 
            SET is_active = 0 
            WHERE id = ? AND user_id = ?
        `);
        return stmt.run(id, userId);
    },

    // Delete API key
    delete: (id, userId) => {
        const stmt = db.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?');
        return stmt.run(id, userId);
    },

    // Get all API keys (admin)
    getAll: (page = 1, limit = 20) => {
        const offset = (page - 1) * limit;
        const stmt = db.prepare(`
            SELECT ak.*, u.email, u.name as user_name, pn.phone_number
            FROM api_keys ak
            JOIN users u ON ak.user_id = u.id
            LEFT JOIN phone_numbers pn ON ak.phone_number_id = pn.id
            ORDER BY ak.created_at DESC 
            LIMIT ? OFFSET ?
        `);
        const countStmt = db.prepare('SELECT COUNT(*) as total FROM api_keys');
        
        return {
            keys: stmt.all(limit, offset),
            total: countStmt.get().total,
            page,
            limit
        };
    },

    // Check if API key belongs to phone number
    validateKeyForPhone: (key, phoneNumber) => {
        const stmt = db.prepare(`
            SELECT ak.*, pn.phone_number
            FROM api_keys ak
            JOIN phone_numbers pn ON ak.phone_number_id = pn.id
            WHERE ak.key = ? AND pn.phone_number = ? AND ak.is_active = 1
        `);
        return stmt.get(key, phoneNumber);
    }
};

module.exports = ApiKeyModel;
