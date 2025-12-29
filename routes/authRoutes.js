const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { jwtAuth } = require('../middleware/jwtAuth');

// Public routes
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

// Protected routes
router.get('/me', jwtAuth, authController.me);
router.put('/profile', jwtAuth, authController.updateProfile);
router.put('/change-password', jwtAuth, authController.changePassword);
router.post('/logout-all', jwtAuth, authController.logoutAll);
router.get('/sessions', jwtAuth, authController.getSessions);
router.delete('/sessions/:sessionId', jwtAuth, authController.revokeSession);

module.exports = router;
