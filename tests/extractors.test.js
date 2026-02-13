/**
 * @fileoverview Unit tests for data extractors.
 *
 * Tests URL validation, retry logic, batch modes, and data normalization.
 * Uses Node.js built-in test runner (node --test).
 */

import { describe, it, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import ApiExtractor from '../src/extractors/api.extractor.js';
import BaseExtractor from '../src/extractors/base.extractor.js';

describe('BaseExtractor', () => {
  it('should reject javascript: URLs', () => {
    const extractor = new BaseExtractor('Test');
    assert.throws(
      () => extractor.validateUrl('javascript:alert(1)'),
      /Blocked unsafe URL scheme/,
    );
  });

  it('should reject file: URLs', () => {
    const extractor = new BaseExtractor('Test');
    assert.throws(
      () => extractor.validateUrl('file:///etc/passwd'),
      /Blocked unsafe URL scheme/,
    );
  });

  it('should reject data: URLs', () => {
    const extractor = new BaseExtractor('Test');
    assert.throws(
      () => extractor.validateUrl('data:text/html,<script>alert(1)</script>'),
      /Blocked unsafe URL scheme/,
    );
  });

  it('should allow https URLs', () => {
    const extractor = new BaseExtractor('Test');
    assert.doesNotThrow(() => extractor.validateUrl('https://api.example.com/data'));
  });

  it('should allow http URLs', () => {
    const extractor = new BaseExtractor('Test');
    assert.doesNotThrow(() => extractor.validateUrl('http://localhost:3000/api'));
  });

  it('should reject invalid URL format', () => {
    const extractor = new BaseExtractor('Test');
    assert.throws(
      () => extractor.validateUrl('not-a-url'),
      /Invalid URL format/,
    );
  });

  it('should throw if _fetch is not implemented', async () => {
    const extractor = new BaseExtractor('Test');
    await assert.rejects(
      () => extractor._fetch({}),
      /must be implemented by subclass/,
    );
  });

  it('should retry on failure with exponential backoff', async () => {
    const extractor = new BaseExtractor('Test');
    let attempts = 0;

    // Override _fetch to fail twice then succeed
    extractor._fetch = async () => {
      attempts++;
      if (attempts < 3) throw new Error('Temporary failure');
      return [{ id: 1 }];
    };
    // Speed up backoff for tests
    extractor._sleep = async () => {};

    const result = await extractor.extract({});
    assert.equal(attempts, 3);
    assert.deepEqual(result, [{ id: 1 }]);
  });

  it('should throw after all retries are exhausted', async () => {
    const extractor = new BaseExtractor('Test');
    extractor.maxRetries = 2;
    extractor._fetch = async () => { throw new Error('Always fails'); };
    extractor._sleep = async () => {};

    await assert.rejects(
      () => extractor.extract({}),
      /All 2 extraction attempts failed/,
    );
  });
});

describe('ApiExtractor', () => {
  it('should normalize HackerNews items correctly', () => {
    const extractor = new ApiExtractor();
    const raw = {
      id: 12345,
      title: 'Show HN: My Project',
      url: 'https://example.com',
      score: 150,
      by: 'testuser',
      time: 1700000000,
      descendants: 42,
    };

    const normalized = extractor._normalizeHNItem(raw);

    assert.equal(normalized.id, 12345);
    assert.equal(normalized.title, 'Show HN: My Project');
    assert.equal(normalized.author, 'testuser');
    assert.equal(normalized.comments, 42);
    assert.equal(normalized.time, 1700000000);
  });

  it('should handle missing HN fields gracefully', () => {
    const extractor = new ApiExtractor();
    const raw = { id: 1 }; // Minimal item

    const normalized = extractor._normalizeHNItem(raw);

    assert.equal(normalized.title, '');
    assert.equal(normalized.url, '');
    assert.equal(normalized.score, 0);
    assert.equal(normalized.author, 'unknown');
    assert.equal(normalized.comments, 0);
  });

  it('should normalize weather data correctly', () => {
    const extractor = new ApiExtractor();
    const raw = {
      name: 'Paris',
      sys: { country: 'FR' },
      main: { temp: 20.5, feels_like: 19.8, humidity: 65 },
      weather: [{ description: 'clear sky' }],
      wind: { speed: 3.2 },
    };

    const normalized = extractor._normalizeWeatherData(raw, 'Paris');

    assert.equal(normalized.city, 'Paris');
    assert.equal(normalized.country, 'FR');
    assert.equal(normalized.temp, 20.5);
    assert.equal(normalized.humidity, 65);
    assert.equal(normalized.description, 'clear sky');
    assert.equal(normalized.wind_speed, 3.2);
  });

  it('should handle missing weather fields', () => {
    const extractor = new ApiExtractor();
    const raw = { name: 'Unknown City' };

    const normalized = extractor._normalizeWeatherData(raw, 'Test');

    assert.equal(normalized.city, 'Unknown City');
    assert.equal(normalized.country, '');
    assert.equal(normalized.description, '');
  });

  it('should resolve environment variable references in params', () => {
    const extractor = new ApiExtractor();
    process.env.TEST_API_KEY = 'secret123';

    const resolved = extractor._resolveEnvParams({
      appid: '${TEST_API_KEY}',
      units: 'metric',
    });

    assert.equal(resolved.appid, 'secret123');
    assert.equal(resolved.units, 'metric');

    delete process.env.TEST_API_KEY;
  });

  it('should extract nested values using dot notation', () => {
    const extractor = new ApiExtractor();
    const obj = { data: { items: [1, 2, 3] } };

    assert.deepEqual(extractor._getNestedValue(obj, 'data.items'), [1, 2, 3]);
    assert.equal(extractor._getNestedValue(obj, 'data.missing'), undefined);
    assert.deepEqual(extractor._getNestedValue(obj, ''), obj);
  });
});
