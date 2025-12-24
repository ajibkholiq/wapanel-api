const express = require('express');
const router = express.Router();
const sessionController = require('../controllers/sessionController');
const { verifyToken } = require('../config/auth');

router.post('/create', verifyToken, sessionController.createSession);
router.get('/qr/:sessionId', sessionController.getQRCode);
router.get('/list', verifyToken, sessionController.getAllSessions);
router.delete('/:sessionId', verifyToken, sessionController.deleteSession);
router.get('/status/:sessionId', sessionController.getSessionStatus);

module.exports = router;
