/**
 * @fileoverview Unit tests for data loaders.
 *
 * Tests JSON file loader (writes to disk) and MongoDB loader
 * sanitization logic (in-memory, no DB connection required).
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, unlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import JsonLoader from '../src/loaders/json.loader.js';
import MongoDBLoader from '../src/loaders/mongodb.loader.js';
import BaseLoader from '../src/loaders/base.loader.js';

const TEST_OUTPUT_DIR = join(process.cwd(), 'data', 'test');

describe('BaseLoader', () => {
  it('should return early with 0 loaded if no records', async () => {
    const loader = new BaseLoader('Test');
    const result = await loader.load([], {});
    assert.deepEqual(result, { loaded: 0 });
  });

  it('should return early with 0 loaded if records is null', async () => {
    const loader = new BaseLoader('Test');
    const result = await loader.load(null, {});
    assert.deepEqual(result, { loaded: 0 });
  });

  it('should throw if _write is not implemented', async () => {
    const loader = new BaseLoader('Test');
    await assert.rejects(
      () => loader.load([{ id: 1 }], {}),
      /must be implemented by subclass/,
    );
  });
});

describe('JsonLoader', () => {
  const loader = new JsonLoader();
  const testFile = 'data/test/output.json';

  afterEach(async () => {
    // Clean up test output
    try {
      await rm(TEST_OUTPUT_DIR, { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  it('should write records to a JSON file', async () => {
    const records = [
      { id: 1, name: 'Record A' },
      { id: 2, name: 'Record B' },
    ];

    const result = await loader.load(records, { filePath: testFile });

    assert.equal(result.inserted, 2);
    assert.equal(result.filePath, testFile);

    // Verify the file contents
    const content = JSON.parse(
      await readFile(join(process.cwd(), testFile), 'utf-8'),
    );
    assert.equal(content._meta.recordCount, 2);
    assert.equal(content.records.length, 2);
    assert.equal(content.records[0].name, 'Record A');
  });

  it('should include metadata in the output', async () => {
    const records = [{ id: 1 }];
    await loader.load(records, { filePath: testFile });

    const content = JSON.parse(
      await readFile(join(process.cwd(), testFile), 'utf-8'),
    );

    assert.ok(content._meta.exportedAt);
    assert.ok(!isNaN(new Date(content._meta.exportedAt).getTime()));
    assert.equal(content._meta.recordCount, 1);
  });

  it('should create directories if they do not exist', async () => {
    const deepFile = 'data/test/nested/deep/output.json';
    const records = [{ id: 1 }];

    // Should not throw — directories are created automatically
    await loader.load(records, { filePath: deepFile });

    const content = JSON.parse(
      await readFile(join(process.cwd(), deepFile), 'utf-8'),
    );
    assert.equal(content.records.length, 1);
  });

  it('should throw if filePath is missing', async () => {
    await assert.rejects(
      () => loader.load([{ id: 1 }], {}),
      /filePath/,
    );
  });
});

describe('MongoDBLoader - Sanitization', () => {
  const loader = new MongoDBLoader();

  it('should strip $ prefix from keys to prevent operator injection', () => {
    const record = {
      $set: 'injected',
      $where: 'malicious',
      name: 'safe',
    };

    const sanitized = loader._sanitize(record);

    assert.equal(sanitized.set, 'injected');   // $ stripped
    assert.equal(sanitized.where, 'malicious'); // $ stripped
    assert.equal(sanitized.name, 'safe');       // Unchanged
  });

  it('should recursively sanitize nested objects', () => {
    const record = {
      name: 'test',
      nested: {
        $gt: 100,
        safe: 'value',
      },
    };

    const sanitized = loader._sanitize(record);

    assert.equal(sanitized.nested.gt, 100);    // $ stripped in nested
    assert.equal(sanitized.nested.safe, 'value');
  });

  it('should not modify arrays or dates', () => {
    const date = new Date();
    const record = {
      tags: ['a', 'b'],
      createdAt: date,
    };

    const sanitized = loader._sanitize(record);

    assert.deepEqual(sanitized.tags, ['a', 'b']);
    assert.equal(sanitized.createdAt, date);
  });

  it('should handle records with no dangerous keys', () => {
    const record = { id: 1, name: 'safe', count: 42 };
    const sanitized = loader._sanitize(record);

    assert.deepEqual(sanitized, record);
  });
});
