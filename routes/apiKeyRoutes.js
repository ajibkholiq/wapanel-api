const express = require('express');
const router = express.Router();
const apiKeyController = require('../controllers/apiKeyController');
const { jwtAuth } = require('../middleware/jwtAuth');

// Protected routes - require JWT auth
router.use(jwtAuth);

// API key management
router.get('/', apiKeyController.getUserKeys);
router.post('/generate', apiKeyController.generate);
router.post('/:keyId/toggle', apiKeyController.toggle);
router.delete('/:keyId', apiKeyController.revoke);

// API usage logs
router.get('/usage/all', apiKeyController.getAllUsageLogs);
router.get('/:keyId/usage', apiKeyController.getUsageLogs);
router.get('/:keyId/stats', apiKeyController.getUsageStats);

module.exports = router;
