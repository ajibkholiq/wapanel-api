const db = require('../database/db');

const ApiUsageLogModel = {
    // Create usage log entry
    create: (data) => {
        const stmt = db.prepare(`
            INSERT INTO api_usage_logs (
                api_key_id, 
                endpoint, 
                method, 
                status_code, 
                response_time_ms,
                ip_address, 
                user_agent,
                request_body,
                error_message
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        
        const result = stmt.run(
            data.apiKeyId,
            data.endpoint,
            data.method,
            data.statusCode || null,
            data.responseTimeMs || null,
            data.ipAddress || null,
            data.userAgent || null,
            data.requestBody ? JSON.stringify(data.requestBody) : null,
            data.errorMessage || null
        );
        
        return { id: result.lastInsertRowid };
    },

    // Get logs for specific API key with pagination
    getByApiKeyId: (apiKeyId, options = {}) => {
        const { limit = 50, offset = 0, startDate, endDate } = options;
        
        let query = `
            SELECT * FROM api_usage_logs 
            WHERE api_key_id = ?
        `;
        const params = [apiKeyId];

        if (startDate) {
            query += ` AND created_at >= ?`;
            params.push(startDate);
        }

        if (endDate) {
            query += ` AND created_at <= ?`;
            params.push(endDate);
        }

        query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;
        params.push(limit, offset);

        const stmt = db.prepare(query);
        return stmt.all(...params);
    },

    // Get logs count for API key
    getCountByApiKeyId: (apiKeyId, options = {}) => {
        const { startDate, endDate } = options;
        
        let query = `
            SELECT COUNT(*) as total FROM api_usage_logs 
            WHERE api_key_id = ?
        `;
        const params = [apiKeyId];

        if (startDate) {
            query += ` AND created_at >= ?`;
            params.push(startDate);
        }

        if (endDate) {
            query += ` AND created_at <= ?`;
            params.push(endDate);
        }

        const stmt = db.prepare(query);
        return stmt.get(...params).total;
    },

    // Get statistics for API key
    getStatsByApiKeyId: (apiKeyId, days = 7) => {
        const stmt = db.prepare(`
            SELECT 
                COUNT(*) as total_requests,
                SUM(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END) as success_count,
                SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as error_count,
                AVG(response_time_ms) as avg_response_time,
                MAX(response_time_ms) as max_response_time,
                MIN(response_time_ms) as min_response_time
            FROM api_usage_logs 
            WHERE api_key_id = ? 
            AND created_at >= datetime('now', '-' || ? || ' days')
        `);
        return stmt.get(apiKeyId, days);
    },

    // Get daily usage for API key
    getDailyUsage: (apiKeyId, days = 30) => {
        const stmt = db.prepare(`
            SELECT 
                DATE(created_at) as date,
                COUNT(*) as requests,
                SUM(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END) as success,
                SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errors
            FROM api_usage_logs 
            WHERE api_key_id = ? 
            AND created_at >= datetime('now', '-' || ? || ' days')
            GROUP BY DATE(created_at)
            ORDER BY date DESC
        `);
        return stmt.all(apiKeyId, days);
    },

    // Get endpoint usage breakdown
    getEndpointStats: (apiKeyId, days = 7) => {
        const stmt = db.prepare(`
            SELECT 
                endpoint,
                method,
                COUNT(*) as count,
                AVG(response_time_ms) as avg_response_time
            FROM api_usage_logs 
            WHERE api_key_id = ? 
            AND created_at >= datetime('now', '-' || ? || ' days')
            GROUP BY endpoint, method
            ORDER BY count DESC
        `);
        return stmt.all(apiKeyId, days);
    },

    // Get all logs for user (across all API keys)
    getByUserId: (userId, options = {}) => {
        const { limit = 50, offset = 0 } = options;
        
        const stmt = db.prepare(`
            SELECT aul.*, ak.name as api_key_name, ak.key as api_key
            FROM api_usage_logs aul
            JOIN api_keys ak ON aul.api_key_id = ak.id
            WHERE ak.user_id = ?
            ORDER BY aul.created_at DESC
            LIMIT ? OFFSET ?
        `);
        return stmt.all(userId, limit, offset);
    },

    // Cleanup old logs (keep last N days)
    cleanup: (retentionDays = 30) => {
        const stmt = db.prepare(`
            DELETE FROM api_usage_logs 
            WHERE created_at < datetime('now', '-' || ? || ' days')
        `);
        return stmt.run(retentionDays);
    }
};

module.exports = ApiUsageLogModel;
