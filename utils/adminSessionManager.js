const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const qrcode = require('qrcode');
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const nodemailer = require('nodemailer');
const { AdminSettingsModel } = require('../models');

class AdminSessionManager {
    constructor() {
        this.socket = null;
        this.qrCode = null;
        this.isConnected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 10;
        this.reconnectInterval = null;
        this.io = null;
        this.emailTransporter = null;
    }

    // Initialize email transporter
    initEmailTransporter() {
        const smtpHost = AdminSettingsModel.get(AdminSettingsModel.KEYS.SMTP_HOST) || process.env.SMTP_HOST;
        const smtpPort = AdminSettingsModel.get(AdminSettingsModel.KEYS.SMTP_PORT) || process.env.SMTP_PORT || 587;
        const smtpUser = AdminSettingsModel.get(AdminSettingsModel.KEYS.SMTP_USER) || process.env.SMTP_USER;
        const smtpPass = AdminSettingsModel.get(AdminSettingsModel.KEYS.SMTP_PASS) || process.env.SMTP_PASS;

        if (smtpHost && smtpUser && smtpPass) {
            this.emailTransporter = nodemailer.createTransport({
                host: smtpHost,
                port: parseInt(smtpPort),
                secure: parseInt(smtpPort) === 465,
                auth: {
                    user: smtpUser,
                    pass: smtpPass
                }
            });
            console.log('📧 Email transporter initialized');
        } else {
            console.log('⚠️ Email transporter not configured - admin notifications disabled');
        }
    }

    // Send email notification to admin
    async sendAdminNotification(subject, message) {
        if (!this.emailTransporter) {
            console.log('⚠️ Email not configured, skipping notification');
            return;
        }

        const adminEmail = AdminSettingsModel.get(AdminSettingsModel.KEYS.ADMIN_EMAIL) || process.env.ADMIN_EMAIL;
        if (!adminEmail) {
            console.log('⚠️ Admin email not set, skipping notification');
            return;
        }

        try {
            await this.emailTransporter.sendMail({
                from: process.env.SMTP_USER,
                to: adminEmail,
                subject: `[WhatsApp Bot] ${subject}`,
                html: message
            });
            console.log('📧 Admin notification sent:', subject);
        } catch (error) {
            console.error('❌ Failed to send admin notification:', error.message);
        }
    }

    // Get admin session path
    getSessionPath() {
        return path.join(__dirname, '../sessions/admin');
    }

    // Initialize admin session
    async initialize(io) {
        this.io = io;
        this.initEmailTransporter();

        const sessionPath = this.getSessionPath();
        if (!fs.existsSync(sessionPath)) {
            fs.mkdirSync(sessionPath, { recursive: true });
        }

        // Check if session exists
        const credsPath = path.join(sessionPath, 'creds.json');
        if (fs.existsSync(credsPath)) {
            console.log('🔄 Restoring admin session...');
            await this.connect();
        } else {
            console.log('ℹ️ Admin session not configured. Setup required via admin panel.');
        }
    }

    // Connect admin session
    async connect() {
        if (this.socket) {
            try {
                this.socket.end();
            } catch (e) {}
        }

        const sessionPath = this.getSessionPath();

        try {
            const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
            const { version } = await fetchLatestBaileysVersion();

            this.socket = makeWASocket({
                auth: state,
                printQRInTerminal: false,
                version,
                logger: pino({ level: 'silent' }),
                browser: ['WhatsApp Bot Admin', 'Chrome', '120.0.0'],
            });

            this.socket.ev.on('creds.update', saveCreds);

            this.socket.ev.on('connection.update', async (update) => {
                const { connection, lastDisconnect, qr } = update;

                if (qr) {
                    try {
                        this.qrCode = await qrcode.toDataURL(qr);
                        this.io?.emit('admin-qr', { qr: this.qrCode });
                        console.log('📱 Admin QR Code generated');
                    } catch (err) {
                        console.error('❌ Error generating admin QR:', err);
                    }
                }

                if (connection === 'close') {
                    const statusCode = lastDisconnect?.error?.output?.statusCode;
                    const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

                    console.log(`❌ Admin session closed (status: ${statusCode})`);
                    this.isConnected = false;
                    this.qrCode = null;
                    this.io?.emit('admin-disconnected', { statusCode });

                    if (shouldReconnect) {
                        this.scheduleReconnect();
                    } else {
                        // Logged out - clear session
                        console.log('🚪 Admin session logged out');
                        this.reconnectAttempts = 0;
                        if (fs.existsSync(sessionPath)) {
                            fs.rmSync(sessionPath, { recursive: true, force: true });
                            fs.mkdirSync(sessionPath, { recursive: true });
                        }
                        this.io?.emit('admin-logout');
                    }
                } else if (connection === 'open') {
                    console.log('✅ Admin session connected');
                    this.isConnected = true;
                    this.qrCode = null;
                    this.reconnectAttempts = 0;

                    // Store admin phone number
                    const phoneNumber = this.socket.user?.id?.split(':')[0] || this.socket.user?.id?.split('@')[0];
                    if (phoneNumber) {
                        AdminSettingsModel.set(AdminSettingsModel.KEYS.ADMIN_PHONE, phoneNumber);
                    }

                    this.io?.emit('admin-connected', { phone: phoneNumber });
                }
            });

            return { success: true };
        } catch (error) {
            console.error('❌ Error connecting admin session:', error);
            throw error;
        }
    }

