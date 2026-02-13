/**
 * @fileoverview Integration tests for the ETL pipeline orchestrator.
 *
 * Tests the full Extract → Transform → Load flow using
 * a test pipeline YAML that loads to JSON (no MongoDB needed).
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, rm, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { runPipeline } from '../src/pipeline.js';

const TEST_DIR = join(process.cwd(), 'tests', 'fixtures');
const TEST_OUTPUT = 'data/test/pipeline-output.json';

describe('Pipeline Orchestrator', () => {
  afterEach(async () => {
    // Clean up test fixtures and output
    try {
      await rm(TEST_DIR, { recursive: true, force: true });
      await rm(join(process.cwd(), 'data', 'test'), { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  it('should execute a complete pipeline from YAML config', async () => {
    // Create a test pipeline that uses the HN API with just 2 items
    const pipelineYaml = `
name: Test Pipeline
extract:
  type: api
  url: "https://hacker-news.firebaseio.com/v0/topstories.json"
  batch: true
  maxItems: 2
  itemUrl: "https://hacker-news.firebaseio.com/v0/item/{id}.json"
  timeout: 15000

transform:
  - type: clean
    options:
      requiredFields:
        - title

  - type: normalize
    options:
      fields:
        time: date
        score: number
      addTimestamp: true
      addSource: "test"

load:
  - type: json
    filePath: "${TEST_OUTPUT}"
`;

    await mkdir(TEST_DIR, { recursive: true });
    const yamlPath = join(TEST_DIR, 'test-pipeline.yml');
    await writeFile(yamlPath, pipelineYaml, 'utf-8');

    const result = await runPipeline(yamlPath);

    // Verify the pipeline ran successfully
    assert.equal(result.name, 'Test Pipeline');
    assert.ok(result.extracted > 0, 'Should extract at least 1 record');
    assert.ok(result.transformed > 0, 'Should have at least 1 transformed record');
    assert.ok(result.duration, 'Should report duration');

    // Verify the JSON output file was created
    const output = JSON.parse(
      await readFile(join(process.cwd(), TEST_OUTPUT), 'utf-8'),
    );
    assert.ok(output.records.length > 0, 'Output file should contain records');
    assert.ok(output.records[0].synced_at, 'Records should have synced_at timestamp');
    assert.equal(output.records[0].source, 'test');
  });

  it('should handle pipeline with no records gracefully', async () => {
    // Create a pipeline that fetches from a URL returning empty data
    const pipelineYaml = `
name: Empty Pipeline
extract:
  type: api
  url: "https://hacker-news.firebaseio.com/v0/topstories.json"
  batch: true
  maxItems: 0
  itemUrl: "https://hacker-news.firebaseio.com/v0/item/{id}.json"

transform: []

load:
  - type: json
    filePath: "${TEST_OUTPUT}"
`;

    await mkdir(TEST_DIR, { recursive: true });
    const yamlPath = join(TEST_DIR, 'empty-pipeline.yml');
    await writeFile(yamlPath, pipelineYaml, 'utf-8');

    const result = await runPipeline(yamlPath);

    assert.equal(result.name, 'Empty Pipeline');
    assert.equal(result.extracted, 0);
  });

  it('should reject pipeline with unknown extractor type', async () => {
    const pipelineYaml = `
name: Bad Pipeline
extract:
  type: nonexistent
  url: "https://example.com"

transform: []

load:
  - type: json
    filePath: "${TEST_OUTPUT}"
`;

    await mkdir(TEST_DIR, { recursive: true });
    const yamlPath = join(TEST_DIR, 'bad-pipeline.yml');
    await writeFile(yamlPath, pipelineYaml, 'utf-8');

    await assert.rejects(
      () => runPipeline(yamlPath),
      /Unknown extractor type/,
    );
  });
});
