const { ApiKeyModel, PhoneNumberModel, ApiUsageLogModel } = require('../models');
const { getRateLimitStatus } = require('../middleware/apiKeyAuth');

// Generate new API key for specific phone number
exports.generate = async (req, res) => {
    try {
        const { name, phoneNumberId } = req.body;
        const userId = req.user.id;

        if (!name) {
            return res.status(400).json({
                success: false,
                message: 'Nama API key wajib diisi'
            });
        }

        if (!phoneNumberId) {
            return res.status(400).json({
                success: false,
                message: 'Nomor telepon wajib dipilih'
            });
        }

        // Verify phone belongs to user and is verified
        const phone = PhoneNumberModel.findById(parseInt(phoneNumberId));
        
        if (!phone || phone.user_id !== userId) {
            return res.status(404).json({
                success: false,
                message: 'Nomor telepon tidak ditemukan'
            });
        }

        if (!phone.is_verified) {
            return res.status(400).json({
                success: false,
                message: 'Nomor telepon harus diverifikasi terlebih dahulu'
            });
        }

        const result = ApiKeyModel.generate(userId, parseInt(phoneNumberId), name);

        res.status(201).json({
            success: true,
            message: 'API key berhasil dibuat',
            apiKey: {
                id: result.id,
                key: result.key,
                name,
                phone_number: phone.phone_number
            }
        });
    } catch (error) {
        console.error('❌ Generate API key error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal membuat API key',
            error: error.message
        });
    }
};

// Get user's API keys
exports.getUserKeys = async (req, res) => {
    try {
        const keys = ApiKeyModel.getUserKeys(req.user.id);
        
        // Add rate limit status
        const keysWithStatus = keys.map(key => ({
            ...key,
            rateLimit: getRateLimitStatus(key.key)
        }));

        res.json({
            success: true,
            apiKeys: keysWithStatus
        });
    } catch (error) {
        console.error('❌ Get API keys error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil daftar API key'
        });
    }
};

// Revoke/Delete API key
exports.revoke = async (req, res) => {
    try {
        const { keyId } = req.params;
        const userId = req.user.id;

        const key = ApiKeyModel.findById(parseInt(keyId));
        
        if (!key) {
            return res.status(404).json({
                success: false,
                message: 'API key tidak ditemukan'
            });
        }

        if (key.user_id !== userId) {
            return res.status(403).json({
                success: false,
                message: 'Akses ditolak'
            });
        }

        ApiKeyModel.delete(parseInt(keyId), userId);

        res.json({
            success: true,
            message: 'API key berhasil dihapus'
        });
    } catch (error) {
        console.error('❌ Revoke API key error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal menghapus API key',
            error: error.message
        });
    }
};

// Toggle API key active status
exports.toggle = async (req, res) => {
    try {
        const { keyId } = req.params;
        const userId = req.user.id;

        const key = ApiKeyModel.findById(parseInt(keyId));
        
        if (!key || key.user_id !== userId) {
            return res.status(404).json({
                success: false,
                message: 'API key tidak ditemukan'
            });
        }

        if (key.is_active) {
            ApiKeyModel.deactivate(parseInt(keyId), userId);
        } else {
            // Reactivate
            const db = require('../database/db');
            db.prepare('UPDATE api_keys SET is_active = 1 WHERE id = ?').run(parseInt(keyId));
        }

        res.json({
            success: true,
            message: key.is_active ? 'API key dinonaktifkan' : 'API key diaktifkan'
        });
    } catch (error) {
        console.error('❌ Toggle API key error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengubah status API key',
            error: error.message
        });
    }
};

// Get usage logs for specific API key
exports.getUsageLogs = async (req, res) => {
    try {
        const { keyId } = req.params;
        const userId = req.user.id;
        const { page = 1, limit = 50, startDate, endDate } = req.query;

        const key = ApiKeyModel.findById(parseInt(keyId));
        
        if (!key || key.user_id !== userId) {
            return res.status(404).json({
                success: false,
                message: 'API key tidak ditemukan'
            });
        }

        const offset = (parseInt(page) - 1) * parseInt(limit);
        const logs = ApiUsageLogModel.getByApiKeyId(parseInt(keyId), {
            limit: parseInt(limit),
            offset,
            startDate,
            endDate
        });

        const total = ApiUsageLogModel.getCountByApiKeyId(parseInt(keyId), {
            startDate,
            endDate
        });

        res.json({
            success: true,
            logs,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total,
                totalPages: Math.ceil(total / parseInt(limit))
            }
        });
    } catch (error) {
        console.error('❌ Get usage logs error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil log penggunaan API',
            error: error.message
        });
    }
};

// Get usage statistics for specific API key
exports.getUsageStats = async (req, res) => {
    try {
        const { keyId } = req.params;
        const userId = req.user.id;
        const { days = 7 } = req.query;

        const key = ApiKeyModel.findById(parseInt(keyId));
        
        if (!key || key.user_id !== userId) {
            return res.status(404).json({
                success: false,
                message: 'API key tidak ditemukan'
            });
        }

        const stats = ApiUsageLogModel.getStatsByApiKeyId(parseInt(keyId), parseInt(days));
        const dailyUsage = ApiUsageLogModel.getDailyUsage(parseInt(keyId), parseInt(days));
        const endpointStats = ApiUsageLogModel.getEndpointStats(parseInt(keyId), parseInt(days));

        res.json({
            success: true,
            stats: {
                ...stats,
                avg_response_time: stats.avg_response_time ? Math.round(stats.avg_response_time) : 0
            },
            dailyUsage,
            endpointStats
        });
    } catch (error) {
        console.error('❌ Get usage stats error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil statistik penggunaan API',
            error: error.message
        });
    }
};

// Get all usage logs for user (across all API keys)
exports.getAllUsageLogs = async (req, res) => {
    try {
        const userId = req.user.id;
        const { page = 1, limit = 50 } = req.query;

        const offset = (parseInt(page) - 1) * parseInt(limit);
        const logs = ApiUsageLogModel.getByUserId(userId, {
            limit: parseInt(limit),
            offset
        });

        res.json({
            success: true,
            logs
        });
    } catch (error) {
        console.error('❌ Get all usage logs error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil log penggunaan API',
            error: error.message
        });
    }
};
