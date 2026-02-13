/**
 * @fileoverview RSS/Atom feed extractor.
 *
 * Fetches and parses RSS 2.0 and Atom feeds using native XML parsing.
 * No external XML library needed — uses regex-based lightweight parsing
 * optimized for standard feed formats.
 *
 * @module extractors/rss
 */

import { createLogger } from '../logger.js';
import BaseExtractor from './base.extractor.js';

const log = createLogger('RSSExtractor');

export default class RssExtractor extends BaseExtractor {
  constructor(options = {}) {
    super('RSSExtractor', options);
  }

  /**
   * Fetch and parse an RSS/Atom feed.
   *
   * @param {Object} sourceConfig - RSS configuration from pipeline YAML
   * @param {string} sourceConfig.url - Feed URL
   * @param {number} [sourceConfig.limit=50] - Max items to extract
   * @returns {Promise<Array<Object>>} Parsed feed items
   */
  async _fetch(sourceConfig) {
    const { url, limit = 50 } = sourceConfig;

    this.validateUrl(url);
    log.info(`Fetching RSS feed: ${url}`);

    const response = await fetch(url, {
      headers: { 'Accept': 'application/rss+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      throw new Error(`Feed returned ${response.status} for ${url}`);
    }

    const xml = await response.text();

    // Detect feed type and parse accordingly
    const isAtom = xml.includes('<feed') && xml.includes('xmlns="http://www.w3.org/2005/Atom"');
    const items = isAtom ? this._parseAtom(xml) : this._parseRss(xml);

    log.info(`Parsed ${items.length} items from feed`);
    return items.slice(0, limit);
  }

  /**
   * Parse RSS 2.0 feed XML into structured items.
   *
   * Extracts <item> elements and maps common RSS fields:
   * title, link, description, pubDate, guid.
   *
   * @param {string} xml - Raw RSS XML string
   * @returns {Array<Object>} Parsed feed items
   */
  _parseRss(xml) {
    const items = [];
    // Match each <item>...</item> block in the feed
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match;

    while ((match = itemRegex.exec(xml)) !== null) {
      const block = match[1];
      items.push({
        title: this._extractTag(block, 'title'),
        link: this._extractTag(block, 'link'),
        description: this._stripHtml(this._extractTag(block, 'description') || ''),
        pubDate: this._extractTag(block, 'pubDate'),
        guid: this._extractTag(block, 'guid'),
      });
    }

    return items;
  }

  /**
   * Parse Atom feed XML into structured items.
   *
   * @param {string} xml - Raw Atom XML string
   * @returns {Array<Object>} Parsed feed entries
   */
  _parseAtom(xml) {
    const items = [];
    const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
    let match;

    while ((match = entryRegex.exec(xml)) !== null) {
      const block = match[1];
      // Atom uses <link href="..."/> (self-closing) instead of <link>...</link>
      const linkMatch = block.match(/<link[^>]*href="([^"]*)"[^>]*\/?>/) ;
      items.push({
        title: this._extractTag(block, 'title'),
        link: linkMatch ? linkMatch[1] : null,
        description: this._stripHtml(this._extractTag(block, 'summary') || this._extractTag(block, 'content') || ''),
        pubDate: this._extractTag(block, 'updated') || this._extractTag(block, 'published'),
        guid: this._extractTag(block, 'id'),
      });
    }

    return items;
  }

  /**
   * Extract the text content of an XML tag.
   *
   * @param {string} xml - XML fragment to search
   * @param {string} tag - Tag name to extract
   * @returns {string|null} Text content or null if not found
   */
  _extractTag(xml, tag) {
    // Handle CDATA sections: <tag><![CDATA[content]]></tag>
    const cdataRegex = new RegExp(`<${tag}[^>]*>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>`, 'i');
    const cdataMatch = xml.match(cdataRegex);
    if (cdataMatch) return cdataMatch[1].trim();

    // Standard tag: <tag>content</tag>
    const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
    const match = xml.match(regex);
    return match ? match[1].trim() : null;
  }

  /**
   * Strip HTML tags from a string to get plain text.
   *
   * @param {string} html - String potentially containing HTML
   * @returns {string} Plain text content
   */
  _stripHtml(html) {
    return html
      .replace(/<[^>]*>/g, '')           // Remove HTML tags
      .replace(/&amp;/g, '&')            // Decode common entities
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')             // Collapse whitespace
      .trim();
  }
}
