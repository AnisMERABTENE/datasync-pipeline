/**
 * @fileoverview MongoDB loader with bulk upsert operations.
 *
 * Connects to MongoDB using the native driver and performs
 * bulk upsert writes for efficient data loading. Handles
 * connection pooling and automatic reconnection.
 *
 * Security: all record keys are sanitized to prevent
 * MongoDB operator injection (no keys starting with $).
 *
 * @module loaders/mongodb
 */

import { MongoClient } from 'mongodb';
import { createLogger } from '../logger.js';
import config from '../config.js';
import BaseLoader from './base.loader.js';

const log = createLogger('MongoLoader');

export default class MongoDBLoader extends BaseLoader {
  constructor() {
    super('MongoDB');
    this.client = null;
    this.db = null;
  }

  /**
   * Establish a connection to MongoDB.
   *
   * Uses the connection string from environment variables.
   * The driver handles connection pooling internally — we
   * reuse a single client instance across multiple loads.
   *
   * @returns {Promise<void>}
   */
  async connect() {
    if (this.client) return; // Already connected

    const uri = config.mongodb.uri;
    if (!uri) {
      throw new Error('MONGODB_URI is not configured. Set it in .env or environment.');
    }

    this.client = new MongoClient(uri, {
      // Cap connection pool to avoid overwhelming small Atlas clusters
      maxPoolSize: 10,
      // Fail fast if the server is unreachable on first connect
      serverSelectionTimeoutMS: 5000,
      // Close idle connections after 30s to free resources
      maxIdleTimeMS: 30000,
    });

    await this.client.connect();
    this.db = this.client.db(config.mongodb.database);
    log.info(`Connected to MongoDB database: ${config.mongodb.database}`);
  }

  /**
   * Write records to a MongoDB collection using bulk upsert.
   *
   * Each record is upserted based on a unique key field (e.g., "name"
   * for GitHub repos, "id" for HackerNews stories). If no upsertKey
   * is configured, records are inserted directly.
   *
   * @param {Array<Object>} records - Sanitized records to write
   * @param {Object} targetConfig - Must include `collection` and optionally `upsertKey`
   * @returns {Promise<Object>} Stats: { inserted, modified, upserted }
   */
  async _write(records, targetConfig) {
    const { collection: collectionName, upsertKey } = targetConfig;

    if (!collectionName) {
      throw new Error('MongoDB target requires a "collection" name in pipeline config');
    }

    await this.connect();
    const collection = this.db.collection(collectionName);

    // Sanitize all records to block MongoDB operator injection
    const safeRecords = records.map(r => this._sanitize(r));

    if (upsertKey) {
      return this._bulkUpsert(collection, safeRecords, upsertKey);
    }

    // No upsert key — simple bulk insert
    const result = await collection.insertMany(safeRecords, {
      ordered: false, // Continue inserting even if one fails (e.g., duplicate _id)
    });

    return {
      inserted: result.insertedCount,
      modified: 0,
      upserted: 0,
    };
  }

  /**
   * Perform a bulk upsert: update existing records or insert new ones.
   *
   * Uses `bulkWrite` with `updateOne` + `upsert: true` for each record.
   * This is more efficient than individual upserts because it sends
   * all operations in a single round-trip to the server.
   *
   * @param {import('mongodb').Collection} collection - Target collection
   * @param {Array<Object>} records - Records to upsert
   * @param {string} upsertKey - Field name used to match existing documents
   * @returns {Promise<Object>} Bulk write stats
   */
  async _bulkUpsert(collection, records, upsertKey) {
    const operations = records.map(record => ({
      updateOne: {
        filter: { [upsertKey]: record[upsertKey] },
        update: { $set: record },
        upsert: true,
      },
    }));

    const result = await collection.bulkWrite(operations, {
      ordered: false, // Maximize throughput by allowing parallel execution
    });

    const stats = {
      inserted: result.insertedCount,
      modified: result.modifiedCount,
      upserted: result.upsertedCount,
    };

    log.info(
      `[${collection.collectionName}] Inserted: ${stats.inserted}, ` +
      `Modified: ${stats.modified}, Upserted: ${stats.upserted}`,
    );

    return stats;
  }

  /**
   * Sanitize a record to prevent MongoDB operator injection.
   *
   * MongoDB treats keys starting with "$" as operators ($set, $where, etc.).
   * If an attacker controls a field name, they could inject queries.
   * We strip the "$" prefix from any key to neutralize this vector.
   *
   * @param {Object} record - Raw record
   * @returns {Object} Record with safe keys
   */
  _sanitize(record) {
    const safe = {};
    for (const [key, value] of Object.entries(record)) {
      // Strip leading $ to prevent operator injection
      const safeKey = key.startsWith('$') ? key.slice(1) : key;

      // Recursively sanitize nested objects
      if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
        safe[safeKey] = this._sanitize(value);
      } else {
        safe[safeKey] = value;
      }
    }
    return safe;
  }

  /**
   * Close the MongoDB connection and release resources.
   */
  async cleanup() {
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.db = null;
      log.info('MongoDB connection closed');
    }
  }
}
