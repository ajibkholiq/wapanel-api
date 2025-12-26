const express = require('express');
const router = express.Router();

const phoneController = require('../controllers/phoneController');
const { jwtAuth } = require('../middleware/jwtAuth');

// Public QR endpoint (no JWT) - gunakan pattern yang tidak cocok dengan /:phoneId/qr
router.get('/public-qr/:enc', (req, res, next) => {
    console.log('✅ PUBLIC QR ROUTE HIT:', req.params.enc);
    next();
}, phoneController.getPublicQRCode);

// Protected routes - require JWT auth (semua rute setelah ini butuh JWT)
router.use((req, res, next) => {
    console.log('🔐 JWT MIDDLEWARE CHECK:', req.path);
    jwtAuth(req, res, next);
});

// Phone management
router.get('/', phoneController.getUserPhones);
router.post('/request-verification', phoneController.requestVerification);
router.post('/:phoneId/start-session', phoneController.startSession);
router.get('/:phoneId/qr', (req, res, next) => {
    console.log('🔒 PROTECTED QR ROUTE:', req.params);
    next();
}, phoneController.getQRCode);
router.post('/:phoneId/disconnect', phoneController.disconnectSession);
router.delete('/:phoneId', phoneController.deletePhone);

module.exports = router;
