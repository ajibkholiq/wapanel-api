const express = require('express');
const router = express.Router();
const phoneController = require('../controllers/phoneController');
const { jwtAuth } = require('../middleware/jwtAuth');

// Protected routes - require JWT auth
router.use(jwtAuth);

// Phone management
router.get('/', phoneController.getUserPhones);
router.post('/request-verification', phoneController.requestVerification);
router.post('/:phoneId/start-session', phoneController.startSession);
router.get('/:phoneId/qr', phoneController.getQRCode);
router.post('/:phoneId/disconnect', phoneController.disconnectSession);
router.delete('/:phoneId', phoneController.deletePhone);

module.exports = router;
