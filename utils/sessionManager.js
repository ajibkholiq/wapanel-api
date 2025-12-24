const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const qrcode = require('qrcode');
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const { PhoneNumberModel } = require('../models');

class SessionManager {
    constructor() {
        this.sessions = new Map(); // key: `${userId}:${phoneNumber}`
        this.qrCodes = new Map();
        this.reconnectAttempts = new Map();
        this.maxReconnectAttempts = 5;
    }

    // Generate session key
    getSessionKey(userId, phoneNumber) {
        return `${userId}:${phoneNumber}`;
    }

    // Get session path (multi-tenant)
    getSessionPath(userId, phoneNumber) {
        return path.join(__dirname, '../sessions', String(userId), phoneNumber);
    }

    async createSession(userId, phoneNumber, io) {
        const sessionKey = this.getSessionKey(userId, phoneNumber);
        
        if (this.sessions.has(sessionKey)) {
            const sock = this.sessions.get(sessionKey);
            if (sock?.user) {
                return { success: false, message: 'Session sudah ada dan terhubung' };
            }
        }

        const sessionPath = this.getSessionPath(userId, phoneNumber);
        if (!fs.existsSync(sessionPath)) {
            fs.mkdirSync(sessionPath, { recursive: true });
        }

        try {
            const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
            const { version } = await fetchLatestBaileysVersion();

            const sock = makeWASocket({
                auth: state,
                printQRInTerminal: false,
                version,
                defaultQueryTimeoutMs: undefined,
                logger: pino({ level: 'silent' }),
                browser: ['WhatsApp Bot', 'Chrome', '120.0.0'],
            });

            this.sessions.set(sessionKey, sock);

            sock.ev.on('creds.update', saveCreds);

            sock.ev.on('connection.update', async (update) => {
                const { connection, lastDisconnect, qr } = update;

                if (qr) {
                    try {
                        const qrImage = await qrcode.toDataURL(qr);
                        this.qrCodes.set(sessionKey, qrImage);
                        io.emit('qr', { userId, phoneNumber, sessionKey, qr: qrImage });
                        console.log(`📱 QR Code generated for session: ${sessionKey}`);
                    } catch (err) {
                        console.error(`❌ Error generating QR for ${sessionKey}:`, err);
                    }
                }

                if (connection === 'close') {
                    const statusCode = lastDisconnect?.error?.output?.statusCode;
                    const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
                    console.log(`❌ Session ${sessionKey} closed (status: ${statusCode}). Reconnecting:`, shouldReconnect);
                    
                    this.sessions.delete(sessionKey);
                    this.qrCodes.delete(sessionKey);
                    
                    // Update phone status in database
                    const phone = PhoneNumberModel.findByUserAndPhone(userId, phoneNumber);
                    if (phone) {
                        PhoneNumberModel.updateStatus(phone.id, 'disconnected');
                    }
                    
                    if (shouldReconnect) {
                        const attempts = this.reconnectAttempts.get(sessionKey) || 0;
                        if (attempts < this.maxReconnectAttempts) {
                            this.reconnectAttempts.set(sessionKey, attempts + 1);
                            const delay = Math.min(3000 * (attempts + 1), 15000);
                            console.log(`🔄 Reconnecting ${sessionKey} in ${delay}ms (attempt ${attempts + 1})`);
                            setTimeout(() => this.createSession(userId, phoneNumber, io), delay);
                        } else {
                            console.log(`⚠️ Max reconnect attempts reached for ${sessionKey}`);
                            this.reconnectAttempts.delete(sessionKey);
                            io.emit('session-error', { userId, phoneNumber, sessionKey, message: 'Max reconnect attempts reached' });
                        }
                    } else {
                        this.reconnectAttempts.delete(sessionKey);
                        io.emit('session-logout', { userId, phoneNumber, sessionKey });
                    }
                } else if (connection === 'open') {
                    console.log(`✅ Session ${sessionKey} connected`);
                    this.qrCodes.delete(sessionKey);
                    this.reconnectAttempts.delete(sessionKey);
                    
                    // Update phone status in database
                    const phone = PhoneNumberModel.findByUserAndPhone(userId, phoneNumber);
                    if (phone) {
                        PhoneNumberModel.updateStatus(phone.id, 'active');
                        PhoneNumberModel.updateSessionPath(phone.id, sessionPath);
                    }
                    
                    io.emit('session-connected', { userId, phoneNumber, sessionKey });
                }
            });

            sock.ev.on('messages.upsert', async ({ messages, type }) => {
                if (type === 'notify') {
                    for (const msg of messages) {
                        if (!msg.key.fromMe && msg.key.remoteJid !== 'status@broadcast') {
                            io.emit('message-received', { userId, phoneNumber, sessionKey, message: msg });
                        }
                    }
                }
            });

            return { success: true, message: 'Session created', sessionKey };
        } catch (error) {
            console.error(`❌ Error creating session ${sessionKey}:`, error);
            throw error;
        }
    }

