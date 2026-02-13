/**
 * @fileoverview Local cron scheduler for running pipelines on a schedule.
 *
 * Reads all YAML pipeline definitions from the `pipelines/` directory
 * and schedules them according to their `schedule` field (cron syntax).
 * Falls back to a default 6-hour interval if no schedule is specified.
 *
 * Usage:
 *   node src/scheduler.js
 *
 * This is the local alternative to GitHub Actions for environments
 * that need always-on scheduling (e.g., a VPS or local dev machine).
 *
 * @module scheduler
 */

import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import cron from 'node-cron';
import YAML from 'yaml';
import { createLogger } from './logger.js';
import { runPipeline } from './pipeline.js';

const log = createLogger('Scheduler');

/** Default schedule: every 6 hours */
const DEFAULT_CRON = '0 */6 * * *';

/**
 * Discover all YAML pipeline files in the pipelines directory.
 *
 * @param {string} dir - Path to the pipelines directory
 * @returns {Promise<Array<{path: string, config: Object}>>} Pipeline definitions
 */
async function discoverPipelines(dir) {
  const pipelinesDir = resolve(process.cwd(), dir);
  const files = await readdir(pipelinesDir);

  const pipelines = [];
  for (const file of files) {
    if (!file.endsWith('.yml') && !file.endsWith('.yaml')) continue;

    const filePath = join(pipelinesDir, file);
    const raw = await readFile(filePath, 'utf-8');
    const config = YAML.parse(raw);

    pipelines.push({ path: filePath, config });
  }

  return pipelines;
}

/**
 * Run a pipeline with error isolation.
 *
 * Each pipeline runs independently — a failure in one does not
 * affect others. Errors are logged but not propagated.
 *
 * @param {string} pipelinePath - Path to the YAML file
 * @param {string} name - Pipeline name for logging
 */
async function safeRun(pipelinePath, name) {
  try {
    log.info(`[Scheduled] Running pipeline: ${name}`);
    const result = await runPipeline(pipelinePath);
    log.info(`[Scheduled] Pipeline "${name}" completed:`, result);
  } catch (err) {
    // Log the error but don't crash — other pipelines should still run
    log.error(`[Scheduled] Pipeline "${name}" failed: ${err.message}`);
  }
}

/**
 * Start the scheduler.
 *
 * Discovers all pipelines, validates their cron expressions,
 * and registers them with node-cron.
 */
async function start() {
  log.info('DataSync Scheduler starting...');

  const pipelines = await discoverPipelines('pipelines');

  if (pipelines.length === 0) {
    log.warn('No pipeline files found in pipelines/ directory');
    return;
  }

  for (const { path: pipelinePath, config: pipelineConfig } of pipelines) {
    const { name, schedule } = pipelineConfig;
    const cronExpr = schedule || DEFAULT_CRON;

    if (!cron.validate(cronExpr)) {
      log.error(`Invalid cron expression "${cronExpr}" for pipeline "${name}" — skipping`);
      continue;
    }

    // Schedule the pipeline
    cron.schedule(cronExpr, () => safeRun(pipelinePath, name));
    log.info(`Scheduled "${name}" with cron: ${cronExpr}`);
  }

  // Run all pipelines once immediately on startup
  log.info('Running all pipelines on startup...');
  for (const { path: pipelinePath, config: pipelineConfig } of pipelines) {
    await safeRun(pipelinePath, pipelineConfig.name);
  }

  log.info('Scheduler is running. Press Ctrl+C to stop.');
}

start().catch(err => {
  log.error(`Scheduler failed to start: ${err.message}`);
  process.exit(1);
});
