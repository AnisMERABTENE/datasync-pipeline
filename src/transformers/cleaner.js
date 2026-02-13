/**
 * @fileoverview Data cleaning transformer.
 *
 * Removes invalid, duplicate, and empty records from the dataset.
 * Trims string values and normalizes whitespace.
 *
 * @module transformers/cleaner
 */

import BaseTransformer from './base.transformer.js';

export default class Cleaner extends BaseTransformer {
  constructor() {
    super('Cleaner');
  }

  /**
   * Clean records by trimming strings, removing nulls, and deduplicating.
   *
   * Steps applied in order:
   * 1. Trim all string values and collapse whitespace
   * 2. Remove records where all fields are null/empty
   * 3. Remove duplicate records (based on a dedup key if specified)
   *
   * @param {Array<Object>} records - Raw records to clean
   * @param {Object} [options={}]
   * @param {string} [options.dedupKey] - Field name to use for deduplication
   * @param {Array<string>} [options.requiredFields] - Fields that must have a value
   * @returns {Promise<Array<Object>>} Cleaned records
   */
  async _process(records, options = {}) {
    const { dedupKey, requiredFields = [] } = options;

    let cleaned = records
      // Step 1: Trim all string values
      .map(record => this._trimStrings(record))
      // Step 2: Remove records where all values are empty
      .filter(record => !this._isEmpty(record));

    // Step 3: Remove records missing required fields
    if (requiredFields.length > 0) {
      cleaned = cleaned.filter(record =>
        requiredFields.every(field => {
          const value = record[field];
          return value !== null && value !== undefined && value !== '';
        }),
      );
    }

    // Step 4: Deduplicate by key field
    if (dedupKey) {
      cleaned = this._deduplicate(cleaned, dedupKey);
    }

    return cleaned;
  }

  /**
   * Trim all string values in a record and collapse internal whitespace.
   *
   * @param {Object} record - A single data record
   * @returns {Object} Record with trimmed string values
   */
  _trimStrings(record) {
    const trimmed = {};
    for (const [key, value] of Object.entries(record)) {
      if (typeof value === 'string') {
        // Trim edges and collapse multiple spaces/newlines into single space
        trimmed[key] = value.replace(/\s+/g, ' ').trim();
      } else {
        trimmed[key] = value;
      }
    }
    return trimmed;
  }

  /**
   * Check if all values in a record are null, undefined, or empty strings.
   *
   * @param {Object} record - Record to check
   * @returns {boolean} True if the record is empty
   */
  _isEmpty(record) {
    return Object.values(record).every(
      value => value === null || value === undefined || value === '',
    );
  }

  /**
   * Remove duplicate records based on a key field.
   * Keeps the first occurrence of each unique key value.
   *
   * @param {Array<Object>} records - Records to deduplicate
   * @param {string} key - Field name to use as the unique key
   * @returns {Array<Object>} Deduplicated records
   */
  _deduplicate(records, key) {
    const seen = new Set();
    return records.filter(record => {
      const value = record[key];
      if (value === null || value === undefined) return true; // Keep records without the key
      if (seen.has(value)) return false;
      seen.add(value);
      return true;
    });
  }
}
