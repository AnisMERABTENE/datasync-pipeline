/**
 * @fileoverview REST API data extractor.
 *
 * Fetches data from JSON REST APIs with support for:
 * - Single URL fetch
 * - Multiple URLs (batch)
 * - ID-based batch: fetch a list of IDs, then fetch each item (HackerNews pattern)
 * - City-based batch: build URLs for each city (Weather pattern)
 *
 * Uses the native fetch() API (Node 18+).
 *
 * @module extractors/api
 */

import { createLogger } from '../logger.js';
import config from '../config.js';
import BaseExtractor from './base.extractor.js';

const log = createLogger('APIExtractor');

export default class ApiExtractor extends BaseExtractor {
  constructor(options = {}) {
    super('APIExtractor', options);
  }

  /**
   * Fetch data from a REST API endpoint.
   *
   * Dispatches to the appropriate fetch strategy based on the config:
   * - `batch: true` + `itemUrl` → ID-based batch (HackerNews)
   * - `cities` → city-based multi-fetch (Weather)
   * - `urls` → explicit URL list
   * - Default → single URL
   *
   * @param {Object} sourceConfig - API configuration from pipeline YAML
   * @returns {Promise<Array<Object>>} Parsed JSON records
   */
  async _fetch(sourceConfig) {
    const { url, urls, headers = {}, responsePath, batch, cities } = sourceConfig;

    // Mode 1: ID-based batch (fetch list of IDs, then each item)
    if (batch && sourceConfig.itemUrl) {
      return this._fetchBatchByIds(sourceConfig);
    }

    // Mode 2: City-based multi-fetch (weather)
    if (cities && Array.isArray(cities)) {
      return this._fetchByCities(sourceConfig);
    }

    // Mode 3: Explicit URL list
    if (urls && Array.isArray(urls)) {
      return this._fetchMultiple(urls, headers, responsePath);
    }

    // Mode 4: Single URL
    this.validateUrl(url);
    return this._fetchSingle(url, headers, responsePath);
  }

