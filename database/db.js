const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// Ensure database directory exists
const dbDir = path.join(__dirname, '../data');
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(path.join(dbDir, 'whatsapp_api.db'));

// Enable foreign keys
db.pragma('foreign_keys = ON');

// Initialize database schema
const initDatabase = () => {
    // Users table
    db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            name TEXT NOT NULL,
            role TEXT DEFAULT 'user' CHECK (role IN ('admin', 'user')),
            is_active INTEGER DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // Refresh tokens table
    db.exec(`
        CREATE TABLE IF NOT EXISTS refresh_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            token_hash TEXT NOT NULL,
            device_info TEXT,
            ip_address TEXT,
            expires_at DATETIME NOT NULL,
            revoked_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    `);

    // API Keys table - each key is tied to a specific phone number
    db.exec(`
        CREATE TABLE IF NOT EXISTS api_keys (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            phone_number_id INTEGER NOT NULL,
            key TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            is_active INTEGER DEFAULT 1,
            rate_limit INTEGER DEFAULT 100,
            requests_count INTEGER DEFAULT 0,
            reset_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (phone_number_id) REFERENCES phone_numbers(id) ON DELETE CASCADE
        )
    `);

    // Migration: Add phone_number_id column if not exists (for existing databases)
    try {
        db.exec(`ALTER TABLE api_keys ADD COLUMN phone_number_id INTEGER REFERENCES phone_numbers(id) ON DELETE CASCADE`);
        console.log('📦 Migration: Added phone_number_id column to api_keys');
    } catch (e) {
        // Column already exists, ignore
    }

    // Phone numbers table
    db.exec(`
        CREATE TABLE IF NOT EXISTS phone_numbers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            phone_number TEXT NOT NULL,
            is_verified INTEGER DEFAULT 0,
            session_path TEXT,
            status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'disconnected')),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            UNIQUE(user_id, phone_number)
        )
    `);

    // Verifications table
    db.exec(`
        CREATE TABLE IF NOT EXISTS verifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            phone_number_id INTEGER NOT NULL,
            token TEXT UNIQUE NOT NULL,
            expires_at DATETIME NOT NULL,
            verified_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (phone_number_id) REFERENCES phone_numbers(id) ON DELETE CASCADE
        )
    `);

    // Admin settings table
    db.exec(`
        CREATE TABLE IF NOT EXISTS admin_settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            key TEXT UNIQUE NOT NULL,
            value TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // Rate limit logs table
    db.exec(`
        CREATE TABLE IF NOT EXISTS rate_limit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            api_key_id INTEGER NOT NULL,
            endpoint TEXT,
            count INTEGER DEFAULT 1,
            window_start DATETIME NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE CASCADE
        )
    `);

    // API Usage Logs table - detailed logging for each API request
    db.exec(`
        CREATE TABLE IF NOT EXISTS api_usage_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            api_key_id INTEGER NOT NULL,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            status_code INTEGER,
            response_time_ms INTEGER,
            ip_address TEXT,
            user_agent TEXT,
            request_body TEXT,
            error_message TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE CASCADE
        )
    `);

    // Create indexes for better performance
    db.exec(`
        CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);
        CREATE INDEX IF NOT EXISTS idx_refresh_tokens_token_hash ON refresh_tokens(token_hash);
        CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(user_id);
        CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys(key);
        CREATE INDEX IF NOT EXISTS idx_phone_numbers_user_id ON phone_numbers(user_id);
        CREATE INDEX IF NOT EXISTS idx_verifications_token ON verifications(token);
        CREATE INDEX IF NOT EXISTS idx_api_usage_logs_api_key_id ON api_usage_logs(api_key_id);
        CREATE INDEX IF NOT EXISTS idx_api_usage_logs_created_at ON api_usage_logs(created_at);
    `);

    // Seed default admin if not exists
    seedDefaultAdmin();

    console.log('✅ Database initialized successfully');
};

// Seed default admin account
const seedDefaultAdmin = () => {
    const bcrypt = require('bcrypt');
    
    const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@admin.com');
    
    if (!existingAdmin) {
        const passwordHash = bcrypt.hashSync('admin123', 10);
        
        db.prepare(`
            INSERT INTO users (email, password_hash, name, role, is_active)
            VALUES (?, ?, ?, ?, ?)
        `).run('admin@admin.com', passwordHash, 'Administrator', 'admin', 1);
        
        console.log('👤 Default admin created:');
        console.log('   Email: admin@admin.com');
        console.log('   Password: admin123');
    }
};

// Initialize on first import
initDatabase();

module.exports = db;
