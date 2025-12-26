const { PhoneNumberModel, VerificationModel } = require('../models');
const adminSessionManager = require('../utils/adminSessionManager');
const sessionManager = require('../utils/sessionManager');
const { AdminSettingsModel } = require('../models');
const { decrypt } = require('../utils/qrLinkCrypto');

// Public QR code endpoint (no auth, encrypted param)
exports.getPublicQRCode = async (req, res) => {
    try {
        const { enc } = req.params;
        let phone_number;
        try {
            phone_number = decrypt(enc);
        } catch (e) {
            return res.status(400).json({ success: false, message: 'Parameter tidak valid' });
        }
        // Cari phone tanpa userId (public)
        const phone = PhoneNumberModel.findByPhone(phone_number);
        if (!phone) {
            return res.status(404).json({ success: false, message: 'Nomor telepon tidak ditemukan' });
        }
        
        // Cek apakah sudah terkoneksi
        const session = sessionManager.getSession(phone.user_id, phone.phone_number);
        if (session && session.user) {
            return res.status(200).json({ success: true, message: 'Session sudah terhubung', connected: true });
        }
        
        // Cari QR code aktif
        let qr = sessionManager.getQRCode(phone.user_id, phone.phone_number);
        
        // Jika QR belum ada, start session otomatis
        if (!qr) {
            const io = req.app.get('io');
            try {
                await sessionManager.createSession(phone.user_id, phone.phone_number, io);
                // Tunggu sebentar untuk QR code di-generate
                await new Promise(resolve => setTimeout(resolve, 3000));
                qr = sessionManager.getQRCode(phone.user_id, phone.phone_number);
            } catch (sessionError) {
                console.error('❌ Auto start session error:', sessionError);
            }
        }
        
        if (!qr) {
            return res.status(404).json({ success: false, message: 'QR code sedang di-generate, silakan refresh' });
        }
        
        res.json({ success: true, qr });
    } catch (error) {
        console.error('❌ Get public QR error:', error);
        res.status(500).json({ success: false, message: 'Gagal mengambil QR code' });
    }
};

// Request phone number verification
exports.requestVerification = async (req, res) => {
    try {
        const { phoneNumber } = req.body;
        const userId = req.user.id;

        if (!phoneNumber) {
            return res.status(400).json({
                success: false,
                message: 'Nomor telepon wajib diisi'
            });
        }

        // Normalize phone number - remove non-digits, handle leading 0
        let normalized = phoneNumber.replace(/\D/g, '');
        
        // Handle Indonesian numbers
        if (normalized.startsWith('0')) {
            normalized = '62' + normalized.substring(1);
        }
        // If doesn't start with country code, assume Indonesian
        if (!normalized.startsWith('62') && normalized.length <= 12) {
            normalized = '62' + normalized;
        }
        
        console.log(`📱 Original: ${phoneNumber}, Normalized: ${normalized}`);

        if (normalized.length < 10 || normalized.length > 15) {
            return res.status(400).json({
                success: false,
                message: 'Format nomor telepon tidak valid'
            });
        }

        // Check if admin session is connected
        const adminStatus = adminSessionManager.getStatus();
        console.log(`📱 Admin session status:`, adminStatus);
        
        if (!adminSessionManager.isConnected) {
            return res.status(503).json({
                success: false,
                message: 'Admin WhatsApp session tidak terhubung. Hubungi admin untuk scan QR code.'
            });
        }

        // Check if phone already exists in system (unique across all users)
        let phone = PhoneNumberModel.findByPhone(normalized);
        
        if (phone) {
            if (phone.is_verified) {
                return res.status(400).json({
                    success: false,
                    message: 'Nomor telepon sudah digunakan oleh user lain'
                });
            } else {
                return res.status(400).json({
                    success: false,
                    message: 'Nomor telepon sedang diverifikasi oleh user lain'
                });
            }
        }

        // Create phone entry if doesn't exist
        const result = PhoneNumberModel.create(userId, normalized);
        phone = PhoneNumberModel.findById(result.id);

        // Generate verification token
        const verification = VerificationModel.create(phone.id);
        
        // Generate verification link
        const baseUrl = AdminSettingsModel.get(AdminSettingsModel.KEYS.BASE_URL) || 
                       process.env.BASE_URL || 
                       'http://localhost:5173';
        const verificationLink = `${baseUrl}/verify/${verification.token}`;

        // Send verification via admin WhatsApp
        try {
            await adminSessionManager.sendVerificationMessage(normalized, verificationLink);
            
            res.json({
                success: true,
                message: 'Link verifikasi telah dikirim ke WhatsApp Anda',
                expiresAt: verification.expiresAt
            });
        } catch (error) {
            console.error('❌ Failed to send verification:', error);
            
            // Return verification link for manual verification if WA fails
            res.json({
                success: true,
                message: 'Gagal mengirim via WhatsApp. Gunakan link berikut untuk verifikasi:',
                verificationLink: verificationLink,
                expiresAt: verification.expiresAt,
                manualVerification: true
            });
        }
    } catch (error) {
        console.error('❌ Request verification error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal memproses verifikasi',
            error: error.message
        });
    }
};

