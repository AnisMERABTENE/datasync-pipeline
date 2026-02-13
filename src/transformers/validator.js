/**
 * @fileoverview Schema validation transformer using Joi.
 *
 * Validates each record against a Joi schema defined in the pipeline
 * configuration. Invalid records are logged and filtered out to prevent
 * corrupted data from reaching the database.
 *
 * @module transformers/validator
 */

import Joi from 'joi';
import { createLogger } from '../logger.js';
import BaseTransformer from './base.transformer.js';

const log = createLogger('Validator');

/**
 * Registry of pre-defined validation schemas for known pipelines.
 * Each schema defines the expected shape and types of a record.
 */
const SCHEMAS = {
  /** GitHub trending repository */
  githubTrending: Joi.object({
    name: Joi.string().required(),
    description: Joi.string().allow(null, '').default(''),
    language: Joi.string().allow(null, '').default('Unknown'),
    stars: Joi.number().integer().min(0).required(),
    forks: Joi.number().integer().min(0).default(0),
    todayStars: Joi.number().integer().min(0).default(0),
    synced_at: Joi.string().isoDate().optional(),
    source: Joi.string().optional(),
  }).unknown(true),

  /** HackerNews story */
  hackerNews: Joi.object({
    title: Joi.string().required(),
    url: Joi.string().uri().allow(null, '').default(''),
    score: Joi.number().integer().min(0).required(),
    author: Joi.string().required(),
    time: Joi.string().isoDate().optional(),
    comments: Joi.number().integer().min(0).default(0),
    id: Joi.number().integer().required(),
    synced_at: Joi.string().isoDate().optional(),
    source: Joi.string().optional(),
  }).unknown(true),

  /** Weather data point */
  weather: Joi.object({
    city: Joi.string().required(),
    country: Joi.string().required(),
    temp: Joi.number().required(),
    feels_like: Joi.number().required(),
    humidity: Joi.number().integer().min(0).max(100).required(),
    description: Joi.string().required(),
    wind_speed: Joi.number().min(0).required(),
    synced_at: Joi.string().isoDate().optional(),
    source: Joi.string().optional(),
  }).unknown(true),
};

export default class Validator extends BaseTransformer {
  constructor() {
    super('Validator');
  }

  /**
   * Validate records against a named schema.
   *
   * Invalid records are logged with details about the validation error
   * and excluded from the output. This prevents bad data from reaching
   * the database while providing visibility into data quality issues.
   *
   * @param {Array<Object>} records - Records to validate
   * @param {Object} options
   * @param {string} options.schema - Schema name from the SCHEMAS registry
   * @returns {Promise<Array<Object>>} Only records that pass validation
   */
  async _process(records, options = {}) {
    const { schema: schemaName } = options;

    if (!schemaName) {
      log.warn('No schema specified, skipping validation');
      return records;
    }

    const schema = SCHEMAS[schemaName];
    if (!schema) {
      log.warn(`Unknown schema "${schemaName}", skipping validation`);
      return records;
    }

    const valid = [];
    let invalidCount = 0;

    for (const record of records) {
      const { error, value } = schema.validate(record, {
        abortEarly: false,   // Report all errors, not just the first
        stripUnknown: false,  // Keep fields not in the schema
      });

      if (error) {
        invalidCount++;
        log.debug(
          `Invalid record skipped: ${error.details.map(d => d.message).join(', ')}`,
        );
      } else {
        valid.push(value);
      }
    }

    if (invalidCount > 0) {
      log.warn(`Validation rejected ${invalidCount}/${records.length} records`);
    }

    return valid;
  }

  /**
   * Get the list of available schema names.
   *
   * @returns {Array<string>} Registered schema names
   */
  static getAvailableSchemas() {
    return Object.keys(SCHEMAS);
  }
}
