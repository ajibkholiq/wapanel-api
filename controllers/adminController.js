const { UserModel, ApiKeyModel, PhoneNumberModel, AdminSettingsModel } = require('../models');
const adminSessionManager = require('../utils/adminSessionManager');
const sessionManager = require('../utils/sessionManager');

// Get all users
exports.getUsers = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        
        const result = UserModel.getAll(page, limit);
        
        res.json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('❌ Get users error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil daftar user'
        });
    }
};

// Get user details
exports.getUserDetails = async (req, res) => {
    try {
        const { userId } = req.params;
        
        const user = UserModel.findById(parseInt(userId));
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User tidak ditemukan'
            });
        }

        const phones = PhoneNumberModel.getUserPhones(parseInt(userId));
        const apiKeys = ApiKeyModel.getUserKeys(parseInt(userId));

        res.json({
            success: true,
            user,
            phones,
            apiKeys
        });
    } catch (error) {
        console.error('❌ Get user details error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil detail user'
        });
    }
};

// Toggle user active status
exports.toggleUserStatus = async (req, res) => {
    try {
        const { userId } = req.params;
        
        const user = UserModel.findById(parseInt(userId));
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User tidak ditemukan'
            });
        }

        // Prevent admin from deactivating themselves
        if (user.id === req.user.id) {
            return res.status(400).json({
                success: false,
                message: 'Tidak dapat mengubah status akun sendiri'
            });
        }

        UserModel.update(parseInt(userId), { is_active: !user.is_active });

        res.json({
            success: true,
            message: user.is_active ? 'User dinonaktifkan' : 'User diaktifkan'
        });
    } catch (error) {
        console.error('❌ Toggle user status error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengubah status user'
        });
    }
};

// Change user role (admin only)
exports.changeUserRole = async (req, res) => {
    try {
        const { userId } = req.params;
        const { role } = req.body;
        
        // Validate role
        if (!role || !['user', 'admin'].includes(role)) {
            return res.status(400).json({
                success: false,
                message: 'Role harus "user" atau "admin"'
            });
        }

        const user = UserModel.findById(parseInt(userId));
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User tidak ditemukan'
            });
        }

        // Prevent admin from changing their own role
        if (user.id === req.user.id) {
            return res.status(400).json({
                success: false,
                message: 'Tidak dapat mengubah role akun sendiri'
            });
        }

        // Update role
        UserModel.update(parseInt(userId), { role });

        res.json({
            success: true,
            message: `Role user berhasil diubah menjadi ${role}`,
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                role: role
            }
        });
    } catch (error) {
        console.error('❌ Change user role error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengubah role user'
        });
    }
};

// Update user
exports.updateUser = async (req, res) => {
    try {
        const { userId } = req.params;
        const { is_active, role } = req.body;
        
        const user = UserModel.findById(parseInt(userId));
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User tidak ditemukan'
            });
        }

        // Prevent admin from modifying themselves
        if (user.id === req.user.id) {
            return res.status(400).json({
                success: false,
                message: 'Tidak dapat mengubah akun sendiri'
            });
        }

        const updates = {};
        if (is_active !== undefined) updates.is_active = is_active;
        if (role !== undefined && ['user', 'admin'].includes(role)) updates.role = role;

        if (Object.keys(updates).length > 0) {
            UserModel.update(parseInt(userId), updates);
        }

        res.json({
            success: true,
            message: 'User berhasil diupdate'
        });
    } catch (error) {
        console.error('❌ Update user error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal update user'
        });
    }
};

// Set user rate limit
exports.setUserRateLimit = async (req, res) => {
    try {
        const { userId } = req.params;
        const { rateLimit } = req.body;

        if (!rateLimit || rateLimit < 1) {
            return res.status(400).json({
                success: false,
                message: 'Rate limit harus lebih dari 0'
            });
        }

        // Update all user's API keys
        const keys = ApiKeyModel.getUserKeys(parseInt(userId));
        for (const key of keys) {
            ApiKeyModel.updateRateLimit(key.id, rateLimit);
        }

        res.json({
            success: true,
            message: `Rate limit diubah menjadi ${rateLimit} req/min untuk ${keys.length} API key`
        });
    } catch (error) {
        console.error('❌ Set rate limit error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengubah rate limit'
        });
    }
};

