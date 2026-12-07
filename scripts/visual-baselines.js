#!/usr/bin/env node
/**
 * scripts/visual-baselines.js
 *
 * Reviewed baseline management. Nothing in here starts a test, and no baseline is ever
 * written by a run: you list what a run produced, review it, then seed it explicitly.
 *
 *   node scripts/visual-baselines.js list [--session <id>] [--status MISMATCH|UNBASELINED]
 *   node scripts/visual-baselines.js seed --session <id> [--spec <spec file>] [--block <text>]
 *                                             [--include-mismatch]
 *
 * `seed` copies only the selected UNBASELINED captures (and, with --include-mismatch, the
 * reviewed mismatches) into visual-baselines/. It refuses to seed a block whose functional
 * status is FAIL: a failed flow is not evidence of how the page should look.
 */

const fs = require('fs');
const path = require('path');
const store = require('../server/services/sessionStore');
const { BASELINE_ROOT } = require('../server/services/visualBaselineService');

const args = process.argv.slice(2);
const command = (args[0] || 'list').toLowerCase();

function flag(name) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return '';
  const next = args[index + 1];
  return next && !next.startsWith('--') ? next : 'true';
}

function executions() {
  const sessionFilter = flag('session');
  const sessions = store.getAllSessions().filter((s) => !sessionFilter || s.id === sessionFilter);
  const out = [];
  for (const session of sessions) {
    for (const exec of store.getExecutionsForSession(session.id) || []) out.push(exec);
  }
  return out;
}

function blockItems(exec) {
  const rows = [];
  for (const block of Array.isArray(exec.testBlocks) ? exec.testBlocks : []) {
    const items = block && block.visual && Array.isArray(block.visual.items) ? block.visual.items : [];
    for (const item of items) rows.push({ exec, block, item });
  }
  return rows;
}

function list() {
  const statusFilter = String(flag('status') || '').toUpperCase();
  let shown = 0;
  for (const exec of executions()) {
    const rows = blockItems(exec).filter((r) => !statusFilter || r.item.status === statusFilter);
    if (!rows.length) continue;
    console.log(`\n${exec.testScript}  ·  ${exec.id}  ·  ${exec.status}`);
    for (const { block, item } of rows) {
      const pct = item.ratio ? `${(item.ratio * 100).toFixed(2)}%` : '—';
      console.log(`  [${item.status}] ${item.slot}`);
      console.log(`      block   : ${block.title}`);
      console.log(`      changed : ${item.changedPixels || 0}/${item.totalPixels || 0} px (${pct})`);
      console.log(`      actual  : ${item.actualUrl}`);
      console.log(`      baseline: ${item.baselineRel}${fs.existsSync(path.join(BASELINE_ROOT, item.baselineRel)) ? '' : ' (missing)'}`);
      if (item.reason) console.log(`      reason  : ${item.reason}`);
    }
    shown += rows.length;
  }
  if (!shown) console.log('No visual verdicts found. Run a suite first (comparison happens after the run).');
}

function seed() {
  const session = flag('session');
  if (!session) {
    console.error('seed requires --session <id> (see `list` for session ids).');
    process.exit(2);
  }
  const specFilter = String(flag('spec') || '').toLowerCase();
  const blockFilter = String(flag('block') || '').toLowerCase();
  const includeMismatch = Boolean(flag('include-mismatch'));

  const wanted = new Set(includeMismatch ? ['UNBASELINED', 'MISMATCH'] : ['UNBASELINED']);
  let copied = 0;
  let skipped = 0;

  for (const exec of executions().filter((e) => e.sessionId === session)) {
    if (!Array.isArray(exec.testBlocks) || !exec.testBlocks.length) continue;
    if (specFilter && String(exec.testScript || '').toLowerCase() !== specFilter) continue;
    for (const block of exec.testBlocks) {
      if (blockFilter && !String(block.title || '').toLowerCase().includes(blockFilter)) continue;
      // A failed block is not a reference for how the page should look.
      if (String(block.status || '').toUpperCase() === 'FAIL') {
        skipped += 1;
        continue;
      }
      const items = block.visual && Array.isArray(block.visual.items) ? block.visual.items : [];
      for (const item of items) {
        if (!wanted.has(item.status)) continue;
        const source = path.join(process.cwd(), String(item.actualUrl || '').replace(/^\/+/, ''));
        if (!fs.existsSync(source)) {
          console.warn(`skip (actual missing): ${item.actualUrl}`);
          skipped += 1;
          continue;
        }
        const target = path.join(BASELINE_ROOT, item.baselineRel);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(source, target);
        copied += 1;
        console.log(`seeded [${item.status}] ${item.baselineRel}`);
      }
    }
  }

  console.log(`\n${copied} baseline(s) written, ${skipped} skipped. Review the images before committing them.`);
  if (!copied) process.exit(1);
}

if (command === 'list') list();
else if (command === 'seed') seed();
else {
  console.error(`Unknown command "${command}". Use: list | seed`);
  process.exit(2);
}
