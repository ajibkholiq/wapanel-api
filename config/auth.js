const AUTH_TOKEN = process.env.AUTH_TOKEN;

if (!AUTH_TOKEN) {
    console.warn('⚠️  WARNING: AUTH_TOKEN not set in environment variables. Using default (NOT SECURE!)');
}

const verifyToken = (req, res, next) => {
    const token = req.headers['authorization']?.replace('Bearer ', '') || req.body.token;
    const validToken = AUTH_TOKEN || '!puskomum2021'; // Fallback for development only
    
    if (!token) {
        return res.status(401).json({ 
            success: false, 
            message: 'Token diperlukan' 
        });
    }
    
    if (token !== validToken) {
        return res.status(401).json({ 
            success: false, 
            message: 'Token tidak valid' 
        });
    }
    
    next();
};

module.exports = { verifyToken, AUTH_TOKEN };