    getSession(userId, phoneNumber) {
        return this.sessions.get(this.getSessionKey(userId, phoneNumber));
    }

    getSessionByKey(sessionKey) {
        return this.sessions.get(sessionKey);
    }

    getQRCode(userId, phoneNumber) {
        return this.qrCodes.get(this.getSessionKey(userId, phoneNumber));
    }

    // Get all sessions for a user
    getUserSessions(userId) {
        const userSessions = [];
        for (const [key, sock] of this.sessions) {
            if (key.startsWith(`${userId}:`)) {
                const phoneNumber = key.split(':')[1];
                userSessions.push({
                    sessionKey: key,
                    phoneNumber,
                    connected: !!sock?.user
                });
            }
        }
        return userSessions;
    }

    getAllSessions() {
        return Array.from(this.sessions.keys());
    }

    async deleteSession(userId, phoneNumber) {
        const sessionKey = this.getSessionKey(userId, phoneNumber);
        const sock = this.sessions.get(sessionKey);
        
        if (sock) {
            try {
                await sock.logout();
            } catch (error) {
                console.error(`⚠️ Error logging out session ${sessionKey}:`, error.message);
            }
            this.sessions.delete(sessionKey);
            this.qrCodes.delete(sessionKey);
            this.reconnectAttempts.delete(sessionKey);
        }
        
        const sessionPath = this.getSessionPath(userId, phoneNumber);
        if (fs.existsSync(sessionPath)) {
            fs.rmSync(sessionPath, { recursive: true, force: true });
        }
        
        // Update phone status in database
        const phone = PhoneNumberModel.findByUserAndPhone(userId, phoneNumber);
        if (phone) {
            PhoneNumberModel.updateStatus(phone.id, 'disconnected');
            PhoneNumberModel.updateSessionPath(phone.id, null);
        }
        
        return { success: true, message: 'Session deleted' };
    }

    // Restore sessions from database (multi-tenant aware)
    async restoreSessions(io) {
        const sessionsDir = path.join(__dirname, '../sessions');
        if (!fs.existsSync(sessionsDir)) {
            fs.mkdirSync(sessionsDir, { recursive: true });
            return;
        }

        // Get all active phone numbers from database
        try {
            const db = require('../database/db');
            const phones = db.prepare(`
                SELECT pn.*, u.id as user_id 
                FROM phone_numbers pn 
                JOIN users u ON pn.user_id = u.id 
                WHERE pn.is_verified = 1 AND pn.status = 'active' AND u.is_active = 1
            `).all();

            console.log(`🔄 Found ${phones.length} verified phone(s) to restore`);

            for (const phone of phones) {
                const sessionPath = this.getSessionPath(phone.user_id, phone.phone_number);
                const credsPath = path.join(sessionPath, 'creds.json');
                
                if (fs.existsSync(credsPath)) {
                    console.log(`🔄 Restoring session: ${phone.user_id}:${phone.phone_number}`);
                    try {
                        await this.createSession(phone.user_id, phone.phone_number, io);
                    } catch (error) {
                        console.error(`❌ Failed to restore session ${phone.user_id}:${phone.phone_number}:`, error.message);
                    }
                }
            }
        } catch (error) {
            console.error('❌ Error restoring sessions:', error.message);
        }
    }

    // Close all sessions gracefully
    async closeAllSessions() {
        console.log(`🔄 Closing ${this.sessions.size} session(s)...`);
        for (const [sessionId, sock] of this.sessions) {
            try {
                sock.end();
                console.log(`✅ Closed session: ${sessionId}`);
            } catch (error) {
                console.error(`⚠️ Error closing session ${sessionId}:`, error.message);
            }
        }
        this.sessions.clear();
        this.qrCodes.clear();
        this.reconnectAttempts.clear();
    }
}

module.exports = new SessionManager();
