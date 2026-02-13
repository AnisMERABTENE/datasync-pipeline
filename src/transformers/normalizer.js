/**
 * @fileoverview Data normalization transformer.
 *
 * Standardizes data formats across different sources:
 * - Dates to ISO 8601
 * - Numbers from strings (e.g., "1.2k" -> 1200)
 * - Temperature unit conversion
 * - Text casing normalization
 *
 * @module transformers/normalizer
 */

import BaseTransformer from './base.transformer.js';

export default class Normalizer extends BaseTransformer {
  constructor() {
    super('Normalizer');
  }

  /**
   * Normalize records by applying configured transformations.
   *
   * @param {Array<Object>} records - Records to normalize
   * @param {Object} [options={}]
   * @param {Object} [options.fields] - Map of { fieldName: transformationType }
   * @param {boolean} [options.addTimestamp] - Add a `synced_at` ISO timestamp
   * @param {string} [options.addSource] - Add a `source` field with this value
   * @returns {Promise<Array<Object>>} Normalized records
   *
   * @example
   * // Pipeline YAML:
   * // normalize:
   * //   fields:
   * //     stars: "number"
   * //     created_at: "date"
   * //     temp: "kelvinToCelsius"
   * //   addTimestamp: true
   */
  async _process(records, options = {}) {
    const { fields = {}, addTimestamp = false, addSource } = options;

    return records.map(record => {
      const normalized = { ...record };

      // Apply field-specific transformations
      for (const [fieldName, transformType] of Object.entries(fields)) {
        if (normalized[fieldName] !== null && normalized[fieldName] !== undefined) {
          normalized[fieldName] = this._applyTransform(normalized[fieldName], transformType);
        }
      }

      // Add sync metadata
      if (addTimestamp) {
        normalized.synced_at = new Date().toISOString();
      }
      if (addSource) {
        normalized.source = addSource;
      }

      return normalized;
    });
  }

  /**
   * Apply a specific transformation to a value based on type.
   *
   * @param {*} value - The value to transform
   * @param {string} type - Transformation type identifier
   * @returns {*} Transformed value
   */
  _applyTransform(value, type) {
    switch (type) {
      case 'number':
        return this.parseNumber(value);
      case 'date':
        return this.parseDate(value);
      case 'lowercase':
        return typeof value === 'string' ? value.toLowerCase() : value;
      case 'uppercase':
        return typeof value === 'string' ? value.toUpperCase() : value;
      case 'kelvinToCelsius':
        return this.kelvinToCelsius(value);
      case 'boolean':
        return Boolean(value);
      default:
        return value;
    }
  }

  /**
   * Parse a human-readable number string into a numeric value.
   *
   * Handles GitHub/social media abbreviated formats:
   * - "1.2k" -> 1200
   * - "3,456" -> 3456
   * - "2.5M" -> 2500000
   *
   * @param {string|number} value - Number or number-like string
   * @returns {number} Parsed numeric value
   */
  parseNumber(value) {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return 0;

    // Remove commas used as thousand separators
    let cleaned = value.replace(/,/g, '').trim();

    // Handle abbreviated suffixes (k, M, B)
    const suffixMatch = cleaned.match(/^([\d.]+)\s*([kKmMbB])$/);
    if (suffixMatch) {
      const num = parseFloat(suffixMatch[1]);
      const multipliers = { k: 1_000, m: 1_000_000, b: 1_000_000_000 };
      const multiplier = multipliers[suffixMatch[2].toLowerCase()] || 1;
      return Math.round(num * multiplier);
    }

    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? 0 : parsed;
  }

  /**
   * Parse a date string into ISO 8601 format.
   *
   * @param {string|number} value - Date string or Unix timestamp
   * @returns {string} ISO 8601 date string
   */
  parseDate(value) {
    if (typeof value === 'number') {
      // Unix timestamps: seconds if < 10 digits, milliseconds otherwise
      const ms = value < 10_000_000_000 ? value * 1000 : value;
      return new Date(ms).toISOString();
    }

    const date = new Date(value);
    return isNaN(date.getTime()) ? value : date.toISOString();
  }

  /**
   * Convert temperature from Kelvin to Celsius.
   *
   * @param {number} kelvin - Temperature in Kelvin
   * @returns {number} Temperature in Celsius, rounded to 1 decimal
   */
  kelvinToCelsius(kelvin) {
    const num = typeof kelvin === 'string' ? parseFloat(kelvin) : kelvin;
    return Math.round((num - 273.15) * 10) / 10;
  }
}
