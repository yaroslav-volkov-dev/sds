import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { MAX_CONTEXT_LENGTH } from '../lib/context.mjs';
import {
  createRepo,
  createSandbox,
  firstCommitsOf,
  fullClone,
  git,
  isLinkTo,
  memoryDirFor,
  memoryTargetFor,
  normalizePath,
  projectEntry,
  readRegistry,
  runSessionStart,
  SCRIPT_PATH,
  sdsDirFor,
  shallowClone,
  spawnSessionStart,
  writeRegistry,
} from './helpers.mjs';

const COMMAND_PATH = SCRIPT_PATH.replaceAll('\\', '/');

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;

beforeEach(() => {
  sandbox = createSandbox();
});

afterEach(() => {
  sandbox.dispose();
});

/** @param {string} name */
const workPath = (name) => path.join(sandbox.workRoot, name);

describe('session-start: SDS not set up (no registry)', () => {
  test('suggests /sds:init and nothing else', () => {
    const repo = createRepo(workPath('app'));
    const result = runSessionStart(sandbox, repo);
    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /not set up on this machine/);
    assert.match(result.stdout, /\/sds:init/);
    assert.match(result.stdout, /Nothing from an older SDS setup was found/);
    assert.doesNotMatch(result.stdout, /AskUserQuestion/);
    assert.equal(fs.existsSync(path.join(sandbox.configRoot, 'sds', 'registry.json')), false);
  });

  test('mentions a v1 INDEX.md and an in-repo SDS', () => {
    const repo = createRepo(workPath('app'));
    fs.mkdirSync(path.join(repo, '.claude', 'sds', 'logbook'), { recursive: true });
    fs.mkdirSync(path.join(sandbox.configRoot, 'sds'), { recursive: true });
    fs.writeFileSync(path.join(sandbox.configRoot, 'sds', 'INDEX.md'), '| Project | SDS | Repositories |\n|---|---|---|\n');
    const result = runSessionStart(sandbox, repo);
    assert.match(result.stdout, /SDS v1 index at .*INDEX\.md/);
    assert.match(result.stdout, /SDS inside this repository at .*\.claude[\\/]sds/);
    assert.match(result.stdout, /\/sds:init/);
  });
});

