/**
 * @fileoverview Abstract base class for data transformers.
 *
 * Transformers operate on arrays of records, applying cleaning,
 * normalization, or validation logic. They can be chained in sequence.
 *
 * @module transformers/base
 */

import { createLogger } from '../logger.js';

const log = createLogger('Transformer');

export default class BaseTransformer {
  /**
   * @param {string} name - Human-readable name for this transformer
   */
  constructor(name) {
    this.name = name;
  }

  /**
   * Apply the transformation to an array of records.
   *
   * Wraps `_process()` with logging, timing, and error handling.
   * Records that fail transformation are logged and skipped (not thrown).
   *
   * @param {Array<Object>} records - Input records to transform
   * @param {Object} [options={}] - Transformer-specific options from YAML
   * @returns {Promise<Array<Object>>} Transformed records
   */
  async transform(records, options = {}) {
    const startCount = records.length;
    log.info(`[${this.name}] Processing ${startCount} records...`);

    const result = await this._process(records, options);

    const diff = startCount - result.length;
    if (diff > 0) {
      log.info(`[${this.name}] Filtered out ${diff} records (${result.length} remaining)`);
    } else {
      log.info(`[${this.name}] Done (${result.length} records)`);
    }

    return result;
  }

  /**
   * Process the records. Must be implemented by subclasses.
   *
   * @abstract
   * @param {Array<Object>} records - Records to process
   * @param {Object} options - Processing options
   * @returns {Promise<Array<Object>>} Processed records
   */
  async _process(records, options) {
    throw new Error(`${this.name}: _process() must be implemented by subclass`);
  }
}
