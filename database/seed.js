const db = require('./db');
const bcrypt = require('bcrypt');

async function seedAdmin() {
    console.log('🌱 Seeding database...');
    
    // Check if admin already exists
    const existingAdmin = db.prepare('SELECT * FROM users WHERE email = ?').get('admin@admin.com');
    
    if (existingAdmin) {
        console.log('✅ Admin user already exists');
        console.log('📧 Email: admin@admin.com');
        console.log('🔑 Password: admin123');
        return;
    }
    
    // Create admin user
    const hashedPassword = await bcrypt.hash('admin123', 10);
    
    db.prepare(`
        INSERT INTO users (name, email, password, role, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `).run('Administrator', 'admin@admin.com', hashedPassword, 'admin', 1);
    
    console.log('✅ Admin user created successfully!');
    console.log('');
    console.log('=================================');
    console.log('   DEFAULT ADMIN CREDENTIALS');
    console.log('=================================');
    console.log('📧 Email: admin@admin.com');
    console.log('🔑 Password: admin123');
    console.log('=================================');
    console.log('');
    console.log('⚠️  PENTING: Ganti password setelah login pertama!');
}

seedAdmin().then(() => {
    console.log('🌱 Seeding completed!');
    process.exit(0);
}).catch(err => {
    console.error('❌ Seeding error:', err);
    process.exit(1);
});
