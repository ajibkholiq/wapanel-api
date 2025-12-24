const { verifyAccessToken } = require('../config/jwt');
const { UserModel } = require('../models');

// JWT Authentication middleware
const jwtAuth = (req, res, next) => {
    const token = req.cookies?.access_token;

    if (!token) {
        return res.status(401).json({
            success: false,
            message: 'Access token tidak ditemukan',
            code: 'NO_TOKEN'
        });
    }

    const decoded = verifyAccessToken(token);
    if (!decoded) {
        return res.status(401).json({
            success: false,
            message: 'Access token tidak valid atau expired',
            code: 'INVALID_TOKEN'
        });
    }

    // Check if user still exists and is active
    const user = UserModel.findById(decoded.userId);
    if (!user || !user.is_active) {
        return res.status(401).json({
            success: false,
            message: 'User tidak ditemukan atau tidak aktif',
            code: 'USER_INACTIVE'
        });
    }

    req.user = {
        id: decoded.userId,
        email: decoded.email,
        role: decoded.role
    };

    next();
};

// Admin only middleware (use after jwtAuth)
const adminOnly = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({
            success: false,
            message: 'Akses ditolak. Hanya admin yang diizinkan.'
        });
    }
    next();
};

// Optional auth - doesn't fail if no token, just sets req.user if valid
const optionalAuth = (req, res, next) => {
    const token = req.cookies?.access_token;

    if (token) {
        const decoded = verifyAccessToken(token);
        if (decoded) {
            req.user = {
                id: decoded.userId,
                email: decoded.email,
                role: decoded.role
            };
        }
    }

    next();
};

module.exports = { jwtAuth, adminOnly, optionalAuth };
