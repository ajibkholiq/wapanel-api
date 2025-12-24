const { ApiKeyModel, ApiUsageLogModel } = require('../models');

// In-memory rate limit store
const rateLimitStore = new Map();

// Cleanup old entries every 5 minutes
setInterval(() => {
    const now = Date.now();
    for (const [key, data] of rateLimitStore.entries()) {
        if (now > data.resetAt) {
            rateLimitStore.delete(key);
        }
    }
}, 5 * 60 * 1000);

// Helper to get client IP
const getClientIp = (req) => {
    return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 
           req.headers['x-real-ip'] || 
           req.connection?.remoteAddress || 
           req.socket?.remoteAddress ||
           'unknown';
};

// Helper to sanitize request body for logging (remove sensitive data)
const sanitizeRequestBody = (body) => {
    if (!body || typeof body !== 'object') return null;
    
    const sanitized = { ...body };
    const sensitiveFields = ['password', 'token', 'api_key', 'apiKey', 'secret'];
    
    sensitiveFields.forEach(field => {
        if (sanitized[field]) {
            sanitized[field] = '[REDACTED]';
        }
    });
    
    return sanitized;
};

// API Key authentication with rate limiting and usage logging
const apiKeyAuth = (req, res, next) => {
    const startTime = Date.now();
    const apiKey = req.headers['x-api-key'] || req.query.api_key;

    if (!apiKey) {
        return res.status(401).json({
            success: false,
            message: 'API key diperlukan',
            code: 'NO_API_KEY'
        });
    }

    const keyData = ApiKeyModel.findByKey(apiKey);
    if (!keyData) {
        return res.status(401).json({
            success: false,
            message: 'API key tidak valid',
            code: 'INVALID_API_KEY'
        });
    }

    if (!keyData.user_active) {
        // Log failed attempt
        setImmediate(() => {
            ApiUsageLogModel.create({
                apiKeyId: keyData.id,
                endpoint: req.originalUrl || req.url,
                method: req.method,
                statusCode: 403,
                responseTimeMs: Date.now() - startTime,
                ipAddress: getClientIp(req),
                userAgent: req.headers['user-agent'],
                errorMessage: 'User pemilik API key tidak aktif'
            });
        });

        return res.status(403).json({
            success: false,
            message: 'User pemilik API key tidak aktif',
            code: 'USER_INACTIVE'
        });
    }

    // Rate limiting
    const now = Date.now();
    const windowMs = 60 * 1000; // 1 minute window
    let rateData = rateLimitStore.get(apiKey);

    if (!rateData || now > rateData.resetAt) {
        rateData = {
            count: 0,
            resetAt: now + windowMs
        };
    }

    rateData.count++;
    rateLimitStore.set(apiKey, rateData);

    // Set rate limit headers
    const remaining = Math.max(0, keyData.rate_limit - rateData.count);
    res.setHeader('X-RateLimit-Limit', keyData.rate_limit);
    res.setHeader('X-RateLimit-Remaining', remaining);
    res.setHeader('X-RateLimit-Reset', Math.ceil(rateData.resetAt / 1000));

    if (rateData.count > keyData.rate_limit) {
        // Log rate limit exceeded
        setImmediate(() => {
            ApiUsageLogModel.create({
                apiKeyId: keyData.id,
                endpoint: req.originalUrl || req.url,
                method: req.method,
                statusCode: 429,
                responseTimeMs: Date.now() - startTime,
                ipAddress: getClientIp(req),
                userAgent: req.headers['user-agent'],
                errorMessage: 'Rate limit exceeded'
            });
        });

        return res.status(429).json({
            success: false,
            message: 'Rate limit exceeded. Coba lagi nanti.',
            code: 'RATE_LIMIT_EXCEEDED',
            retryAfter: Math.ceil((rateData.resetAt - now) / 1000)
        });
    }

    // Update request count in database (async, don't wait)
    setImmediate(() => {
        ApiKeyModel.incrementRequestCount(keyData.id);
    });

    // Attach key info to request (including phone number if tied to one)
    req.apiKey = {
        id: keyData.id,
        userId: keyData.user_id,
        email: keyData.email,
        rateLimit: keyData.rate_limit,
        phoneNumberId: keyData.phone_number_id || null,
        phoneNumber: keyData.phone_number || null
    };

    // Store start time for response logging
    req._apiLogStartTime = startTime;

    // Hook into response to log after completion
    const originalSend = res.send;
    res.send = function(body) {
        // Log successful API usage
        setImmediate(() => {
            let errorMessage = null;
            
            // Try to extract error message if response is not success
            if (res.statusCode >= 400) {
                try {
                    const parsed = typeof body === 'string' ? JSON.parse(body) : body;
                    errorMessage = parsed?.message || parsed?.error || null;
                } catch (e) {
                    // Ignore parse errors
                }
            }

            ApiUsageLogModel.create({
                apiKeyId: req.apiKey.id,
                endpoint: req.originalUrl || req.url,
                method: req.method,
                statusCode: res.statusCode,
                responseTimeMs: Date.now() - req._apiLogStartTime,
                ipAddress: getClientIp(req),
                userAgent: req.headers['user-agent'],
                requestBody: sanitizeRequestBody(req.body),
                errorMessage: errorMessage
            });
        });

        return originalSend.call(this, body);
    };

    next();
};

// Get rate limit status without consuming a request
const getRateLimitStatus = (apiKey) => {
    const keyData = ApiKeyModel.findByKey(apiKey);
    if (!keyData) return null;

    const rateData = rateLimitStore.get(apiKey);
    const now = Date.now();

    if (!rateData || now > rateData.resetAt) {
        return {
            limit: keyData.rate_limit,
            remaining: keyData.rate_limit,
            resetAt: now + 60000
        };
    }

    return {
        limit: keyData.rate_limit,
        remaining: Math.max(0, keyData.rate_limit - rateData.count),
        resetAt: rateData.resetAt
    };
};

module.exports = { apiKeyAuth, getRateLimitStatus };