// Delete user
exports.deleteUser = async (req, res) => {
    try {
        const { userId } = req.params;
        
        const user = UserModel.findById(parseInt(userId));
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User tidak ditemukan'
            });
        }

        if (user.id === req.user.id) {
            return res.status(400).json({
                success: false,
                message: 'Tidak dapat menghapus akun sendiri'
            });
        }

        if (user.role === 'admin') {
            return res.status(400).json({
                success: false,
                message: 'Tidak dapat menghapus admin'
            });
        }

        // Delete all user sessions
        const phones = PhoneNumberModel.getUserPhones(parseInt(userId));
        for (const phone of phones) {
            await sessionManager.deleteSession(parseInt(userId), phone.phone_number);
        }

        // Delete user (cascade will delete phones, api keys, etc)
        UserModel.delete(parseInt(userId));

        res.json({
            success: true,
            message: 'User berhasil dihapus'
        });
    } catch (error) {
        console.error('❌ Delete user error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal menghapus user'
        });
    }
};

// Get admin WhatsApp session status
exports.getAdminSessionStatus = async (req, res) => {
    try {
        const status = adminSessionManager.getStatus();
        res.json({
            success: true,
            ...status
        });
    } catch (error) {
        console.error('❌ Get admin session status error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil status admin session'
        });
    }
};

// Start admin WhatsApp session
exports.startAdminSession = async (req, res) => {
    try {
        const io = req.app.get('io');
        await adminSessionManager.connect();
        
        res.json({
            success: true,
            message: 'Admin session dimulai'
        });
    } catch (error) {
        console.error('❌ Start admin session error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal memulai admin session',
            error: error.message
        });
    }
};

// Get admin QR code
exports.getAdminQR = async (req, res) => {
    try {
        const qr = adminSessionManager.getQRCode();
        
        if (!qr) {
            return res.status(404).json({
                success: false,
                message: 'QR code tidak tersedia'
            });
        }

        res.json({
            success: true,
            qr
        });
    } catch (error) {
        console.error('❌ Get admin QR error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil QR code'
        });
    }
};

// Force reconnect admin session
exports.reconnectAdminSession = async (req, res) => {
    try {
        await adminSessionManager.forceReconnect();
        
        res.json({
            success: true,
            message: 'Admin session reconnecting'
        });
    } catch (error) {
        console.error('❌ Reconnect admin session error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal reconnect admin session',
            error: error.message
        });
    }
};

// Logout admin session
exports.logoutAdminSession = async (req, res) => {
    try {
        await adminSessionManager.logout();
        
        res.json({
            success: true,
            message: 'Admin session logged out'
        });
    } catch (error) {
        console.error('❌ Logout admin session error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal logout admin session',
            error: error.message
        });
    }
};

// Get/Set admin settings
exports.getSettings = async (req, res) => {
    try {
        const settings = AdminSettingsModel.getAll();
        
        // Hide sensitive settings
        if (settings.smtp_pass) {
            settings.smtp_pass = '********';
        }
        
        res.json({
            success: true,
            settings
        });
    } catch (error) {
        console.error('❌ Get settings error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil settings'
        });
    }
};

exports.updateSettings = async (req, res) => {
    try {
        const { settings } = req.body;
        
        if (!settings || typeof settings !== 'object') {
            return res.status(400).json({
                success: false,
                message: 'Settings tidak valid'
            });
        }

        for (const [key, value] of Object.entries(settings)) {
            if (value !== undefined && value !== '') {
                AdminSettingsModel.set(key, value);
            }
        }

        res.json({
            success: true,
            message: 'Settings berhasil diupdate'
        });
    } catch (error) {
        console.error('❌ Update settings error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal update settings'
        });
    }
};

// Get all phone numbers (admin view)
exports.getAllPhones = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        
        const result = PhoneNumberModel.getAll(page, limit);
        
        res.json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('❌ Get all phones error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil daftar nomor telepon'
        });
    }
};

