const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { jwtAuth, adminOnly } = require('../middleware/jwtAuth');

// All admin routes require JWT + admin role
router.use(jwtAuth);
router.use(adminOnly);

// Dashboard
router.get('/dashboard/stats', adminController.getDashboardStats);

// User management
router.get('/users', adminController.getUsers);
router.get('/users/:userId', adminController.getUserDetails);
router.put('/users/:userId', adminController.updateUser);
router.put('/users/:userId/role', adminController.changeUserRole);
router.post('/users/:userId/toggle-status', adminController.toggleUserStatus);
router.put('/users/:userId/rate-limit', adminController.setUserRateLimit);
router.delete('/users/:userId', adminController.deleteUser);

// Phone management (admin view)
router.get('/phones', adminController.getAllPhones);

// API key management (admin view)
router.get('/api-keys', adminController.getAllApiKeys);
router.put('/api-keys/:keyId/rate-limit', adminController.updateApiKeyRateLimit);
router.post('/api-keys/:keyId/toggle', adminController.toggleApiKeyStatus);
router.delete('/api-keys/:keyId', adminController.deleteApiKey);

// Admin WhatsApp session
router.get('/session/status', adminController.getAdminSessionStatus);
router.post('/session/start', adminController.startAdminSession);
router.post('/session/restart', adminController.reconnectAdminSession);
router.get('/session/qr', adminController.getAdminQR);
router.post('/session/reconnect', adminController.reconnectAdminSession);
router.post('/session/logout', adminController.logoutAdminSession);

// Settings
router.get('/settings', adminController.getSettings);
router.put('/settings', adminController.updateSettings);

module.exports = router;
