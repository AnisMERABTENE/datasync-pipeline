/**
 * @fileoverview Centralized configuration management.
 *
 * Loads environment variables from .env and provides typed, validated
 * access to all configuration values used across the application.
 * Uses sensible defaults so the pipeline works out-of-the-box with
 * zero configuration (falls back to JSON file loader).
 *
 * @module config
 */

import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

// Load .env file from project root
const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '..', '.env') });

/** @type {Object} Application configuration */
const config = {
  /** MongoDB connection settings */
  mongodb: {
    uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/datasync',
    /** Database name (extracted from URI or fallback) */
    database: process.env.MONGODB_DATABASE || 'datasync',
    /** Connection timeout in milliseconds */
    connectTimeoutMs: 10_000,
    /** Maximum number of connections in the pool */
    maxPoolSize: 5,
  },

  /** External API keys */
  api: {
    openWeatherKey: process.env.OPENWEATHER_API_KEY || '',
  },

  /** Pipeline execution settings */
  pipeline: {
    /** Default data loader when none is specified: "mongodb" or "json" */
    defaultLoader: process.env.DEFAULT_LOADER || 'json',
    /** Maximum time for a single extraction step (ms) */
    extractTimeout: 30_000,
    /** Delay between consecutive API calls to respect rate limits (ms) */
    rateLimitDelay: 1_000,
  },

  /** Logging configuration */
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    /** Directory for log files (relative to project root) */
    dir: resolve(__dirname, '..', 'logs'),
  },

  /** Output directory for JSON loader fallback */
  dataDir: resolve(__dirname, '..', 'data'),

  /** Project root path */
  rootDir: resolve(__dirname, '..'),
};

export default config;
