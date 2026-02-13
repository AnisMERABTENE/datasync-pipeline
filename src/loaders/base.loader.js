/**
 * @fileoverview Abstract base class for data loaders.
 *
 * Loaders persist transformed data to a storage backend
 * (MongoDB, JSON files, etc.). Each loader handles connection
 * management and bulk write operations.
 *
 * @module loaders/base
 */

import { createLogger } from '../logger.js';

const log = createLogger('Loader');

export default class BaseLoader {
  /**
   * @param {string} name - Human-readable name for this loader
   */
  constructor(name) {
    this.name = name;
  }

  /**
   * Load records into the storage backend.
   *
   * Wraps `_write()` with logging, timing, and error handling.
   *
   * @param {Array<Object>} records - Transformed records to persist
   * @param {Object} targetConfig - Target-specific configuration from YAML
   * @returns {Promise<Object>} Load result with stats (inserted, updated, etc.)
   */
  async load(records, targetConfig) {
    if (!records || records.length === 0) {
      log.warn(`[${this.name}] No records to load`);
      return { loaded: 0 };
    }

    const startTime = Date.now();
    log.info(`[${this.name}] Loading ${records.length} records...`);

    const result = await this._write(records, targetConfig);
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);

    log.info(`[${this.name}] Loaded ${records.length} records in ${duration}s`);
    return result;
  }

  /**
   * Write records to the storage backend. Must be implemented by subclasses.
   *
   * @abstract
   * @param {Array<Object>} records - Records to write
   * @param {Object} targetConfig - Storage configuration
   * @returns {Promise<Object>} Write result with stats
   */
  async _write(records, targetConfig) {
    throw new Error(`${this.name}: _write() must be implemented by subclass`);
  }

  /**
   * Close connections and release resources.
   * Override in subclasses that hold database connections.
   */
  async cleanup() {
    // Default: nothing to clean up
  }
}
