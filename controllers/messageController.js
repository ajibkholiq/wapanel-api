const sessionManager = require('../utils/sessionManager');
const { PhoneNumberModel, ApiKeyModel } = require('../models');

// Helper to get session from API key (uses phone number tied to API key)
const getSessionFromApiKey = (req) => {
    const userId = req.apiKey?.userId || req.user?.id;
    if (!userId) return { error: 'User tidak ditemukan' };
    
    // Get phone number from API key
    const phoneNumberId = req.apiKey?.phoneNumberId;
    const phoneNumber = req.apiKey?.phoneNumber;
    
    if (!phoneNumberId || !phoneNumber) {
        return { error: 'API key tidak terikat ke nomor telepon' };
    }
    
    // Check if phone is still valid and verified
    const phone = PhoneNumberModel.findById(phoneNumberId);
    if (!phone) return { error: 'Nomor telepon tidak ditemukan' };
    if (!phone.is_verified) return { error: 'Nomor telepon belum diverifikasi' };
    if (phone.user_id !== userId) return { error: 'Nomor telepon bukan milik user ini' };
    
    const session = sessionManager.getSession(userId, phoneNumber);
    if (!session) return { error: 'Session belum terhubung' };
    
    return { session, phone };
};

// Helper to get session from web/dashboard request (with from parameter)
const getSessionFromWeb = (req, fromNumber) => {
    const userId = req.user?.id;
    if (!userId) return { error: 'User tidak ditemukan' };
    
    // Normalize phone number
    const normalized = fromNumber.replace(/\D/g, '').replace(/^0+/, '');
    
    // Check if user owns this phone number
    const phone = PhoneNumberModel.findByUserAndPhone(userId, normalized);
    if (!phone) return { error: 'Nomor telepon tidak terdaftar' };
    if (!phone.is_verified) return { error: 'Nomor telepon belum diverifikasi' };
    
    const session = sessionManager.getSession(userId, normalized);
    if (!session) return { error: 'Session belum terhubung' };
    
    return { session, phone };
};

// Determine which mode to use
const getSession = (req, fromParam) => {
    // If using API key (external API), always try API key flow
    // This returns a specific error if the key isn't tied to a phone
    if (req.apiKey) {
        return getSessionFromApiKey(req);
    }

    // If using JWT (dashboard/web), require 'from' parameter
    if (req.user && fromParam) {
        return getSessionFromWeb(req, fromParam);
    }

    return { error: 'Autentikasi tidak valid. Gunakan API Key atau sertakan parameter from untuk dashboard.' };
};

exports.sendText = async (req, res) => {
    const { from, to, message } = req.body;

    if (!to || !message) {
        return res.status(400).json({ 
            success: false, 
            message: 'to dan message wajib diisi' 
        });
    }

    // For web/dashboard, 'from' is required
    if (!req.apiKey && !from) {
        return res.status(400).json({ 
            success: false, 
            message: 'from (nomor pengirim) wajib diisi' 
        });
    }

    const result = getSession(req, from);
    if (result.error) {
        return res.status(403).json({ 
            success: false, 
            message: result.error 
        });
    }

    const sock = result.session;
    const fromNumber = result.phone.phone_number;
    
    try {
        const jid = to.replace(/\D/g, '').replace(/^0+/, '');
        const fullJid = jid.endsWith('@s.whatsapp.net') ? jid : `${jid}@s.whatsapp.net`;
        await sock.sendMessage(fullJid, { text: message });
        
        res.json({ 
            success: true, 
            message: 'Pesan berhasil dikirim', 
            from: fromNumber,
            to: jid
        });
    } catch (error) {
        console.error('❌ Gagal kirim pesan:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Gagal kirim pesan', 
            error: error.message 
        });
    }
};

exports.sendImage = async (req, res) => {
    const { from, to, imageUrl, caption } = req.body;

    if (!to || !imageUrl) {
        return res.status(400).json({ 
            success: false, 
            message: 'to dan imageUrl wajib diisi' 
        });
    }

    // For web/dashboard, 'from' is required
    if (!req.apiKey && !from) {
        return res.status(400).json({ 
            success: false, 
            message: 'from (nomor pengirim) wajib diisi' 
        });
    }

    const result = getSession(req, from);
    if (result.error) {
        return res.status(403).json({ 
            success: false, 
            message: result.error 
        });
    }

    const sock = result.session;
    const fromNumber = result.phone.phone_number;
    
    try {
        const jid = to.replace(/\D/g, '').replace(/^0+/, '');
        const fullJid = jid.endsWith('@s.whatsapp.net') ? jid : `${jid}@s.whatsapp.net`;
        
        await sock.sendMessage(fullJid, {
            image: { url: imageUrl },
            caption: caption || ''
        });
        
        res.json({ 
            success: true, 
            message: 'Gambar berhasil dikirim', 
            from: fromNumber,
            to: jid
        });
    } catch (error) {
        console.error('❌ Gagal kirim gambar:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Gagal kirim gambar', 
            error: error.message 
        });
    }
};

exports.sendButton = async (req, res) => {
    const { from, to, text, buttons, footer } = req.body;

    if (!to || !text || !buttons) {
        return res.status(400).json({ 
            success: false, 
            message: 'to, text, dan buttons wajib diisi' 
        });
    }

    // For web/dashboard, 'from' is required
    if (!req.apiKey && !from) {
        return res.status(400).json({ 
            success: false, 
            message: 'from (nomor pengirim) wajib diisi' 
        });
    }

    const result = getSession(req, from);
    if (result.error) {
        return res.status(403).json({ 
            success: false, 
            message: result.error 
        });
    }

    const sock = result.session;
    const fromNumber = result.phone.phone_number;
    
    try {
        const jid = to.replace(/\D/g, '').replace(/^0+/, '');
        const fullJid = jid.endsWith('@s.whatsapp.net') ? jid : `${jid}@s.whatsapp.net`;
        
        const buttonMessage = {
            text: text,
            footer: footer || '',
            buttons: buttons.map((btn, index) => ({
                buttonId: btn.id || `btn_${index}`,
                buttonText: { displayText: btn.text },
                type: 1
            })),
            headerType: 1
        };
        
        await sock.sendMessage(fullJid, buttonMessage);
        
        res.json({ 
            success: true, 
            message: 'Button berhasil dikirim', 
            from: fromNumber,
            to: jid
        });
    } catch (error) {
        console.error('❌ Gagal kirim button:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Gagal kirim button', 
            error: error.message 
        });
    }
};
