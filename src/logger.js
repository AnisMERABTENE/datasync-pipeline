/**
 * @fileoverview Structured logging with Winston.
 *
 * Provides a pre-configured logger with:
 * - Console output with colors and timestamps
 * - File output for persistent logs (logs/pipeline.log)
 * - Log levels: error, warn, info, debug
 *
 * @module logger
 */

import winston from 'winston';
import { mkdirSync } from 'fs';
import config from './config.js';

// Ensure log directory exists with restricted permissions
mkdirSync(config.logging.dir, { recursive: true, mode: 0o700 });

/**
 * Custom format: [TIMESTAMP] LEVEL (label): message
 * Example: [2024-06-15 14:30:00] INFO (Extractor): Fetching data from API
 */
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, label, message, ...meta }) => {
    const prefix = label ? ` (${label})` : '';
    const extra = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return `[${timestamp}] ${level.toUpperCase()}${prefix}: ${message}${extra}`;
  }),
);

const logger = winston.createLogger({
  level: config.logging.level,
  format: logFormat,
  transports: [
    // Console: colored output for development
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        logFormat,
      ),
    }),
    // File: persistent logs for debugging and auditing
    new winston.transports.File({
      filename: `${config.logging.dir}/pipeline.log`,
      maxsize: 5_242_880, // 5MB per file
      maxFiles: 3,        // Keep last 3 log files (15MB total)
    }),
  ],
});

/**
 * Create a child logger with a label for a specific module.
 *
 * @param {string} label - Module name shown in log output (e.g., "Extractor")
 * @returns {winston.Logger} A labeled child logger
 *
 * @example
 * const log = createLogger('MongoLoader');
 * log.info('Connected to database');
 * // Output: [2024-06-15 14:30] INFO (MongoLoader): Connected to database
 */
export function createLogger(label) {
  return logger.child({ label });
}

export default logger;
