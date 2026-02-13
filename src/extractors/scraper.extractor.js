/**
 * @fileoverview Web scraping extractor using Puppeteer.
 *
 * Launches a headless Chrome browser to scrape JavaScript-heavy pages.
 * Extracts structured data from HTML using CSS selectors defined in
 * the pipeline YAML configuration.
 *
 * @module extractors/scraper
 */

import puppeteer from 'puppeteer';
import { createLogger } from '../logger.js';
import BaseExtractor from './base.extractor.js';

const log = createLogger('ScraperExtractor');

export default class ScraperExtractor extends BaseExtractor {
  constructor(options = {}) {
    super('ScraperExtractor', options);
    /** @type {import('puppeteer').Browser|null} */
    this.browser = null;
  }

  /**
   * Scrape data from a web page using CSS selectors.
   *
   * The pipeline YAML must define:
   * - `url`: page to scrape
   * - `waitFor`: CSS selector to wait for before scraping
   * - `selector`: CSS selector for the repeating data rows
   * - `fields`: mapping of field names to CSS selectors (relative to each row)
   *
   * @param {Object} sourceConfig - Scraper configuration from pipeline YAML
   * @param {string} sourceConfig.url - Page URL to scrape
   * @param {string} sourceConfig.waitFor - CSS selector to wait for (ensures page is loaded)
   * @param {string} sourceConfig.selector - CSS selector for each data row/item
   * @param {Object} sourceConfig.fields - Map of { fieldName: "css selector" }
   * @returns {Promise<Array<Object>>} Array of scraped records
   *
   * @example
   * await scraper._fetch({
   *   url: 'https://github.com/trending',
   *   waitFor: 'article.Box-row',
   *   selector: 'article.Box-row',
   *   fields: {
   *     name: 'h2 a',
   *     description: 'p.col-9',
   *     language: '[itemprop="programmingLanguage"]',
   *   },
   * });
   */
  async _fetch(sourceConfig) {
    const { url, waitFor, selector, fields } = sourceConfig;

    // Security: validate URL before navigating
    this.validateUrl(url);

    log.info(`Scraping: ${url}`);

    // Launch browser if not already running
    if (!this.browser) {
      this.browser = await puppeteer.launch({
        headless: 'new',
        args: [
          '--no-sandbox',                    // Required for CI environments
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',         // Prevent crashes in Docker
          '--disable-gpu',
        ],
      });
    }

    const page = await this.browser.newPage();

    try {
      // Set a realistic user agent to avoid bot detection
      await page.setUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
        'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      );

      // Navigate and wait for the target elements to appear
      await page.goto(url, { waitUntil: 'networkidle2', timeout: this.timeout });
      await page.waitForSelector(waitFor, { timeout: this.timeout });

      // Extract data from matching elements using in-page evaluation.
      // This code runs inside the browser context (not Node.js).
      const data = await page.evaluate(
        (rowSelector, fieldMap) => {
          const rows = document.querySelectorAll(rowSelector);
          return Array.from(rows).map(row => {
            const record = {};
            for (const [fieldName, fieldSelector] of Object.entries(fieldMap)) {
              const el = row.querySelector(fieldSelector);
              record[fieldName] = el ? el.textContent.trim() : null;
            }
            return record;
          });
        },
        selector,
        fields,
      );

      log.info(`Scraped ${data.length} items from ${url}`);
      return data;
    } finally {
      // Always close the page to free memory, even on error
      await page.close();
    }
  }

  /**
   * Close the browser instance and release system resources.
   * Called automatically by the pipeline after extraction completes.
   */
  async cleanup() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      log.debug('Browser closed');
    }
  }
}
