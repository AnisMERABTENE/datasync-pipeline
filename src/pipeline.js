/**
 * @fileoverview Main ETL pipeline orchestrator.
 *
 * Reads a YAML pipeline definition and executes the full
 * Extract → Transform → Load workflow. Each step is decoupled
 * through the Strategy pattern: extractors, transformers, and
 * loaders are resolved dynamically from the pipeline config.
 *
 * Can be run standalone via CLI:
 *   node src/pipeline.js --pipeline pipelines/hackernews-top.yml
 *
 * @module pipeline
 */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import YAML from 'yaml';
import { createLogger } from './logger.js';
import config from './config.js';

// Extractors
import ApiExtractor from './extractors/api.extractor.js';
import ScraperExtractor from './extractors/scraper.extractor.js';
import RSSExtractor from './extractors/rss.extractor.js';

// Transformers
import Cleaner from './transformers/cleaner.js';
import Normalizer from './transformers/normalizer.js';
import Validator from './transformers/validator.js';

// Loaders
import MongoDBLoader from './loaders/mongodb.loader.js';
import JsonLoader from './loaders/json.loader.js';

const log = createLogger('Pipeline');

/**
 * Registry of available components.
 * The pipeline YAML references these by name (e.g., type: "api").
 */
const EXTRACTORS = {
  api: ApiExtractor,
  scraper: ScraperExtractor,
  rss: RSSExtractor,
};

const TRANSFORMERS = {
  clean: Cleaner,
  normalize: Normalizer,
  validate: Validator,
};

const LOADERS = {
  mongodb: MongoDBLoader,
  json: JsonLoader,
};

/**
 * Execute a single ETL pipeline from a YAML definition.
 *
 * Flow:
 * 1. Parse the YAML config
 * 2. Create extractor instance and fetch raw data
 * 3. Run records through each transformer in sequence
 * 4. Load transformed records into the target storage
 * 5. Clean up all resources (browser instances, DB connections)
 *
 * @param {string} pipelinePath - Path to the YAML pipeline file
 * @returns {Promise<Object>} Execution summary with stats
 */
export async function runPipeline(pipelinePath) {
  const absolutePath = resolve(process.cwd(), pipelinePath);
  const raw = await readFile(absolutePath, 'utf-8');
  const pipelineConfig = YAML.parse(raw);

  const { name, extract, transform = [], load } = pipelineConfig;
  log.info(`=== Starting pipeline: ${name} ===`);

  const startTime = Date.now();
  const extractorInstance = createExtractor(extract);
  const loaderInstances = [];

  try {
    // ── EXTRACT ──────────────────────────────────────────
    const records = await extractorInstance.extract(extract);
    log.info(`Extracted ${records.length} records`);

    if (records.length === 0) {
      log.warn('No records extracted — skipping transform and load');
      return { name, extracted: 0, transformed: 0, loaded: 0 };
    }

    // ── TRANSFORM ────────────────────────────────────────
    // Transformers run in sequence — each receives the output of the previous
    let transformed = records;
    for (const step of transform) {
      const transformer = createTransformer(step);
      transformed = await transformer.transform(transformed, step.options || {});
    }
    log.info(`${transformed.length} records after transformation`);

    // ── LOAD ─────────────────────────────────────────────
    // Support multiple targets (e.g., MongoDB + JSON backup)
    const targets = Array.isArray(load) ? load : [load];
    const loadResults = [];

    for (const target of targets) {
      const loader = createLoader(target);
      loaderInstances.push(loader);
      const result = await loader.load(transformed, target);
      loadResults.push(result);
    }

    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    log.info(`=== Pipeline "${name}" completed in ${duration}s ===`);

    return {
      name,
      extracted: records.length,
      transformed: transformed.length,
      loadResults,
      duration: `${duration}s`,
    };
  } finally {
    // Always clean up, even if an error occurred mid-pipeline
    await extractorInstance.cleanup?.();
    for (const loader of loaderInstances) {
      await loader.cleanup?.();
    }
  }
}

/**
 * Create an extractor instance from the YAML extract config.
 *
 * @param {Object} extractConfig - Extract section of the pipeline YAML
 * @returns {import('./extractors/base.extractor.js').default} Extractor instance
 */
function createExtractor(extractConfig) {
  const { type } = extractConfig;
  const ExtractorClass = EXTRACTORS[type];

  if (!ExtractorClass) {
    throw new Error(
      `Unknown extractor type: "${type}". Available: ${Object.keys(EXTRACTORS).join(', ')}`,
    );
  }

  return new ExtractorClass();
}

/**
 * Create a transformer instance from a transform step config.
 *
 * @param {Object} step - A single transform step from the YAML
 * @returns {import('./transformers/base.transformer.js').default} Transformer instance
 */
function createTransformer(step) {
  const { type } = step;
  const TransformerClass = TRANSFORMERS[type];

  if (!TransformerClass) {
    throw new Error(
      `Unknown transformer type: "${type}". Available: ${Object.keys(TRANSFORMERS).join(', ')}`,
    );
  }

  return new TransformerClass();
}

/**
 * Create a loader instance from the YAML load config.
 *
 * @param {Object} loadConfig - Load target configuration
 * @returns {import('./loaders/base.loader.js').default} Loader instance
 */
function createLoader(loadConfig) {
  const { type } = loadConfig;
  const LoaderClass = LOADERS[type];

  if (!LoaderClass) {
    throw new Error(
      `Unknown loader type: "${type}". Available: ${Object.keys(LOADERS).join(', ')}`,
    );
  }

  return new LoaderClass();
}

// ── CLI Entry Point ──────────────────────────────────────
// Allows running a pipeline directly: node src/pipeline.js --pipeline <path>
const args = process.argv.slice(2);
const pipelineArgIndex = args.indexOf('--pipeline');

if (pipelineArgIndex !== -1 && args[pipelineArgIndex + 1]) {
  const pipelinePath = args[pipelineArgIndex + 1];

  runPipeline(pipelinePath)
    .then(result => {
      log.info('Pipeline result:', result);
      process.exit(0);
    })
    .catch(err => {
      log.error(`Pipeline failed: ${err.message}`);
      process.exit(1);
    });
}
