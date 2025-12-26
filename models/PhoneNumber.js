const db = require('../database/db');
const crypto = require('crypto');

// Helper function to normalize phone numbers consistently
const normalizePhoneNumber = (phoneNumber) => {
    let normalized = phoneNumber.replace(/\D/g, '');
    // Handle Indonesian numbers - convert leading 0 to 62
    if (normalized.startsWith('0')) {
        normalized = '62' + normalized.substring(1);
    } else if (!normalized.startsWith('62') && normalized.length <= 12) {
        // If no country code and looks like local, assume Indonesia
        normalized = '62' + normalized;
    }
    return normalized;
};

const PhoneNumberModel = {
    // Find by phone number only (tanpa userId)
    findByPhone: (phoneNumber) => {
        const normalized = normalizePhoneNumber(phoneNumber);
        const stmt = db.prepare('SELECT * FROM phone_numbers WHERE phone_number = ?');
        return stmt.get(normalized);
    },
    // Create phone number entry
    create: (userId, phoneNumber) => {
        const normalized = normalizePhoneNumber(phoneNumber);
        
        const stmt = db.prepare(`
            INSERT INTO phone_numbers (user_id, phone_number)
            VALUES (?, ?)
        `);
        try {
            const result = stmt.run(userId, normalized);
            return { id: result.lastInsertRowid, phone_number: normalized };
        } catch (error) {
            if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
                throw new Error('Nomor telepon sudah terdaftar');
            }
            throw error;
        }
    },

    // Find by ID
    findById: (id) => {
        const stmt = db.prepare('SELECT * FROM phone_numbers WHERE id = ?');
        return stmt.get(id);
    },

    // Find by user and phone number
    findByUserAndPhone: (userId, phoneNumber) => {
        const normalized = normalizePhoneNumber(phoneNumber);
        const stmt = db.prepare('SELECT * FROM phone_numbers WHERE user_id = ? AND phone_number = ?');
        return stmt.get(userId, normalized);
    },

    // Get user's phone numbers
    getUserPhones: (userId) => {
        const stmt = db.prepare(`
            SELECT * FROM phone_numbers 
            WHERE user_id = ?
            ORDER BY created_at DESC
        `);
        return stmt.all(userId);
    },

    // Update verification status
    verify: (id) => {
        const stmt = db.prepare(`
            UPDATE phone_numbers 
            SET is_verified = 1, status = 'active'
            WHERE id = ?
        `);
        return stmt.run(id);
    },

    // Update status
    updateStatus: (id, status) => {
        const stmt = db.prepare(`
            UPDATE phone_numbers 
            SET status = ?
            WHERE id = ?
        `);
        return stmt.run(status, id);
    },

    // Update session path
    updateSessionPath: (id, sessionPath) => {
        const stmt = db.prepare(`
            UPDATE phone_numbers 
            SET session_path = ?
            WHERE id = ?
        `);
        return stmt.run(sessionPath, id);
    },

    // Delete phone number
    delete: (id, userId) => {
        const stmt = db.prepare('DELETE FROM phone_numbers WHERE id = ? AND user_id = ?');
        return stmt.run(id, userId);
    },

    // Get all phone numbers (admin)
    getAll: (page = 1, limit = 20) => {
        const offset = (page - 1) * limit;
        const stmt = db.prepare(`
            SELECT pn.*, u.email, u.name as user_name
            FROM phone_numbers pn
            JOIN users u ON pn.user_id = u.id
            ORDER BY pn.created_at DESC 
            LIMIT ? OFFSET ?
        `);
        const countStmt = db.prepare('SELECT COUNT(*) as total FROM phone_numbers');
        
        return {
            phones: stmt.all(limit, offset),
            total: countStmt.get().total,
            page,
            limit
        };
    },

    // Get verified and active phone numbers for user
    getActivePhones: (userId) => {
        const stmt = db.prepare(`
            SELECT * FROM phone_numbers 
            WHERE user_id = ? AND is_verified = 1 AND status = 'active'
        `);
        return stmt.all(userId);
    }
};

module.exports = PhoneNumberModel;