// Get all API keys (admin view)
exports.getAllApiKeys = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        
        const result = ApiKeyModel.getAll(page, limit);
        
        res.json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('❌ Get all API keys error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil daftar API key'
        });
    }
};

// Update API key rate limit (admin - by ID, without knowing the key)
exports.updateApiKeyRateLimit = async (req, res) => {
    try {
        const { keyId } = req.params;
        const { rateLimit } = req.body;

        if (!rateLimit || rateLimit < 1 || rateLimit > 10000) {
            return res.status(400).json({
                success: false,
                message: 'Rate limit harus antara 1 - 10000'
            });
        }

        const key = ApiKeyModel.findById(parseInt(keyId));
        if (!key) {
            return res.status(404).json({
                success: false,
                message: 'API key tidak ditemukan'
            });
        }

        ApiKeyModel.updateRateLimit(parseInt(keyId), parseInt(rateLimit));

        res.json({
            success: true,
            message: `Rate limit berhasil diubah menjadi ${rateLimit} req/min`
        });
    } catch (error) {
        console.error('❌ Update API key rate limit error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengubah rate limit',
            error: error.message
        });
    }
};

// Toggle API key status (admin)
exports.toggleApiKeyStatus = async (req, res) => {
    try {
        const { keyId } = req.params;

        const key = ApiKeyModel.findById(parseInt(keyId));
        if (!key) {
            return res.status(404).json({
                success: false,
                message: 'API key tidak ditemukan'
            });
        }

        const db = require('../database/db');
        const newStatus = key.is_active ? 0 : 1;
        db.prepare('UPDATE api_keys SET is_active = ? WHERE id = ?').run(newStatus, parseInt(keyId));

        res.json({
            success: true,
            message: key.is_active ? 'API key dinonaktifkan' : 'API key diaktifkan'
        });
    } catch (error) {
        console.error('❌ Toggle API key status error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengubah status API key',
            error: error.message
        });
    }
};

// Delete API key (admin)
exports.deleteApiKey = async (req, res) => {
    try {
        const { keyId } = req.params;

        const key = ApiKeyModel.findById(parseInt(keyId));
        if (!key) {
            return res.status(404).json({
                success: false,
                message: 'API key tidak ditemukan'
            });
        }

        const db = require('../database/db');
        db.prepare('DELETE FROM api_keys WHERE id = ?').run(parseInt(keyId));

        res.json({
            success: true,
            message: 'API key berhasil dihapus'
        });
    } catch (error) {
        console.error('❌ Delete API key error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal menghapus API key',
            error: error.message
        });
    }
};

// Dashboard stats
exports.getDashboardStats = async (req, res) => {
    try {
        const db = require('../database/db');
        
        const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users WHERE role = ?').get('user').count;
        const activeUsers = db.prepare('SELECT COUNT(*) as count FROM users WHERE role = ? AND is_active = 1').get('user').count;
        const totalPhones = db.prepare('SELECT COUNT(*) as count FROM phone_numbers').get().count;
        const verifiedPhones = db.prepare('SELECT COUNT(*) as count FROM phone_numbers WHERE is_verified = 1').get().count;
        const activePhones = db.prepare('SELECT COUNT(*) as count FROM phone_numbers WHERE status = ?').get('active').count;
        const totalApiKeys = db.prepare('SELECT COUNT(*) as count FROM api_keys').get().count;
        const activeApiKeys = db.prepare('SELECT COUNT(*) as count FROM api_keys WHERE is_active = 1').get().count;
        
        const adminSessionStatus = adminSessionManager.getStatus();

        res.json({
            success: true,
            stats: {
                users: { total: totalUsers, active: activeUsers },
                phones: { total: totalPhones, verified: verifiedPhones, active: activePhones },
                apiKeys: { total: totalApiKeys, active: activeApiKeys },
                adminSession: adminSessionStatus
            }
        });
    } catch (error) {
        console.error('❌ Get dashboard stats error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil statistik dashboard'
        });
    }
};
