/**
 * @fileoverview JSON file loader — fallback when MongoDB is unavailable.
 *
 * Writes records to a local JSON file in the `data/` directory.
 * Useful for development, testing, and environments without
 * a database connection. Each run overwrites the previous file
 * to keep the data fresh.
 *
 * @module loaders/json
 */

import { writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { createLogger } from '../logger.js';
import BaseLoader from './base.loader.js';

const log = createLogger('JsonLoader');

export default class JsonLoader extends BaseLoader {
  constructor() {
    super('JSON File');
  }

  /**
   * Write records to a JSON file.
   *
   * Creates the output directory if it doesn't exist. The file
   * contains a metadata wrapper with timestamp and record count
   * for easy inspection.
   *
   * @param {Array<Object>} records - Records to write
   * @param {Object} targetConfig - Must include `filePath` (relative to project root)
   * @returns {Promise<Object>} Write stats
   */
  async _write(records, targetConfig) {
    const { filePath } = targetConfig;

    if (!filePath) {
      throw new Error('JSON target requires a "filePath" in pipeline config');
    }

    // Resolve path relative to project root (2 levels up from src/loaders/)
    const absolutePath = join(process.cwd(), filePath);

    // Ensure the parent directory exists
    await mkdir(dirname(absolutePath), { recursive: true });

    // Wrap records with metadata for easier debugging
    const output = {
      _meta: {
        exportedAt: new Date().toISOString(),
        recordCount: records.length,
      },
      records,
    };

    await writeFile(absolutePath, JSON.stringify(output, null, 2), 'utf-8');
    log.info(`Wrote ${records.length} records to ${filePath}`);

    return {
      inserted: records.length,
      modified: 0,
      upserted: 0,
      filePath,
    };
  }
}
