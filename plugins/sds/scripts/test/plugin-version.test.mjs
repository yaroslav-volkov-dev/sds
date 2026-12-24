import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { readPluginVersion } from '../lib/plugin-version.mjs';
import { createSandbox, runSds, SCRIPT_PATH } from './helpers.mjs';

const REPO_ROOT = path.join(path.dirname(SCRIPT_PATH), '..', '..', '..');
const SEMVER = /^\d+\.\d+\.\d+$/u;
const RELEASE_HEADING = /^## (?<version>\d+\.\d+\.\d+)\b/mu;

describe('the plugin version', () => {
  test('plugin.json holds a semantic version, the top entry of CHANGELOG.md is that version', () => {
    const version = readPluginVersion(SCRIPT_PATH);
    assert.match(version ?? '', SEMVER);
    const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
    assert.equal(RELEASE_HEADING.exec(changelog)?.groups?.version, version, 'raise the version and add its CHANGELOG.md section together');
  });

  test('the marketplace entry sets no version of its own: plugin.json is the only one', () => {
    const marketplace = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
    marketplace.plugins.forEach((/** @type {Record<string, unknown>} */ entry) => assert.equal(entry.version, undefined));
  });

  test('status shows the version', () => {
    const sandbox = createSandbox();
    try {
      const status = runSds({ sandbox, args: ['status'] });
      assert.match(status.stdout, new RegExp(`^Plugin: sds ${(readPluginVersion(SCRIPT_PATH) ?? '').replaceAll('.', '\\.')} `, 'u'));
      assert.equal(JSON.parse(runSds({ sandbox, args: ['status', '--json'] }).stdout).plugin.version, readPluginVersion(SCRIPT_PATH));
    } finally {
      sandbox.dispose();
    }
  });
});
