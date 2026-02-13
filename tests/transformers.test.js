/**
 * @fileoverview Unit tests for data transformers.
 *
 * Tests cleaning, normalization, and validation logic
 * with various edge cases and data formats.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Cleaner from '../src/transformers/cleaner.js';
import Normalizer from '../src/transformers/normalizer.js';
import Validator from '../src/transformers/validator.js';

describe('Cleaner', () => {
  const cleaner = new Cleaner();

  it('should trim whitespace from string values', async () => {
    const records = [{ name: '  hello world  ', count: 42 }];
    const result = await cleaner.transform(records);

    assert.equal(result[0].name, 'hello world');
    assert.equal(result[0].count, 42);
  });

  it('should collapse multiple spaces and newlines', async () => {
    const records = [{ desc: 'line1\n\n  line2   line3' }];
    const result = await cleaner.transform(records);

    assert.equal(result[0].desc, 'line1 line2 line3');
  });

  it('should remove records where all fields are empty', async () => {
    const records = [
      { a: '', b: null, c: undefined },  // Should be removed
      { a: 'valid', b: null },            // Should be kept
    ];
    const result = await cleaner.transform(records);

    assert.equal(result.length, 1);
    assert.equal(result[0].a, 'valid');
  });

  it('should deduplicate by key', async () => {
    const records = [
      { id: 1, name: 'first' },
      { id: 2, name: 'second' },
      { id: 1, name: 'duplicate' },
    ];
    const result = await cleaner.transform(records, { dedupKey: 'id' });

    assert.equal(result.length, 2);
    assert.equal(result[0].name, 'first'); // Keeps first occurrence
  });

  it('should keep records without the dedup key', async () => {
    const records = [
      { id: 1, name: 'has id' },
      { name: 'no id' },  // Should be kept (no dedup key)
    ];
    const result = await cleaner.transform(records, { dedupKey: 'id' });

    assert.equal(result.length, 2);
  });

  it('should filter records missing required fields', async () => {
    const records = [
      { title: 'Valid', score: 100 },
      { title: '', score: 50 },       // Missing title (empty string)
      { score: 75 },                  // Missing title (undefined)
    ];
    const result = await cleaner.transform(records, {
      requiredFields: ['title'],
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].title, 'Valid');
  });
});

describe('Normalizer', () => {
  const normalizer = new Normalizer();

  it('should parse abbreviated numbers (k, M, B)', async () => {
    const records = [
      { stars: '1.2k', forks: '3.5M', views: '2B' },
    ];
    const result = await normalizer.transform(records, {
      fields: { stars: 'number', forks: 'number', views: 'number' },
    });

    assert.equal(result[0].stars, 1200);
    assert.equal(result[0].forks, 3500000);
    assert.equal(result[0].views, 2000000000);
  });

  it('should parse numbers with comma separators', async () => {
    const records = [{ value: '1,234,567' }];
    const result = await normalizer.transform(records, {
      fields: { value: 'number' },
    });

    assert.equal(result[0].value, 1234567);
  });

  it('should return 0 for non-parseable strings', async () => {
    const records = [{ value: 'not-a-number' }];
    const result = await normalizer.transform(records, {
      fields: { value: 'number' },
    });

    assert.equal(result[0].value, 0);
  });

  it('should keep numbers as-is', async () => {
    const records = [{ count: 42 }];
    const result = await normalizer.transform(records, {
      fields: { count: 'number' },
    });

    assert.equal(result[0].count, 42);
  });

  it('should parse Unix timestamps (seconds) to ISO dates', async () => {
    const records = [{ time: 1700000000 }];
    const result = await normalizer.transform(records, {
      fields: { time: 'date' },
    });

    // Unix 1700000000 = 2023-11-14T22:13:20.000Z
    assert.ok(result[0].time.startsWith('2023-11-14'));
  });

  it('should parse date strings to ISO format', async () => {
    const records = [{ created: '2024-01-15' }];
    const result = await normalizer.transform(records, {
      fields: { created: 'date' },
    });

    assert.ok(result[0].created.startsWith('2024-01-15'));
  });

  it('should convert Kelvin to Celsius', async () => {
    const records = [{ temp: 300 }]; // 300K = 26.85°C
    const result = await normalizer.transform(records, {
      fields: { temp: 'kelvinToCelsius' },
    });

    assert.equal(result[0].temp, 26.9); // Rounded to 1 decimal
  });

  it('should convert text to lowercase', async () => {
    const records = [{ lang: 'JavaScript' }];
    const result = await normalizer.transform(records, {
      fields: { lang: 'lowercase' },
    });

    assert.equal(result[0].lang, 'javascript');
  });

  it('should convert text to uppercase', async () => {
    const records = [{ code: 'fr' }];
    const result = await normalizer.transform(records, {
      fields: { code: 'uppercase' },
    });

    assert.equal(result[0].code, 'FR');
  });

  it('should add synced_at timestamp', async () => {
    const records = [{ id: 1 }];
    const result = await normalizer.transform(records, {
      addTimestamp: true,
    });

    assert.ok(result[0].synced_at);
    // Should be a valid ISO date
    assert.ok(!isNaN(new Date(result[0].synced_at).getTime()));
  });

  it('should add source field', async () => {
    const records = [{ id: 1 }];
    const result = await normalizer.transform(records, {
      addSource: 'hackernews',
    });

    assert.equal(result[0].source, 'hackernews');
  });

  it('should skip null/undefined fields', async () => {
    const records = [{ value: null }];
    const result = await normalizer.transform(records, {
      fields: { value: 'number' },
    });

    assert.equal(result[0].value, null);
  });
});

describe('Validator', () => {
  const validator = new Validator();

  it('should pass valid GitHub trending records', async () => {
    const records = [{
      name: 'cool-repo',
      stars: 1200,
      description: 'A cool project',
      language: 'JavaScript',
    }];

    const result = await validator.transform(records, { schema: 'githubTrending' });
    assert.equal(result.length, 1);
  });

  it('should reject GitHub records without required fields', async () => {
    const records = [
      { name: 'valid-repo', stars: 100 },  // Valid
      { description: 'no name or stars' },  // Missing name AND stars
    ];

    const result = await validator.transform(records, { schema: 'githubTrending' });
    assert.equal(result.length, 1);
    assert.equal(result[0].name, 'valid-repo');
  });

  it('should pass valid HackerNews records', async () => {
    const records = [{
      id: 12345,
      title: 'Show HN: Cool Thing',
      score: 150,
      author: 'testuser',
    }];

    const result = await validator.transform(records, { schema: 'hackerNews' });
    assert.equal(result.length, 1);
  });

  it('should reject HN records with negative score', async () => {
    const records = [{
      id: 1, title: 'Test', score: -5, author: 'user',
    }];

    const result = await validator.transform(records, { schema: 'hackerNews' });
    assert.equal(result.length, 0);
  });

  it('should pass valid weather records', async () => {
    const records = [{
      city: 'Paris',
      country: 'FR',
      temp: 20.5,
      feels_like: 19.8,
      humidity: 65,
      description: 'clear sky',
      wind_speed: 3.2,
    }];

    const result = await validator.transform(records, { schema: 'weather' });
    assert.equal(result.length, 1);
  });

  it('should reject weather records with humidity > 100', async () => {
    const records = [{
      city: 'Test', country: 'XX', temp: 20,
      feels_like: 20, humidity: 150, description: 'test', wind_speed: 0,
    }];

    const result = await validator.transform(records, { schema: 'weather' });
    assert.equal(result.length, 0);
  });

  it('should skip validation if no schema is specified', async () => {
    const records = [{ anything: 'goes' }];
    const result = await validator.transform(records);
    assert.equal(result.length, 1);
  });

  it('should skip validation for unknown schema name', async () => {
    const records = [{ anything: 'goes' }];
    const result = await validator.transform(records, { schema: 'nonexistent' });
    assert.equal(result.length, 1);
  });

  it('should list available schemas', () => {
    const schemas = Validator.getAvailableSchemas();
    assert.ok(schemas.includes('githubTrending'));
    assert.ok(schemas.includes('hackerNews'));
    assert.ok(schemas.includes('weather'));
  });
});