    // Schedule reconnection with exponential backoff
    scheduleReconnect() {
        if (this.reconnectInterval) {
            clearTimeout(this.reconnectInterval);
        }

        this.reconnectAttempts++;

        if (this.reconnectAttempts > this.maxReconnectAttempts) {
            console.log('⚠️ Max admin reconnect attempts reached');
            this.sendAdminNotification(
                'Admin WhatsApp Session Disconnected',
                `<p>Admin WhatsApp session telah terputus setelah ${this.maxReconnectAttempts} percobaan reconnect.</p>
                <p>Silakan login ke dashboard admin untuk melakukan scan QR code kembali.</p>
                <p>Waktu: ${new Date().toLocaleString('id-ID')}</p>`
            );
            this.io?.emit('admin-reconnect-failed');
            return;
        }

        // Send email notification after 3 failed attempts
        if (this.reconnectAttempts === 3) {
            this.sendAdminNotification(
                'Admin WhatsApp Session Reconnecting',
                `<p>Admin WhatsApp session mengalami masalah koneksi.</p>
                <p>Sistem sedang mencoba reconnect (percobaan ke-${this.reconnectAttempts}).</p>
                <p>Waktu: ${new Date().toLocaleString('id-ID')}</p>`
            );
        }

        const delay = Math.min(30000 * this.reconnectAttempts, 300000); // Max 5 minutes
        console.log(`🔄 Admin session reconnecting in ${delay / 1000}s (attempt ${this.reconnectAttempts})`);

        this.io?.emit('admin-reconnecting', { 
            attempt: this.reconnectAttempts, 
            maxAttempts: this.maxReconnectAttempts,
            nextRetryIn: delay
        });

        this.reconnectInterval = setTimeout(() => {
            this.connect();
        }, delay);
    }

    // Send verification message
    async sendVerificationMessage(phoneNumber, verificationLink) {
        console.log(`📱 Attempting to send verification to: ${phoneNumber}`);
        console.log(`📱 Admin session connected: ${this.isConnected}`);
        console.log(`📱 Socket exists: ${!!this.socket}`);
        
        if (!this.isConnected || !this.socket) {
            console.error('❌ Admin session not connected for sending verification');
            throw new Error('Admin session tidak terhubung');
        }

        // Normalize phone number - remove leading 0 and add country code if needed
        let normalized = phoneNumber.replace(/\D/g, '');
        if (normalized.startsWith('0')) {
            normalized = '62' + normalized.substring(1);
        }
        if (!normalized.startsWith('62')) {
            normalized = '62' + normalized;
        }

        const jid = `${normalized}@s.whatsapp.net`;
        console.log(`📱 Sending to JID: ${jid}`);
        
        const message = `🔐 *Verifikasi Nomor WhatsApp*\n\nKlik link berikut untuk memverifikasi nomor Anda:\n${verificationLink}\n\n⏰ Link berlaku 15 menit.\n\n_Pesan ini dikirim otomatis oleh sistem._`;

        try {
            // Check if number exists on WhatsApp first
            const [result] = await this.socket.onWhatsApp(jid);
            console.log(`📱 Number check result:`, result);
            
            if (!result || !result.exists) {
                console.error(`❌ Number ${normalized} not on WhatsApp`);
                throw new Error('Nomor tidak terdaftar di WhatsApp');
            }

            const sentMsg = await this.socket.sendMessage(result.jid, { text: message });
            console.log(`✅ Verification message sent to ${normalized}`, sentMsg?.key?.id);
            return true;
        } catch (error) {
            console.error(`❌ Failed to send verification to ${normalized}:`, error.message);
            throw error;
        }
    }

    // Get connection status
    getStatus() {
        let status = 'disconnected';
        if (this.isConnected) {
            status = 'connected';
        } else if (this.qrCode) {
            status = 'waiting-scan';
        }
        
        return {
            status,
            isConnected: this.isConnected,
            hasQR: !!this.qrCode,
            qrCode: this.qrCode,
            reconnectAttempts: this.reconnectAttempts,
            info: this.isConnected ? {
                phoneNumber: AdminSettingsModel.get(AdminSettingsModel.KEYS.ADMIN_PHONE)
            } : null
        };
    }

    // Get QR code
    getQRCode() {
        return this.qrCode;
    }

    // Logout admin session
    async logout() {
        if (this.socket) {
            try {
                await this.socket.logout();
            } catch (e) {}
            this.socket = null;
        }
        this.isConnected = false;
        this.qrCode = null;
        this.reconnectAttempts = 0;

        const sessionPath = this.getSessionPath();
        if (fs.existsSync(sessionPath)) {
            fs.rmSync(sessionPath, { recursive: true, force: true });
            fs.mkdirSync(sessionPath, { recursive: true });
        }
    }

    // Force reconnect
    async forceReconnect() {
        this.reconnectAttempts = 0;
        await this.connect();
    }
}

module.exports = new AdminSessionManager();
