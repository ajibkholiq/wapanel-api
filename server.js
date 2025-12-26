const express = require('express');
const cors = require('cors');
const http = require('http');
const socketIO = require('socket.io');
const cookieParser = require('cookie-parser');
const dotenv = require('dotenv');

// Load environment variables first
dotenv.config();

// Initialize database
require('./database/db');

// Import routes
const authRoutes = require('./routes/authRoutes');
const phoneRoutes = require('./routes/phoneRoutes');
const apiKeyRoutes = require('./routes/apiKeyRoutes');
const adminRoutes = require('./routes/adminRoutes');
const messageRoutes = require('./routes/messageRoutes');

// Import managers
const sessionManager = require('./utils/sessionManager');
const adminSessionManager = require('./utils/adminSessionManager');

// Import controllers for public verification endpoint
const phoneController = require('./controllers/phoneController');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
    cors: {
        origin: process.env.FRONTEND_URL || "http://localhost:5173",
        methods: ["GET", "POST"],
        credentials: true
    }
});

// Middleware
app.use(cors({
    origin: process.env.FRONTEND_URL || "http://localhost:5173",
    credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Share io instance
app.set('io', io);

// Interceptor untuk public QR endpoint (sebelum semua router)
const { getPublicQRCode } = require('./controllers/phoneController');
app.get('/api/phones/public-qr/:enc', getPublicQRCode);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/phones', phoneRoutes);
app.use('/api/api-keys', apiKeyRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/messages', messageRoutes);

// Public verification endpoint
app.get('/api/verify/:token', phoneController.verifyPhone);

// Health check
app.get('/api/health', (req, res) => {
    res.json({ 
        status: 'OK', 
        message: 'Server is running',
        timestamp: new Date().toISOString()
    });
});

// Socket.IO connection
io.on('connection', (socket) => {
    console.log('✅ Client connected:', socket.id);
    
    // Join user-specific room for targeted events
    socket.on('join-user', (userId) => {
        socket.join(`user:${userId}`);
        console.log(`📱 User ${userId} joined room`);
    });
    
    socket.on('disconnect', () => {
        console.log('❌ Client disconnected:', socket.id);
    });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('❌ Server Error:', err);
    res.status(500).json({ 
        success: false, 
        message: 'Internal server error',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
});

// 404 handler
app.use((req, res) => {
    // If it's an API request, return JSON error
    if (req.path.startsWith('/api')) {
        return res.status(404).json({ success: false, message: 'Route not found' });
    }
    
    // For non-API routes (like /api-keys, /send, etc), suggest using frontend
    res.status(404).json({ 
        success: false, 
        message: 'Route not found', 
        hint: 'Jika Anda mencoba akses halaman web, gunakan frontend di http://localhost:5173'
    });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, async () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    
    // Initialize admin session manager
    await adminSessionManager.initialize(io);
    
    // Restore existing user sessions on startup
    await sessionManager.restoreSessions(io);
});

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('\n🛑 Shutting down gracefully...');
    await sessionManager.closeAllSessions();
    server.close(() => {
        console.log('✅ Server closed');
        process.exit(0);
    });
});
