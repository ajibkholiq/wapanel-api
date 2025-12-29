const { UserModel, RefreshTokenModel } = require('../models');
const {
    generateAccessToken,
    generateRefreshToken,
    verifyRefreshToken,
    ACCESS_COOKIE_OPTIONS,
    REFRESH_COOKIE_OPTIONS,
    REFRESH_TOKEN_EXPIRY_MS
} = require('../config/jwt');

// Register new user
exports.register = async (req, res) => {
    try {
        const { email, password, name } = req.body;

        // Validation
        if (!email || !password || !name) {
            return res.status(400).json({
                success: false,
                message: 'Email, password, dan nama wajib diisi'
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'Password minimal 6 karakter'
            });
        }

        // Check if email exists
        if (UserModel.emailExists(email)) {
            return res.status(400).json({
                success: false,
                message: 'Email sudah terdaftar'
            });
        }

        // Create user
        const userId = UserModel.create(email, password, name, 'user');
        const user = UserModel.findById(userId);

        // Generate tokens
        const accessToken = generateAccessToken(user);
        const refreshToken = generateRefreshToken(user);

        // Store refresh token
        const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_MS).toISOString();
        RefreshTokenModel.create(
            userId,
            refreshToken,
            req.headers['user-agent'],
            req.ip,
            expiresAt
        );

        // Set cookies
        res.cookie('access_token', accessToken, ACCESS_COOKIE_OPTIONS);
        res.cookie('refresh_token', refreshToken, REFRESH_COOKIE_OPTIONS);

        res.status(201).json({
            success: true,
            message: 'Registrasi berhasil',
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                role: user.role
            }
        });
    } catch (error) {
        console.error('❌ Register error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal registrasi',
            error: error.message
        });
    }
};

// Login
exports.login = async (req, res) => {
    try {
        const { email, password, rememberMe } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email dan password wajib diisi'
            });
        }

        // Find user
        const user = UserModel.findByEmail(email);
        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Email atau password salah'
            });
        }

        // Verify password
        if (!UserModel.verifyPassword(password, user.password_hash)) {
            return res.status(401).json({
                success: false,
                message: 'Email atau password salah'
            });
        }

        // Check if active
        if (!user.is_active) {
            return res.status(403).json({
                success: false,
                message: 'Akun tidak aktif. Hubungi admin.'
            });
        }

        // Generate tokens
        const accessToken = generateAccessToken(user);
        const refreshToken = generateRefreshToken(user);

        // Token expiry (30 days if rememberMe, otherwise 7 days)
        const expiryMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : REFRESH_TOKEN_EXPIRY_MS;
        const expiresAt = new Date(Date.now() + expiryMs).toISOString();

        RefreshTokenModel.create(
            user.id,
            refreshToken,
            req.headers['user-agent'],
            req.ip,
            expiresAt
        );

        // Set cookies
        res.cookie('access_token', accessToken, ACCESS_COOKIE_OPTIONS);
        res.cookie('refresh_token', refreshToken, {
            ...REFRESH_COOKIE_OPTIONS,
            maxAge: expiryMs
        });

        res.json({
            success: true,
            message: 'Login berhasil',
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                role: user.role
            }
        });
    } catch (error) {
        console.error('❌ Login error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal login',
            error: error.message
        });
    }
};

// Refresh token
exports.refresh = async (req, res) => {
    try {
        const refreshToken = req.cookies?.refresh_token;

        if (!refreshToken) {
            return res.status(401).json({
                success: false,
                message: 'Refresh token tidak ditemukan',
                code: 'NO_REFRESH_TOKEN'
            });
        }

        // Verify JWT
        const decoded = verifyRefreshToken(refreshToken);
        if (!decoded) {
            res.clearCookie('access_token');
            res.clearCookie('refresh_token');
            return res.status(401).json({
                success: false,
                message: 'Refresh token tidak valid',
                code: 'INVALID_REFRESH_TOKEN'
            });
        }

        // Check in database
        const tokenData = RefreshTokenModel.findByToken(refreshToken);
        if (!tokenData) {
            res.clearCookie('access_token');
            res.clearCookie('refresh_token');
            return res.status(401).json({
                success: false,
                message: 'Refresh token sudah expired atau revoked',
                code: 'TOKEN_REVOKED'
            });
        }

        // Check user is active
        if (!tokenData.is_active) {
            res.clearCookie('access_token');
            res.clearCookie('refresh_token');
            return res.status(403).json({
                success: false,
                message: 'Akun tidak aktif'
            });
        }

        // Revoke old token (rotation)
        RefreshTokenModel.revoke(refreshToken);

        // Get user
        const user = UserModel.findById(tokenData.user_id);

        // Generate new tokens
        const newAccessToken = generateAccessToken(user);
        const newRefreshToken = generateRefreshToken(user);

        // Store new refresh token
        const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_MS).toISOString();
        RefreshTokenModel.create(
            user.id,
            newRefreshToken,
            req.headers['user-agent'],
            req.ip,
            expiresAt
        );

        // Set cookies
        res.cookie('access_token', newAccessToken, ACCESS_COOKIE_OPTIONS);
        res.cookie('refresh_token', newRefreshToken, REFRESH_COOKIE_OPTIONS);

        res.json({
            success: true,
            message: 'Token berhasil di-refresh'
        });
    } catch (error) {
        console.error('❌ Refresh error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal refresh token',
            error: error.message
        });
    }
};