  /**
   * Fetch a single API endpoint and parse the response.
   *
   * @param {string} url - API endpoint URL
   * @param {Object} headers - HTTP headers
   * @param {string} [responsePath] - Path to data in response JSON
   * @returns {Promise<Array<Object>>}
   */
  async _fetchSingle(url, headers, responsePath) {
    log.debug(`Fetching: ${url}`);

    const response = await fetch(url, {
      headers: { 'Accept': 'application/json', ...headers },
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      throw new Error(`API returned ${response.status} ${response.statusText} for ${url}`);
    }

    const json = await response.json();

    // Extract nested data if a response path is specified
    const data = responsePath ? this._getNestedValue(json, responsePath) : json;

    // Ensure we always return an array
    return Array.isArray(data) ? data : [data];
  }

  /**
   * ID-based batch fetch (HackerNews pattern).
   *
   * 1. Fetch the main URL to get an array of IDs
   * 2. Limit to `maxItems` IDs
   * 3. Fetch each item by replacing {id} in `itemUrl`
   *
   * @param {Object} sourceConfig - Pipeline extract config
   * @returns {Promise<Array<Object>>} All fetched items
   */
  async _fetchBatchByIds(sourceConfig) {
    const { url, itemUrl, maxItems = 30, headers = {}, timeout } = sourceConfig;

    // Override timeout if specified in YAML
    if (timeout) this.timeout = timeout;

    this.validateUrl(url);
    log.info(`Fetching ID list from: ${url}`);

    const ids = await this._fetchSingle(url, headers);
    const limitedIds = ids.slice(0, maxItems);
    log.info(`Fetching ${limitedIds.length} items (from ${ids.length} total IDs)`);

    const results = [];
    for (const id of limitedIds) {
      const itemEndpoint = itemUrl.replace('{id}', id);
      this.validateUrl(itemEndpoint);

      try {
        const [item] = await this._fetchSingle(itemEndpoint, headers);
        if (item) {
          // Map HN API fields to our expected schema
          results.push(this._normalizeHNItem(item));
        }
      } catch (err) {
        // Skip individual item failures — don't let one bad item kill the batch
        log.warn(`Failed to fetch item ${id}: ${err.message}`);
      }

      // Rate limiting between requests
      await this._sleep(this.rateLimitDelay);
    }

    return results;
  }

  /**
   * Normalize a HackerNews API item to our expected format.
   *
   * The HN API returns `descendants` for comment count and `time`
   * as a Unix timestamp. We map these to our schema fields.
   *
   * @param {Object} item - Raw HN API response
   * @returns {Object} Normalized record
   */
  _normalizeHNItem(item) {
    return {
      id: item.id,
      title: item.title || '',
      url: item.url || '',
      score: item.score || 0,
      author: item.by || 'unknown',
      time: item.time, // Unix timestamp, normalized later by the transformer
      comments: item.descendants || 0,
    };
  }

  /**
   * City-based multi-fetch (Weather pattern).
   *
   * Builds a URL for each city using query parameters from the config.
   * Resolves environment variable references in params (e.g., "${OPENWEATHER_API_KEY}").
   *
   * @param {Object} sourceConfig - Pipeline extract config with `cities` array
   * @returns {Promise<Array<Object>>} Weather data for each city
   */
  async _fetchByCities(sourceConfig) {
    const { url, cities, params = {}, headers = {}, timeout } = sourceConfig;

    if (timeout) this.timeout = timeout;

    // Resolve env variable references in params (e.g., "${OPENWEATHER_API_KEY}")
    const resolvedParams = this._resolveEnvParams(params);

    const results = [];
    for (const city of cities) {
      const queryParams = new URLSearchParams({
        ...resolvedParams,
        q: city,
      });

      const fullUrl = `${url}?${queryParams.toString()}`;
      this.validateUrl(fullUrl);

      try {
        const [data] = await this._fetchSingle(fullUrl, headers);
        if (data) {
          // Flatten the nested OpenWeatherMap response into a clean record
          results.push(this._normalizeWeatherData(data, city));
        }
      } catch (err) {
        log.warn(`Failed to fetch weather for ${city}: ${err.message}`);
      }

      await this._sleep(this.rateLimitDelay);
    }

    return results;
  }

  /**
   * Normalize an OpenWeatherMap response into a flat record.
   *
   * The OWM API nests data in `main`, `weather[0]`, `wind`, etc.
   * We flatten it into a single-level object for easier processing.
   *
   * @param {Object} data - Raw OWM API response
   * @param {string} city - City name used in the query
   * @returns {Object} Flat weather record
   */
  _normalizeWeatherData(data, city) {
    return {
      city: data.name || city,
      country: data.sys?.country || '',
      temp: data.main?.temp,
      feels_like: data.main?.feels_like,
      humidity: data.main?.humidity,
      description: data.weather?.[0]?.description || '',
      wind_speed: data.wind?.speed,
    };
  }

  /**
   * Resolve environment variable references in param values.
   *
   * Replaces "${VAR_NAME}" patterns with the actual env value.
   * This allows pipeline YAML to reference secrets without hardcoding them.
   *
   * @param {Object} params - Parameter object with possible env references
   * @returns {Object} Params with resolved values
   */
  _resolveEnvParams(params) {
    const resolved = {};
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string' && value.startsWith('${') && value.endsWith('}')) {
        // Extract env var name: "${OPENWEATHER_API_KEY}" -> "OPENWEATHER_API_KEY"
        const envKey = value.slice(2, -1);
        resolved[key] = process.env[envKey] || '';
        if (!resolved[key]) {
          log.warn(`Environment variable ${envKey} is not set`);
        }
      } else {
        resolved[key] = value;
      }
    }
    return resolved;
  }

  /**
   * Fetch multiple URLs sequentially with rate limiting between each call.
   *
   * @param {Array<string>} urls - List of API endpoints
   * @param {Object} headers - HTTP headers
   * @param {string} [responsePath] - Path to data in each response
   * @returns {Promise<Array<Object>>} Combined results from all URLs
   */
  async _fetchMultiple(urls, headers, responsePath) {
    const allResults = [];

    for (let i = 0; i < urls.length; i++) {
      this.validateUrl(urls[i]);
      const results = await this._fetchSingle(urls[i], headers, responsePath);
      allResults.push(...results);

      if (i < urls.length - 1) {
        await this._sleep(this.rateLimitDelay);
      }
    }

    return allResults;
  }

  /**
   * Access a nested value in an object using dot notation.
   *
   * @param {Object} obj - The source object
   * @param {string} path - Dot-separated path (e.g., "data.items")
   * @returns {*} The value at the specified path
   */
  _getNestedValue(obj, path) {
    if (!path) return obj;
    return path.split('.').reduce((current, key) => {
      if (current === null || current === undefined) return undefined;
      return current[key];
    }, obj);
  }
}
