const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');
const { apiKeyAuth } = require('../middleware/apiKeyAuth');
const { jwtAuth } = require('../middleware/jwtAuth');

// API Key authenticated routes (for external API usage)
router.post('/send-text', apiKeyAuth, messageController.sendText);
// Backward-compatible alias
router.post('/send', apiKeyAuth, messageController.sendText);
router.post('/send-image', apiKeyAuth, messageController.sendImage);
router.post('/send-button', apiKeyAuth, messageController.sendButton);

// JWT authenticated routes (for dashboard usage)
router.post('/dashboard/send-text', jwtAuth, messageController.sendText);
// Backward-compatible alias
router.post('/dashboard/send', jwtAuth, messageController.sendText);
router.post('/dashboard/send-image', jwtAuth, messageController.sendImage);
router.post('/dashboard/send-button', jwtAuth, messageController.sendButton);

module.exports = router;
