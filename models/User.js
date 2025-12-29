const db = require('../database/db');
const bcrypt = require('bcrypt');

const SALT_ROUNDS = 10;

const UserModel = {
    // Create new user
    create: (email, password, name, role = 'user') => {
        const passwordHash = bcrypt.hashSync(password, SALT_ROUNDS);
        const stmt = db.prepare(`
            INSERT INTO users (email, password_hash, name, role)
            VALUES (?, ?, ?, ?)
        `);
        const result = stmt.run(email.toLowerCase(), passwordHash, name, role);
        return result.lastInsertRowid;
    },

    // Find user by email
    findByEmail: (email) => {
        const stmt = db.prepare('SELECT * FROM users WHERE email = ?');
        return stmt.get(email.toLowerCase());
    },

    // Find user by ID
    findById: (id) => {
        const stmt = db.prepare('SELECT id, email, name, role, is_active, created_at FROM users WHERE id = ?');
        return stmt.get(id);
    },

    // Verify password
    verifyPassword: (password, hash) => {
        return bcrypt.compareSync(password, hash);
    },

    // Update user
    update: (id, data) => {
        const fields = [];
        const values = [];
        
        if (data.name) {
            fields.push('name = ?');
            values.push(data.name);
        }
        if (data.email) {
            fields.push('email = ?');
            values.push(data.email.toLowerCase());
        }
        if (data.password) {
            fields.push('password_hash = ?');
            values.push(bcrypt.hashSync(data.password, SALT_ROUNDS));
        }
        if (typeof data.is_active !== 'undefined') {
            fields.push('is_active = ?');
            values.push(data.is_active ? 1 : 0);
        }
        if (data.role && ['user', 'admin'].includes(data.role)) {
            fields.push('role = ?');
            values.push(data.role);
        }
        
        if (fields.length === 0) {
            return { changes: 0 };
        }
        
        fields.push('updated_at = CURRENT_TIMESTAMP');
        values.push(id);

        const stmt = db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`);
        return stmt.run(...values);
    },

    // Get all users (admin)
    getAll: (page = 1, limit = 20) => {
        const offset = (page - 1) * limit;
        const stmt = db.prepare(`
            SELECT 
                u.id, u.email, u.name, u.role, u.is_active, u.created_at,
                (SELECT COUNT(*) FROM phone_numbers pn WHERE pn.user_id = u.id) AS phone_count,
                (SELECT COUNT(*) FROM api_keys ak WHERE ak.user_id = u.id) AS api_key_count
            FROM users u
            ORDER BY u.created_at DESC 
            LIMIT ? OFFSET ?
        `);
        const countStmt = db.prepare('SELECT COUNT(*) as total FROM users');
        
        return {
            users: stmt.all(limit, offset),
            total: countStmt.get().total,
            page,
            limit
        };
    },

    // Delete user
    delete: (id) => {
        const stmt = db.prepare('DELETE FROM users WHERE id = ?');
        return stmt.run(id);
    },

    // Check if email exists
    emailExists: (email) => {
        const stmt = db.prepare('SELECT id FROM users WHERE email = ?');
        return !!stmt.get(email.toLowerCase());
    }
};

module.exports = UserModel;