// Logout
exports.logout = async (req, res) => {
    try {
        const refreshToken = req.cookies?.refresh_token;

        if (refreshToken) {
            RefreshTokenModel.revoke(refreshToken);
        }

        res.clearCookie('access_token');
        res.clearCookie('refresh_token');

        res.json({
            success: true,
            message: 'Logout berhasil'
        });
    } catch (error) {
        console.error('❌ Logout error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal logout'
        });
    }
};

// Logout all devices
exports.logoutAll = async (req, res) => {
    try {
        RefreshTokenModel.revokeAllUserTokens(req.user.id);

        res.clearCookie('access_token');
        res.clearCookie('refresh_token');

        res.json({
            success: true,
            message: 'Logout dari semua perangkat berhasil'
        });
    } catch (error) {
        console.error('❌ Logout all error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal logout dari semua perangkat'
        });
    }
};

// Get current user
exports.me = async (req, res) => {
    try {
        const user = UserModel.findById(req.user.id);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User tidak ditemukan'
            });
        }

        res.json({
            success: true,
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                role: user.role,
                created_at: user.created_at
            }
        });
    } catch (error) {
        console.error('❌ Get me error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil data user'
        });
    }
};

// Get active sessions
exports.getSessions = async (req, res) => {
    try {
        const sessions = RefreshTokenModel.getUserSessions(req.user.id);
        res.json({
            success: true,
            sessions
        });
    } catch (error) {
        console.error('❌ Get sessions error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil daftar session'
        });
    }
};

// Revoke specific session
exports.revokeSession = async (req, res) => {
    try {
        const { sessionId } = req.params;
        RefreshTokenModel.revokeById(parseInt(sessionId), req.user.id);

        res.json({
            success: true,
            message: 'Session berhasil di-revoke'
        });
    } catch (error) {
        console.error('❌ Revoke session error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal revoke session'
        });
    }
};

// Update profile (name, email)
exports.updateProfile = async (req, res) => {
    try {
        const { name, email } = req.body;
        const userId = req.user.id;

        // Validation
        if (!name && !email) {
            return res.status(400).json({
                success: false,
                message: 'Tidak ada data yang diupdate'
            });
        }

        // Check if email already used by another user
        if (email) {
            const existingUser = UserModel.findByEmail(email);
            if (existingUser && existingUser.id !== userId) {
                return res.status(400).json({
                    success: false,
                    message: 'Email sudah digunakan oleh user lain'
                });
            }
        }

        // Update user
        const updates = {};
        if (name) updates.name = name;
        if (email) updates.email = email;

        UserModel.update(userId, updates);

        // Get updated user
        const updatedUser = UserModel.findById(userId);

        res.json({
            success: true,
            message: 'Profil berhasil diupdate',
            user: {
                id: updatedUser.id,
                email: updatedUser.email,
                name: updatedUser.name,
                role: updatedUser.role
            }
        });
    } catch (error) {
        console.error('❌ Update profile error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal update profil',
            error: error.message
        });
    }
};

// Change password
exports.changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword, confirmPassword } = req.body;
        const userId = req.user.id;

        // Validation
        if (!currentPassword || !newPassword || !confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'Password lama, password baru, dan konfirmasi password wajib diisi'
            });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'Password baru minimal 6 karakter'
            });
        }

        if (newPassword !== confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'Password baru dan konfirmasi password tidak sama'
            });
        }

        // Get user with password hash
        const user = UserModel.findByEmail(req.user.email);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User tidak ditemukan'
            });
        }

        // Verify current password
        if (!UserModel.verifyPassword(currentPassword, user.password_hash)) {
            return res.status(400).json({
                success: false,
                message: 'Password lama salah'
            });
        }

        // Update password
        UserModel.update(userId, { password: newPassword });

        res.json({
            success: true,
            message: 'Password berhasil diubah'
        });
    } catch (error) {
        console.error('❌ Change password error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengubah password',
            error: error.message
        });
    }
};