describe('session-start: legacy SDS inside the repository', () => {
  test('keeps using the in-repo folder and mentions /sds:migrate', () => {
    const repo = createRepo(workPath('legacy-app'));
    fs.mkdirSync(path.join(repo, '.claude', 'sds', 'logbook'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.claude', 'sds', 'tech-debt.md'), '# Tech debt\n');
    writeRegistry(sandbox);
    const result = runSessionStart(sandbox, repo);
    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /lives inside the repository/);
    assert.ok(result.stdout.includes(path.join(repo, '.claude', 'sds')));
    assert.match(result.stdout, /Contents: logbook\/, tech-debt\.md/);
    assert.match(result.stdout, /\/sds:migrate/);
    assert.doesNotMatch(result.stdout, /AskUserQuestion/);
  });

  test('names the key the registry already knows', () => {
    const repo = createRepo(workPath('legacy-app'));
    fs.mkdirSync(path.join(repo, '.claude', 'sds'), { recursive: true });
    writeRegistry(sandbox, { projects: { 'legacy-app': projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    const result = runSessionStart(sandbox, repo);
    assert.match(result.stdout, /knows this project as "legacy-app"/);
  });
});

describe('session-start: full clone', () => {
  test('found by first commit: context, new signals recorded, memory linked', () => {
    const repo = createRepo(workPath('alpha'), { commits: 2, remote: 'git@github.com:Acme/Alpha.git' });
    writeRegistry(sandbox, { projects: { alpha: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    fs.mkdirSync(path.join(sdsDirFor(sandbox, 'alpha'), 'logbook'), { recursive: true });
    fs.writeFileSync(path.join(sdsDirFor(sandbox, 'alpha'), 'domain.md'), '# Domain\n');

    const result = runSessionStart(sandbox, repo);
    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /SDS \(Solo Dev System\) for this project: "alpha", recognised by the repository's first commit/);
    assert.ok(result.stdout.includes(sdsDirFor(sandbox, 'alpha')));
    assert.ok(result.stdout.includes(memoryTargetFor(sandbox, 'alpha')));
    assert.match(result.stdout, /Contents: domain\.md, logbook\//);
    assert.match(result.stdout, /SDS rules, always on/, 'rules/core.md is appended');
    assert.ok(result.stdout.length <= MAX_CONTEXT_LENGTH);

    const entry = readRegistry(sandbox).projects.alpha;
    assert.deepEqual(entry.remotes, ['github.com/acme/alpha']);
    assert.deepEqual(entry.paths, [normalizePath(repo)]);
    assert.ok(isLinkTo(memoryDirFor(sandbox, repo), memoryTargetFor(sandbox, 'alpha')));
  });

  test('the registry is not rewritten when nothing changed', () => {
    const repo = createRepo(workPath('alpha'));
    writeRegistry(sandbox, {
      projects: { alpha: projectEntry({ firstCommits: firstCommitsOf(repo), paths: [normalizePath(repo)] }) },
    });
    const registryPath = path.join(sandbox.configRoot, 'sds', 'registry.json');
    const before = fs.readFileSync(registryPath, 'utf8');
    runSessionStart(sandbox, repo);
    assert.equal(fs.readFileSync(registryPath, 'utf8'), before);
  });

  test('a session in a subfolder is recognised the same way', () => {
    const repo = createRepo(workPath('alpha'));
    fs.mkdirSync(path.join(repo, 'src', 'deep'), { recursive: true });
    writeRegistry(sandbox, { projects: { alpha: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    const result = runSessionStart(sandbox, path.join(repo, 'src', 'deep'));
    assert.match(result.stdout, /"alpha", recognised by the repository's first commit/);
    assert.ok(isLinkTo(memoryDirFor(sandbox, repo), memoryTargetFor(sandbox, 'alpha')));
  });

  test('a linked worktree belongs to its main repository: same project, same memory folder', () => {
    const repo = createRepo(workPath('alpha'), { commits: 2 });
    const worktree = workPath('alpha-feature');
    git(repo, 'worktree', 'add', '-q', '-b', 'feature', worktree);
    writeRegistry(sandbox, { projects: { alpha: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    const result = runSessionStart(sandbox, worktree);
    assert.match(result.stdout, /"alpha", recognised by the repository's first commit/);
    assert.deepEqual(readRegistry(sandbox).projects.alpha.paths, [normalizePath(repo)]);
    assert.ok(isLinkTo(memoryDirFor(sandbox, repo), memoryTargetFor(sandbox, 'alpha')));
  });

  test('several projects share a first commit: the path decides', () => {
    const template = createRepo(workPath('template'));
    const copy = fullClone(template, workPath('copy'));
    const sharedFirstCommits = firstCommitsOf(template);
    writeRegistry(sandbox, {
      projects: {
        first: projectEntry({ firstCommits: sharedFirstCommits, paths: [normalizePath(template)] }),
        second: projectEntry({ firstCommits: sharedFirstCommits, paths: [normalizePath(copy)] }),
      },
    });
    const result = runSessionStart(sandbox, copy);
    assert.match(result.stdout, /"second", recognised by the repository's first commit and the folder path/);
  });

  test('several projects share a first commit and the path does not decide: only they are offered', () => {
    const template = createRepo(workPath('template'));
    const copy = fullClone(template, workPath('copy'));
    const sharedFirstCommits = firstCommitsOf(template);
    const unrelated = createRepo(workPath('unrelated'));
    writeRegistry(sandbox, {
      projects: {
        first: projectEntry({ firstCommits: sharedFirstCommits, paths: ['c:/elsewhere/one'] }),
        second: projectEntry({ firstCommits: sharedFirstCommits, paths: ['c:/elsewhere/two'] }),
        other: projectEntry({ firstCommits: firstCommitsOf(unrelated) }),
      },
    });
    const result = runSessionStart(sandbox, copy);
    assert.match(result.stdout, /AskUserQuestion/);
    assert.match(result.stdout, /shared by several SDS projects \(first, second\)/);
    assert.match(result.stdout, /"first", "second" \(only these/);
    assert.doesNotMatch(result.stdout, /"other"/);
  });
});

describe('session-start: shallow clone, empty repository, rewritten history', () => {
  test('a shallow clone is found by its remote and its fake first commit is not recorded', () => {
    const source = createRepo(workPath('source'), { commits: 3 });
    const shallow = shallowClone(source, workPath('shallow'));
    assert.equal(git(shallow, 'rev-parse', '--is-shallow-repository'), 'true');
    git(shallow, 'remote', 'set-url', 'origin', 'https://github.com/Acme/Widget.git');
    writeRegistry(sandbox, {
      projects: { widget: projectEntry({ firstCommits: firstCommitsOf(source), remotes: ['github.com/acme/widget'] }) },
    });

    const result = runSessionStart(sandbox, shallow);
    assert.match(result.stdout, /"widget", recognised by the repository's remote/);
    const entry = readRegistry(sandbox).projects.widget;
    assert.deepEqual(entry.firstCommits, firstCommitsOf(source), 'the shallow boundary commit is not added');
    assert.ok(entry.paths.includes(normalizePath(shallow)));
  });

  test('an unknown shallow clone asks, giving the reason', () => {
    const source = createRepo(workPath('source'), { commits: 2 });
    const shallow = shallowClone(source, workPath('shallow'));
    writeRegistry(sandbox, { projects: { widget: projectEntry({ firstCommits: firstCommitsOf(source) }) } });
    const result = runSessionStart(sandbox, shallow);
    assert.match(result.stdout, /AskUserQuestion/);
    assert.match(result.stdout, /shallow clone/);
    assert.match(result.stdout, /"widget"/);
  });

  test('a repository with no commits is found by its remote', () => {
    const empty = createRepo(workPath('empty'), { commits: 0, remote: 'git@github.com:acme/fresh.git' });
    writeRegistry(sandbox, { projects: { fresh: projectEntry({ remotes: ['github.com/acme/fresh'] }) } });
    const result = runSessionStart(sandbox, empty);
    assert.match(result.stdout, /"fresh", recognised by the repository's remote/);
  });

  test('a repository with no commits and nothing known asks, giving the reason', () => {
    const empty = createRepo(workPath('empty'), { commits: 0 });
    writeRegistry(sandbox, { projects: { other: projectEntry({ remotes: ['github.com/acme/other'] }) } });
    const result = runSessionStart(sandbox, empty);
    assert.match(result.stdout, /has no commits yet/);
    assert.match(result.stdout, /AskUserQuestion/);
  });

  test('rewritten history is found by the remote and the new first commit is added', () => {
    const repo = createRepo(workPath('app'), { remote: 'https://github.com/acme/app.git' });
    const oldFirstCommit = 'f'.repeat(40);
    writeRegistry(sandbox, {
      projects: { app: projectEntry({ firstCommits: [oldFirstCommit], remotes: ['github.com/acme/app'] }) },
    });
    const result = runSessionStart(sandbox, repo);
    assert.match(result.stdout, /"app", recognised by the repository's remote/);
    assert.deepEqual(readRegistry(sandbox).projects.app.firstCommits, [oldFirstCommit, ...firstCommitsOf(repo)]);

    const secondResult = runSessionStart(sandbox, repo);
    assert.match(secondResult.stdout, /recognised by the repository's first commit/);
  });

  test('an unknown first commit asks with the exact commands', () => {
    const repo = createRepo(workPath('new-thing'));
    writeRegistry(sandbox, {
      projects: { alpha: projectEntry({ remotes: ['github.com/acme/alpha'] }), beta: projectEntry() },
    });
    const result = runSessionStart(sandbox, repo);
    const cwdOption = `--cwd "${repo.replaceAll('\\', '/')}"`;
    assert.match(result.stdout, /its first commit, remote and path are all unknown/);
    assert.match(result.stdout, /ask the owner ONE question with the AskUserQuestion tool/);
    assert.match(result.stdout, /"alpha", "beta"/);
    assert.match(result.stdout, /"New project"/);
    assert.match(result.stdout, /"No SDS for this project"/);
    assert.ok(result.stdout.includes(`node "${COMMAND_PATH}" link <key> ${cwdOption}`));
    assert.ok(result.stdout.includes(`node "${COMMAND_PATH}" link --new <key> ${cwdOption}`));
    assert.ok(result.stdout.includes(`node "${COMMAND_PATH}" ignore ${cwdOption}`));
  });
});

describe('session-start: folders without git and ignored folders', () => {
  test('a folder without git is found by its path', () => {
    const folder = workPath('notes');
    fs.mkdirSync(folder);
    writeRegistry(sandbox, { projects: { notes: projectEntry({ paths: [normalizePath(folder)] }) } });
    const result = runSessionStart(sandbox, folder);
    assert.match(result.stdout, /"notes", recognised by the folder path/);
    assert.ok(isLinkTo(memoryDirFor(sandbox, folder), memoryTargetFor(sandbox, 'notes')));
  });

  test('an unknown folder without git asks only if Claude sees a project in it, giving the reason', () => {
    const folder = workPath('notes');
    fs.mkdirSync(folder);
    writeRegistry(sandbox);
    const result = runSessionStart(sandbox, folder);
    assert.match(result.stdout, /not a git repository/);
    assert.match(result.stdout, /It may be no project at all .* Otherwise say nothing about SDS/);
    assert.match(result.stdout, /For a project: before any other work, ask the owner ONE question/);
    assert.match(result.stdout, /no SDS projects on this machine yet/);
    assert.doesNotMatch(result.stdout, /link <key>/);
  });

  test('an unknown git repository is asked about without looking first', () => {
    const repo = createRepo(workPath('app'));
    writeRegistry(sandbox, { projects: { alpha: projectEntry() } });
    const result = runSessionStart(sandbox, repo);
    assert.match(result.stdout, /^Before any other work, ask the owner ONE question/m);
    assert.doesNotMatch(result.stdout, /It may be no project at all/);
  });

  test('a folder without git holding worktrees of known repositories is found by them', () => {
    const api = createRepo(workPath('api'));
    const app = createRepo(workPath('app'));
    const workspace = workPath('workspace');
    fs.mkdirSync(workspace);
    git(api, 'worktree', 'add', '-q', '-b', 'task', path.join(workspace, 'api'));
    git(app, 'worktree', 'add', '-q', '-b', 'task', path.join(workspace, 'app'));
    writeRegistry(sandbox, {
      projects: { alpha: projectEntry({ firstCommits: [...firstCommitsOf(api), ...firstCommitsOf(app)] }) },
    });
    const result = runSessionStart(sandbox, workspace);
    assert.match(result.stdout, /"alpha", recognised by the repository's first commit/);
    assert.doesNotMatch(result.stdout, /AskUserQuestion/);
    assert.ok(isLinkTo(memoryDirFor(sandbox, workspace), memoryTargetFor(sandbox, 'alpha')));
  });

  test('a folder without git holding repositories of two projects offers only those two', () => {
    const workspace = workPath('workspace');
    const alphaRepo = createRepo(path.join(workspace, 'alpha'));
    const betaRepo = createRepo(path.join(workspace, 'beta'));
    writeRegistry(sandbox, {
      projects: {
        alpha: projectEntry({ firstCommits: firstCommitsOf(alphaRepo) }),
        beta: projectEntry({ firstCommits: firstCommitsOf(betaRepo) }),
        gamma: projectEntry(),
      },
    });
    const result = runSessionStart(sandbox, workspace);
    assert.match(result.stdout, /several SDS projects \(alpha, beta\)/);
  });

  test("the plugin's own repository is not offered for linking", () => {
    const repo = createRepo(workPath('sds'));
    writeRegistry(sandbox, { projects: { alpha: projectEntry() } });
    fs.mkdirSync(path.join(repo, '.claude-plugin'));
    fs.writeFileSync(path.join(repo, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'sds', plugins: [{ name: 'other' }] }));
    assert.match(runSessionStart(sandbox, repo).stdout, /not linked to an SDS project/);
    fs.writeFileSync(path.join(repo, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'sds', plugins: [{ name: 'sds', source: './plugins/sds' }] }));
    assert.equal(runSessionStart(sandbox, repo).stdout, '');
    const pluginFolder = path.join(repo, 'plugins', 'sds');
    fs.mkdirSync(path.join(pluginFolder, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(pluginFolder, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'sds' }));
    assert.equal(runSessionStart(sandbox, pluginFolder).stdout, '');
  });

  test('an ignored folder prints nothing at all', () => {
    const repo = createRepo(workPath('scratch'));
    writeRegistry(sandbox, {
      projects: { alpha: projectEntry() },
      ignored: [{ firstCommits: firstCommitsOf(repo), remotes: [], paths: [normalizePath(repo)], ignoredAt: '2026-01-01T00:00:00.000Z' }],
    });
    const result = runSessionStart(sandbox, repo);
    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout, '');
  });

  test('an ignored folder without git prints nothing at all', () => {
    const folder = workPath('downloads');
    fs.mkdirSync(folder);
    writeRegistry(sandbox, {
      ignored: [{ firstCommits: [], remotes: [], paths: [normalizePath(folder)], ignoredAt: '2026-01-01T00:00:00.000Z' }],
    });
    assert.equal(runSessionStart(sandbox, folder).stdout, '');
  });
});

describe('session-start as a child process', () => {
  test('reads the hook JSON from stdin and prints the context', () => {
    const repo = createRepo(workPath('alpha'));
    writeRegistry(sandbox, { projects: { alpha: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    const result = spawnSessionStart(sandbox, {
      session_id: 'abc',
      source: 'startup',
      cwd: repo,
      transcript_path: path.join(sandbox.configRoot, 'projects', 'x', 'abc.jsonl'),
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /"alpha", recognised by the repository's first commit/);
  });

  test('a broken registry is reported, not crashed on', () => {
    fs.mkdirSync(path.join(sandbox.configRoot, 'sds'), { recursive: true });
    fs.writeFileSync(path.join(sandbox.configRoot, 'sds', 'registry.json'), '{ not json');
    const result = spawnSessionStart(sandbox, { session_id: 'abc', source: 'startup', cwd: sandbox.workRoot });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /registry\.json is not valid JSON/);
  });

  test('empty stdin falls back to the process folder', () => {
    writeRegistry(sandbox);
    const result = spawnSessionStart(sandbox, {});
    assert.equal(result.status, 0);
    assert.ok(result.stdout.includes(`this folder (${sandbox.workRoot})`));
  });
});