// Verify phone number (public endpoint, accessed via link)
exports.verifyPhone = async (req, res) => {
    try {
        const { token } = req.params;

        if (!token) {
            return res.status(400).json({
                success: false,
                message: 'Token verifikasi tidak valid'
            });
        }

        // 1️⃣ Cari verification by token
        const verification = VerificationModel.findByToken(token);

        // 2️⃣ JIKA TOKEN TIDAK ADA
        if (!verification) {
            return res.status(400).json({
                success: false,
                message: 'Token verifikasi tidak valid'
            });
        }

        // 3️⃣ JIKA SUDAH VERIFIED (is_used) → kembalikan success dengan pesan
        if (verification.verified_at) {
            return res.status(200).json({
                success: true,
                message: 'Nomor telepon sudah diverifikasi sebelumnya',
                phoneNumber: verification.phone_number
            });
        }

        // 4️⃣ CEK EXPIRED
        const expiresAt = new Date(verification.expires_at);
        const now = new Date();
        
        if (now > expiresAt) {
            return res.status(400).json({
                success: false,
                message: 'Token verifikasi sudah expired. Silakan minta link verifikasi baru.'
            });
        }

        // 5️⃣ JIKA BELUM VERIFIED → verifikasi sekarang (tandai is_used/verified_at)
        VerificationModel.markVerified(token);
        PhoneNumberModel.verify(verification.phone_number_id);

        return res.json({
            success: true,
            message: 'Nomor telepon berhasil diverifikasi! Anda sekarang dapat scan QR code.',
            phoneNumber: verification.phone_number
        });

    } catch (error) {
        console.error('❌ Verify phone error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal memverifikasi nomor telepon'
        });
    }
};

// Get user's phone numbers
exports.getUserPhones = async (req, res) => {
    try {
        const phones = PhoneNumberModel.getUserPhones(req.user.id);
        
        // Add session status for each phone
        const phonesWithStatus = phones.map(phone => ({
            ...phone,
            sessionConnected: phone.is_verified && phone.status === 'active' 
                ? !!sessionManager.getSession(req.user.id, phone.phone_number)?.user 
                : false,
            hasQR: !!sessionManager.getQRCode(req.user.id, phone.phone_number)
        }));

        res.json({
            success: true,
            phones: phonesWithStatus
        });
    } catch (error) {
        console.error('❌ Get phones error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil daftar nomor telepon'
        });
    }
};

// Start session for verified phone (get QR code)
exports.startSession = async (req, res) => {
    try {
        const { phoneId } = req.params;
        const userId = req.user.id;

        const phone = PhoneNumberModel.findById(parseInt(phoneId));
        
        if (!phone) {
            return res.status(404).json({
                success: false,
                message: 'Nomor telepon tidak ditemukan'
            });
        }

        if (phone.user_id !== userId) {
            return res.status(403).json({
                success: false,
                message: 'Akses ditolak'
            });
        }

        if (!phone.is_verified) {
            return res.status(400).json({
                success: false,
                message: 'Nomor telepon belum diverifikasi'
            });
        }

        const io = req.app.get('io');
        const result = await sessionManager.createSession(userId, phone.phone_number, io);

        res.json({
            success: true,
            message: result.message,
            sessionKey: result.sessionKey
        });
    } catch (error) {
        console.error('❌ Start session error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal memulai session',
            error: error.message
        });
    }
};

// Get QR code for phone
exports.getQRCode = async (req, res) => {
    try {
        const { phoneId } = req.params;
        const userId = req.user.id;

        const phone = PhoneNumberModel.findById(parseInt(phoneId));
        
        if (!phone || phone.user_id !== userId) {
            return res.status(404).json({
                success: false,
                message: 'Nomor telepon tidak ditemukan'
            });
        }

        const qr = sessionManager.getQRCode(userId, phone.phone_number);
        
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
        console.error('❌ Get QR error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil QR code'
        });
    }
};

// Delete phone number
exports.deletePhone = async (req, res) => {
    try {
        const { phoneId } = req.params;
        const userId = req.user.id;

        const phone = PhoneNumberModel.findById(parseInt(phoneId));
        
        if (!phone) {
            return res.status(404).json({
                success: false,
                message: 'Nomor telepon tidak ditemukan'
            });
        }

        if (phone.user_id !== userId) {
            return res.status(403).json({
                success: false,
                message: 'Akses ditolak'
            });
        }

        // Delete session if exists
        await sessionManager.deleteSession(userId, phone.phone_number);

        // Delete from database
        PhoneNumberModel.delete(phone.id, userId);

        res.json({
            success: true,
            message: 'Nomor telepon berhasil dihapus'
        });
    } catch (error) {
        console.error('❌ Delete phone error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal menghapus nomor telepon',
            error: error.message
        });
    }
};

// Disconnect session
exports.disconnectSession = async (req, res) => {
    try {
        const { phoneId } = req.params;
        const userId = req.user.id;

        const phone = PhoneNumberModel.findById(parseInt(phoneId));
        
        if (!phone || phone.user_id !== userId) {
            return res.status(404).json({
                success: false,
                message: 'Nomor telepon tidak ditemukan'
            });
        }

        await sessionManager.deleteSession(userId, phone.phone_number);

        res.json({
            success: true,
            message: 'Session berhasil di-disconnect'
        });
    } catch (error) {
        console.error('❌ Disconnect session error:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal disconnect session',
            error: error.message
        });
    }
};
