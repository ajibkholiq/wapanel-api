const db = require('../database/db');

const AdminSettingsModel = {
    // Get setting value
    get: (key) => {
        const stmt = db.prepare('SELECT value FROM admin_settings WHERE key = ?');
        const row = stmt.get(key);
        return row ? row.value : null;
    },

    // Set setting value
    set: (key, value) => {
        const stmt = db.prepare(`
            INSERT INTO admin_settings (key, value) 
            VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET 
                value = excluded.value,
                updated_at = CURRENT_TIMESTAMP
        `);
        return stmt.run(key, value);
    },

    // Get all settings
    getAll: () => {
        const stmt = db.prepare('SELECT key, value FROM admin_settings');
        const rows = stmt.all();
        return rows.reduce((acc, row) => {
            acc[row.key] = row.value;
            return acc;
        }, {});
    },

    // Delete setting
    delete: (key) => {
        const stmt = db.prepare('DELETE FROM admin_settings WHERE key = ?');
        return stmt.run(key);
    },

    // Default settings
    KEYS: {
        ADMIN_SESSION_ID: 'admin_session_id',
        ADMIN_PHONE: 'admin_phone',
        ADMIN_EMAIL: 'admin_email',
        DEFAULT_RATE_LIMIT: 'default_rate_limit',
        BASE_URL: 'base_url',
        SMTP_HOST: 'smtp_host',
        SMTP_PORT: 'smtp_port',
        SMTP_USER: 'smtp_user',
        SMTP_PASS: 'smtp_pass'
    }
};

module.exports = AdminSettingsModel;
