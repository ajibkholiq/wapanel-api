const sessionManager = require('../utils/sessionManager');

exports.createSession = async (req, res) => {
    const { sessionId } = req.body;
    
    if (!sessionId) {
        return res.status(400).json({ 
            success: false, 
            message: 'sessionId diperlukan' 
        });
    }

    // Validate sessionId format (alphanumeric and hyphens only)
    if (!/^[a-zA-Z0-9-_]+$/.test(sessionId)) {
        return res.status(400).json({ 
            success: false, 
            message: 'sessionId hanya boleh mengandung huruf, angka, dash, dan underscore' 
        });
    }

    try {
        const io = req.app.get('io');
        const result = await sessionManager.createSession(sessionId, io);
        res.json(result);
    } catch (error) {
        console.error('❌ Error creating session:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Gagal membuat session', 
            error: error.message 
        });
    }
};

exports.getQRCode = (req, res) => {
    const { sessionId } = req.params;
    const qr = sessionManager.getQRCode(sessionId);
    
    if (!qr) {
        return res.status(404).json({ 
            success: false, 
            message: 'QR tidak tersedia atau sudah login' 
        });
    }
    
    res.json({ success: true, qr });
};

exports.getAllSessions = (req, res) => {
    const sessions = sessionManager.getAllSessions();
    res.json({ success: true, sessions });
};

exports.deleteSession = async (req, res) => {
    const { sessionId } = req.params;
    
    try {
        const result = await sessionManager.deleteSession(sessionId);
        res.json(result);
    } catch (error) {
        console.error('❌ Error deleting session:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Gagal menghapus session', 
            error: error.message 
        });
    }
};

exports.getSessionStatus = (req, res) => {
    const { sessionId } = req.params;
    const sock = sessionManager.getSession(sessionId);
    
    res.json({ 
        success: true, 
        connected: !!sock,
        hasQR: !!sessionManager.getQRCode(sessionId)
    });
};
