/**
 * @fileoverview Abstract base class for all data extractors.
 *
 * Defines the interface and shared utilities (URL validation, rate limiting,
 * retry logic) that every extractor must follow. Concrete extractors
 * implement the `_fetch()` method for their specific data source.
 *
 * @module extractors/base
 */

import { createLogger } from '../logger.js';
import config from '../config.js';

const log = createLogger('Extractor');

/** URL schemes allowed for extraction (security: blocks javascript:, file:, etc.) */
const ALLOWED_SCHEMES = new Set(['http:', 'https:']);

export default class BaseExtractor {
  /**
   * @param {string} name - Human-readable name for this extractor
   * @param {Object} [options={}]
   * @param {number} [options.timeout] - Request timeout in ms
   * @param {number} [options.rateLimitDelay] - Delay between requests in ms
   * @param {number} [options.maxRetries] - Max retry attempts on failure
   */
  constructor(name, options = {}) {
    this.name = name;
    this.timeout = options.timeout || config.pipeline.extractTimeout;
    this.rateLimitDelay = options.rateLimitDelay || config.pipeline.rateLimitDelay;
    this.maxRetries = options.maxRetries || 3;
  }

  /**
   * Extract data from the configured source with retry logic.
   *
   * This is the public entry point. It wraps `_fetch()` with:
   * - Input validation
   * - Retry with exponential backoff
   * - Structured logging
   * - Timing metrics
   *
   * @param {Object} sourceConfig - Source-specific configuration from YAML
   * @returns {Promise<Array<Object>>} Array of extracted raw records
   */
  async extract(sourceConfig) {
    const startTime = Date.now();
    log.info(`[${this.name}] Starting extraction...`);

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const data = await this._fetch(sourceConfig);
        const duration = ((Date.now() - startTime) / 1000).toFixed(2);

        log.info(`[${this.name}] Extracted ${data.length} records in ${duration}s`);
        return data;
      } catch (error) {
        log.error(`[${this.name}] Attempt ${attempt}/${this.maxRetries} failed: ${error.message}`);

        if (attempt < this.maxRetries) {
          // Exponential backoff: 2s, 4s, 8s...
          const backoff = Math.pow(2, attempt) * 1000;
          log.debug(`[${this.name}] Retrying in ${backoff / 1000}s...`);
          await this._sleep(backoff);
        }
      }
    }

    throw new Error(`[${this.name}] All ${this.maxRetries} extraction attempts failed`);
  }

  /**
   * Fetch data from the source. Must be implemented by subclasses.
   *
   * @abstract
   * @param {Object} sourceConfig - Source-specific configuration
   * @returns {Promise<Array<Object>>} Raw extracted records
   */
  async _fetch(sourceConfig) {
    throw new Error(`${this.name}: _fetch() must be implemented by subclass`);
  }

  /**
   * Validate that a URL is safe to fetch (http/https only).
   *
   * Prevents SSRF attacks and dangerous protocol navigation
   * (javascript:, file:, data:, etc.).
   *
   * @param {string} url - The URL to validate
   * @throws {Error} If the URL uses a disallowed scheme
   */
  validateUrl(url) {
    try {
      const parsed = new URL(url);
      if (!ALLOWED_SCHEMES.has(parsed.protocol)) {
        throw new Error(`Blocked unsafe URL scheme "${parsed.protocol}" in: ${url}`);
      }
    } catch (error) {
      if (error.code === 'ERR_INVALID_URL') {
        throw new Error(`Invalid URL format: ${url}`);
      }
      throw error;
    }
  }

  /**
   * Sleep for a specified duration (rate limiting / backoff).
   *
   * @param {number} ms - Duration in milliseconds
   * @returns {Promise<void>}
   */
  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Clean up any resources (browser instances, connections, etc.).
   * Override in subclasses that hold resources.
   */
  async cleanup() {
    // Default: nothing to clean up
  }
}
