// Crossly Marketplace Comparison Report: the Apify entry point. All logic is in run.js, which is tested without Apify.
import { Actor, log } from 'apify';
import { run } from './run.js';
import { runActor } from './shared/runtime.js';

await runActor({ Actor, log, name: 'crossly-marketplace-comparison-report', run });
