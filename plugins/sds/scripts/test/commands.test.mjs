import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { parseIndexV1 } from '../lib/index-v1.mjs';
import {
  createRepo,
  createSandbox,
  firstCommitsOf,
  git,
  isLinkTo,
  memoryDirFor,
  memoryTargetFor,
  normalizePath,
  projectEntry,
  readRegistry,
  runSds,
  runSessionStart,
  sdsDirFor,
  writeRegistry,
} from './helpers.mjs';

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

/** @param {string[]} args @param {string} [cwd] */
const sds = (args, cwd) => runSds({ sandbox, args, cwd });

/** @param {string} text */
const writeIndexV1 = (text) => {
  fs.mkdirSync(path.join(sandbox.configRoot, 'sds'), { recursive: true });
  fs.writeFileSync(path.join(sandbox.configRoot, 'sds', 'INDEX.md'), text);
};

describe('CLI basics', () => {
  test('an unknown command fails with a one-line message', () => {
    const result = sds(['frobnicate']);
    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /^Unknown command "frobnicate"/);
    assert.equal(result.stderr.trim().split('\n').length, 1);
  });

  test('an unknown option fails with exit code 1', () => {
    const result = sds(['status', '--colour']);
    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /--colour/);
  });

  test('commands other than init need the registry', () => {
    const repo = createRepo(workPath('app'));
    ['link', 'ignore', 'migrate'].map((command) => {
      const args = { link: ['link', 'app'], ignore: ['ignore'], migrate: ['migrate', '--key', 'app'] }[command];
      const result = sds(args, repo);
      assert.equal(result.exitCode, 1, command);
      assert.match(result.stderr, /run init first/, command);
    });
  });
});

describe('init', () => {
  test('creates the registry and is safe to run again', () => {
    const first = sds(['init', '--json']);
    assert.equal(first.exitCode, 0);
    const report = JSON.parse(first.stdout);
    assert.equal(report.created, true);
    assert.deepEqual(readRegistry(sandbox), { version: 1, projects: {}, ignored: [] });

    writeRegistry(sandbox, { projects: { kept: projectEntry() } });
    const second = sds(['init']);
    assert.equal(second.exitCode, 0);
    assert.match(second.stdout, /already exists/);
    assert.deepEqual(Object.keys(readRegistry(sandbox).projects), ['kept']);
  });

  test('refuses an unreadable registry', () => {
    fs.mkdirSync(path.join(sandbox.configRoot, 'sds'), { recursive: true });
    fs.writeFileSync(path.join(sandbox.configRoot, 'sds', 'registry.json'), '[]');
    const result = sds(['init']);
    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /does not hold a JSON object/);
  });

  test('imports a v1 INDEX.md, renames it, and reports what it could not read', () => {
    const radar = createRepo(workPath('radar'), { commits: 2, remote: 'git@github.com:Owner/Radar.git' });
    const frontend = createRepo(workPath('shop-front'));
    const backend = createRepo(workPath('shop-back'));
    const legacyRepo = createRepo(workPath('everydayApp2025'));
    fs.mkdirSync(path.join(legacyRepo, '.claude', 'sds', 'logbook'), { recursive: true });
    fs.mkdirSync(sdsDirFor(sandbox, 'radar'), { recursive: true });
    fs.mkdirSync(sdsDirFor(sandbox, 'shop'), { recursive: true });
    const missingPath = path.join(sandbox.workRoot, 'moved-away');
    writeIndexV1(
      [
        '# SDS index',
        '',
        '| Project | SDS folder | Repositories (git remote · local path) |',
        '|---|---|---|',
        `| radar | \`~/.claude/sds/radar/\` | github.com/owner/radar · \`${radar}\` |`,
        `| shop | ~/.claude/sds/shop/ | https://github.com/owner/shop-front.git · ${frontend}<br>git@github.com:owner/shop-back.git · ${backend} |`,
        `| everydayApp2025 | \`${legacyRepo}\\.claude\\sds\\\` | — · ${legacyRepo} |`,
        `| gone | ~/.claude/sds/gone/ | https://github.com/owner/gone · ${missingPath} |`,
        '| Broken | ~/.claude/sds/Bad_Name/ | x |',
        '',
      ].join('\n'),
    );

    const result = sds(['init', '--json']);
    assert.equal(result.exitCode, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    const registry = readRegistry(sandbox);

    assert.deepEqual(Object.keys(registry.projects).sort(), ['everydayapp2025', 'gone', 'radar', 'shop']);
    assert.deepEqual(registry.projects.radar.firstCommits, firstCommitsOf(radar));
    assert.deepEqual(registry.projects.radar.remotes, ['github.com/owner/radar']);
    assert.deepEqual(registry.projects.radar.paths, [normalizePath(radar)]);

    assert.deepEqual(registry.projects.shop.firstCommits, [...firstCommitsOf(frontend), ...firstCommitsOf(backend)]);
    assert.deepEqual(registry.projects.shop.remotes, ['github.com/owner/shop-front', 'github.com/owner/shop-back']);

    assert.equal(normalizePath(registry.projects.everydayapp2025.legacySds), normalizePath(path.join(legacyRepo, '.claude', 'sds')));
    assert.equal(fs.existsSync(path.join(legacyRepo, '.claude', 'sds', 'logbook')), true, 'in-repo SDS is never moved');

    assert.deepEqual(registry.projects.gone.firstCommits, []);
    assert.deepEqual(registry.projects.gone.remotes, ['github.com/owner/gone']);
    assert.deepEqual(registry.projects.gone.paths, [normalizePath(missingPath)]);

    const reasons = report.problems.map((/** @type {{ reason: string }} */ problem) => problem.reason).join('\n');
    assert.match(reasons, /moved-away does not exist/);
    assert.match(reasons, /"Bad_Name" is not a valid key/);
    assert.match(reasons, /sds[\\/]gone does not exist/);

    assert.equal(fs.existsSync(path.join(sandbox.configRoot, 'sds', 'INDEX.md')), false);
    assert.equal(fs.existsSync(path.join(sandbox.configRoot, 'sds', 'INDEX.v1.md')), true);
    assert.equal(report.renamedTo, path.join(sandbox.configRoot, 'sds', 'INDEX.v1.md'));

    const sessionResult = runSessionStart(sandbox, radar);
    assert.match(sessionResult.stdout, /"radar", recognised by the repository's first commit/);
  });

  test('parseIndexV1 reads Ukrainian headers, ";" separators and bare paths', () => {
    const text = [
      '| Проєкт | Тека SDS | Репозиторії |',
      '| :-- | :-- | :-- |',
      '| Alpha | ~/.claude/sds/alpha/ | github.com/a/alpha · C:\\dev\\alpha; github.com/a/alpha-api · ~/dev/alpha-api |',
      '| Beta | /home/me/.claude/sds/beta | /srv/beta |',
    ].join('\n');
    const { rows, problems } = parseIndexV1(text, { homeDir: '/home/me', configRoot: '/home/me/.claude' });
    assert.deepEqual(problems, []);
    assert.deepEqual(
      rows.map((row) => ({ key: row.key, repositories: row.repositories })),
      [
        {
          key: 'alpha',
          repositories: [
            { remote: 'github.com/a/alpha', localPath: 'C:\\dev\\alpha' },
            { remote: 'github.com/a/alpha-api', localPath: path.join('/home/me', '/dev/alpha-api') },
          ],
        },
        { key: 'beta', repositories: [{ remote: null, localPath: '/srv/beta' }] },
      ],
    );
  });

  test('parseIndexV1 skips an unrelated table when there are several', () => {
    const text = [
      '| Term | Meaning |',
      '|---|---|',
      '| cap | daily limit |',
      '',
      '| Project | SDS folder | Repositories |',
      '|---|---|---|',
      '| radar | ~/.claude/sds/radar/ | github.com/o/radar · /srv/radar |',
    ].join('\n');
    const { rows, problems } = parseIndexV1(text, { homeDir: '/home/me', configRoot: '/home/me/.claude' });
    assert.deepEqual(rows.map((row) => row.key), ['radar']);
    assert.equal(problems.length, 1);
    assert.match(problems[0].reason, /table skipped/);
  });
});

describe('link, link --new and ignore', () => {
  test('link --new creates the SDS and memory folders, records the project and links memory', () => {
    writeRegistry(sandbox);
    const repo = createRepo(workPath('fresh'), { remote: 'https://github.com/acme/fresh.git' });
    const result = sds(['link', '--new', 'fresh'], repo);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.match(result.stdout, /Created SDS project "fresh"/);
    assert.equal(fs.existsSync(sdsDirFor(sandbox, 'fresh')), true);
    assert.equal(fs.existsSync(memoryTargetFor(sandbox, 'fresh')), true);
    const entry = readRegistry(sandbox).projects.fresh;
    assert.deepEqual(entry.firstCommits, firstCommitsOf(repo));
    assert.deepEqual(entry.remotes, ['github.com/acme/fresh']);
    assert.deepEqual(entry.paths, [normalizePath(repo)]);
    assert.ok(isLinkTo(memoryDirFor(sandbox, repo), memoryTargetFor(sandbox, 'fresh')));
    assert.match(runSessionStart(sandbox, repo).stdout, /"fresh", recognised by the repository's first commit/);
  });

  test('link --new refuses an existing key; link refuses an unknown key', () => {
    writeRegistry(sandbox, { projects: { taken: projectEntry() } });
    const repo = createRepo(workPath('app'));
    const duplicate = sds(['link', '--new', 'taken'], repo);
    assert.equal(duplicate.exitCode, 1);
    assert.match(duplicate.stderr, /already exists: run link taken/);
    const unknown = sds(['link', 'missing'], repo);
    assert.equal(unknown.exitCode, 1);
    assert.match(unknown.stderr, /There is no SDS project "missing" \(known keys: taken\)/);
  });

  test('link validates the key', () => {
    writeRegistry(sandbox);
    const repo = createRepo(workPath('app'));
    ['Radar', 'x-', 'my_app', 'x'.repeat(65), 'ключ'].map((badKey) => {
      const result = sds(['link', '--new', badKey], repo);
      assert.equal(result.exitCode, 1, badKey);
      assert.match(result.stderr, /is not a valid key/, badKey);
    });
    const leadingDash = sds(['link', '--new', '--', '-x'], repo);
    assert.equal(leadingDash.exitCode, 1);
    assert.match(leadingDash.stderr, /is not a valid key/);
    assert.equal(sds(['link'], repo).exitCode, 1);
    assert.equal(sds(['link', 'a', 'b'], repo).exitCode, 1);
  });

  test('link adds a second repository to an existing key, and --cwd picks the folder', () => {
    const backend = createRepo(workPath('backend'));
    writeRegistry(sandbox, { projects: { shop: projectEntry({ firstCommits: ['a'.repeat(40)] }) } });
    const result = sds(['link', 'shop', '--cwd', backend]);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.deepEqual(readRegistry(sandbox).projects.shop.firstCommits, ['a'.repeat(40), ...firstCommitsOf(backend)]);
  });

  test('ignore silences the folder; link afterwards removes the mark', () => {
    writeRegistry(sandbox, { projects: { alpha: projectEntry() } });
    const repo = createRepo(workPath('scratch'));
    const ignored = sds(['ignore'], repo);
    assert.equal(ignored.exitCode, 0, ignored.stderr);
    assert.match(ignored.stdout, /stays silent/);
    assert.equal(readRegistry(sandbox).ignored.length, 1);
    assert.equal(runSessionStart(sandbox, repo).stdout, '');

    assert.equal(sds(['ignore'], repo).exitCode, 0);
    assert.equal(readRegistry(sandbox).ignored.length, 1, 'ignoring twice keeps one record');

    const linked = sds(['link', 'alpha'], repo);
    assert.equal(linked.exitCode, 0, linked.stderr);
    assert.match(linked.stdout, /Removed the "no SDS" mark/);
    assert.deepEqual(readRegistry(sandbox).ignored, []);
    assert.match(runSessionStart(sandbox, repo).stdout, /"alpha"/);
  });

  test('re-linking a folder to another key takes its path and remote from the old one', () => {
    const repo = createRepo(workPath('app'), { remote: 'git@github.com:acme/app.git' });
    writeRegistry(sandbox, {
      projects: {
        wrong: projectEntry({ remotes: ['github.com/acme/app'], paths: [normalizePath(repo)] }),
        right: projectEntry(),
      },
    });
    const result = sds(['link', 'right'], repo);
    assert.match(result.stdout, /taken from: wrong/);
    const registry = readRegistry(sandbox);
    assert.deepEqual(registry.projects.wrong.remotes, []);
    assert.deepEqual(registry.projects.wrong.paths, []);
    assert.match(runSessionStart(sandbox, repo).stdout, /"right"/);
  });

  test('link moves an existing memory folder into the SDS memory', () => {
    writeRegistry(sandbox, { projects: { alpha: projectEntry() } });
    const repo = createRepo(workPath('alpha'));
    const memoryDir = memoryDirFor(sandbox, repo);
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, 'MEMORY.md'), '- [Note](note.md)\n');
    fs.writeFileSync(path.join(memoryDir, 'note.md'), 'a note');
    const result = sds(['link', 'alpha'], repo);
    assert.match(result.stdout, /Moved 2 file\(s\) from the old memory folder/);
    assert.match(result.stdout, /read .*MEMORY\.md now/);
    assert.equal(fs.readFileSync(path.join(memoryTargetFor(sandbox, 'alpha'), 'note.md'), 'utf8'), 'a note');
    assert.ok(isLinkTo(memoryDir, memoryTargetFor(sandbox, 'alpha')));
  });
});

describe('role', () => {
  /** Links two repositories of one project and gives the first a role. */
  const setUpShop = () => {
    writeRegistry(sandbox);
    const app = createRepo(workPath('app'), { remote: 'https://github.com/acme/app.git' });
    const api = createRepo(workPath('api'), { remote: 'https://github.com/acme/api.git' });
    assert.equal(sds(['link', '--new', 'shop'], app).exitCode, 0);
    assert.equal(sds(['link', 'shop'], api).exitCode, 0);
    return { app, api };
  };

  test('records the role by remote; sessions in the other repositories list it', () => {
    const { app, api } = setUpShop();
    const result = sds(['role', 'mobile', 'app'], app);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.deepEqual(readRegistry(sandbox).projects.shop.repos, { 'github.com/acme/app': { role: 'mobile app', path: app } });

    const apiContext = runSessionStart(sandbox, api).stdout;
    assert.match(apiContext, /Repositories of this project:/);
    assert.ok(apiContext.includes(`- mobile app: ${app}, github.com/acme/app`));
    assert.match(apiContext, /This repository .* has no role yet/);

    assert.equal(sds(['role', 'backend'], api).exitCode, 0);
    const appContext = runSessionStart(sandbox, app).stdout;
    assert.ok(appContext.includes(`- mobile app (this repository): ${app}`));
    assert.ok(appContext.includes(`- backend: ${api}, github.com/acme/api`));
    assert.doesNotMatch(appContext, /has no role yet/);
  });

  test('a session in a moved repository updates its path', () => {
    const { app } = setUpShop();
    sds(['role', 'mobile app'], app);
    const movedApp = workPath('moved-app');
    fs.renameSync(app, movedApp);
    runSessionStart(sandbox, movedApp);
    assert.equal(readRegistry(sandbox).projects.shop.repos['github.com/acme/app'].path, movedApp);
  });

  /** A folder without git holding two repositories of one project, both with roles. */
  const setUpSharedFolder = () => {
    writeRegistry(sandbox);
    const folder = workPath('shop');
    const app = createRepo(path.join(folder, 'app'), { remote: 'https://github.com/acme/app.git' });
    const api = createRepo(path.join(folder, 'api'), { remote: 'https://github.com/acme/api.git' });
    assert.equal(sds(['link', '--new', 'shop'], app).exitCode, 0);
    assert.equal(sds(['link', 'shop'], api).exitCode, 0);
    assert.equal(sds(['role', 'mobile app'], app).exitCode, 0);
    assert.equal(sds(['role', 'backend'], api).exitCode, 0);
    return { folder, app, api };
  };

  test('a session in the shared folder of the project keeps the paths of its repositories', () => {
    const { folder, app, api } = setUpSharedFolder();
    const context = runSessionStart(sandbox, folder).stdout;
    assert.deepEqual(readRegistry(sandbox).projects.shop.repos, {
      'github.com/acme/app': { role: 'mobile app', path: app },
      'github.com/acme/api': { role: 'backend', path: api },
    });
    assert.match(context, /shared folder, not a repository/);
    assert.ok(context.includes(`- mobile app: ${app}, github.com/acme/app`));
    assert.ok(context.includes(`- backend: ${api}, github.com/acme/api`));
    assert.doesNotMatch(context, /\(this repository\)/);
    assert.doesNotMatch(context, /has no role yet/);
  });

  test('role in the shared folder of the project asks for --cwd', () => {
    const { folder } = setUpSharedFolder();
    const result = sds(['role', 'backend'], folder);
    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /shared folder, not a repository: run role with --cwd/);
  });

  test('ignore and link to another key in the shared folder of the project keep its repositories', () => {
    const { folder } = setUpSharedFolder();
    writeRegistry(sandbox, { projects: { ...readRegistry(sandbox).projects, other: projectEntry() } });
    const before = readRegistry(sandbox);

    const ignored = sds(['ignore'], folder);
    assert.equal(ignored.exitCode, 1);
    assert.match(ignored.stderr, /belong to SDS project shop: marking it "no SDS" would take their remotes and roles away/);
    const linkedOther = sds(['link', 'other'], folder);
    assert.equal(linkedOther.exitCode, 1);
    assert.match(linkedOther.stderr, /belong to SDS project shop: linking it to "other"/);
    assert.equal(sds(['link', '--new', 'fresh'], folder).exitCode, 1);
    assert.deepEqual(readRegistry(sandbox), before);

    assert.equal(sds(['link', 'shop'], folder).exitCode, 0);
    assert.equal(Object.keys(readRegistry(sandbox).projects.shop.repos ?? {}).length, 2);
  });

  test('a second clone of the same remote does not take the path of the first', () => {
    const { app } = setUpShop();
    sds(['role', 'mobile app'], app);
    const secondClone = createRepo(workPath('app-copy'), { remote: 'https://github.com/acme/app.git' });
    runSessionStart(sandbox, secondClone);
    assert.equal(readRegistry(sandbox).projects.shop.repos['github.com/acme/app'].path, app);
  });

  test('needs a role and a linked folder', () => {
    writeRegistry(sandbox);
    const repo = createRepo(workPath('loose'));
    assert.match(sds(['role'], repo).stderr, /Usage: role/);
    assert.match(sds(['role', 'backend'], repo).stderr, /not linked to an SDS project/);
  });
});

describe('migrate', () => {
  /** @param {string} name */
  const createLegacyRepo = (name) => {
    const repo = createRepo(workPath(name));
    const legacy = path.join(repo, '.claude', 'sds');
    fs.mkdirSync(path.join(legacy, 'logbook'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'logbook', 'auth.md'), '## 2026-01-01 — Auth\nDecided.\n');
    fs.writeFileSync(path.join(legacy, 'tech-debt.md'), '# Tech debt\n');
    fs.writeFileSync(path.join(legacy, 'domain.md'), '# Домен\nСлова.\n');
    return { repo, legacy };
  };

  test('copies, verifies, registers, links memory, then removes the in-repo folder', () => {
    writeRegistry(sandbox);
    const { repo, legacy } = createLegacyRepo('legacy');
    const result = sds(['migrate', '--key', 'legacy'], repo);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.match(result.stdout, /Moved 3 file\(s\)/);
    const target = sdsDirFor(sandbox, 'legacy');
    assert.equal(fs.readFileSync(path.join(target, 'logbook', 'auth.md'), 'utf8'), '## 2026-01-01 — Auth\nDecided.\n');
    assert.equal(fs.readFileSync(path.join(target, 'domain.md'), 'utf8'), '# Домен\nСлова.\n');
    assert.equal(fs.existsSync(legacy), false);
    assert.equal(fs.existsSync(path.join(repo, '.claude')), true, 'only the sds folder goes');
    assert.deepEqual(readRegistry(sandbox).projects.legacy.firstCommits, firstCommitsOf(repo));
    assert.ok(isLinkTo(memoryDirFor(sandbox, repo), memoryTargetFor(sandbox, 'legacy')));
    assert.match(runSessionStart(sandbox, repo).stdout, /"legacy", recognised by the repository's first commit/);
  });

  test('refuses a non-empty target and leaves everything as it was', () => {
    writeRegistry(sandbox);
    const { repo, legacy } = createLegacyRepo('legacy');
    const target = sdsDirFor(sandbox, 'legacy');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'domain.md'), 'someone else');
    const result = sds(['migrate', '--key', 'legacy'], repo);
    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /already exists and is not empty/);
    assert.equal(fs.existsSync(path.join(legacy, 'logbook', 'auth.md')), true);
    assert.equal(fs.readFileSync(path.join(target, 'domain.md'), 'utf8'), 'someone else');
    assert.deepEqual(readRegistry(sandbox).projects, {});
  });

  test('adds the project to an existing key whose SDS folder is empty, and clears its legacy mark', () => {
    const { repo, legacy } = createLegacyRepo('legacy');
    writeRegistry(sandbox, { projects: { legacy: { ...projectEntry(), legacySds: legacy } } });
    fs.mkdirSync(sdsDirFor(sandbox, 'legacy'), { recursive: true });
    const result = sds(['migrate', '--key', 'legacy'], repo);
    assert.equal(result.exitCode, 0, result.stderr);
    const entry = readRegistry(sandbox).projects.legacy;
    assert.equal(entry.legacySds, undefined);
    assert.deepEqual(entry.paths, [normalizePath(repo)]);
  });

  test('warns when git tracked the folder', () => {
    writeRegistry(sandbox);
    const { repo } = createLegacyRepo('tracked');
    git(repo, 'add', '-f', '.claude/sds');
    git(repo, 'commit', '-q', '-m', 'sds by mistake');
    const result = sds(['migrate', '--key', 'tracked'], repo);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.match(result.stdout, /git tracked 3 file\(s\)/);
  });

  test('needs a key and an in-repo SDS', () => {
    writeRegistry(sandbox);
    const repo = createRepo(workPath('plain'));
    assert.match(sds(['migrate'], repo).stderr, /Usage: migrate --key <key>/);
    assert.match(sds(['migrate', '--key', 'Bad'], repo).stderr, /not a valid key/);
    assert.match(sds(['migrate', '--key', 'plain'], repo).stderr, /no SDS inside this repository/);
  });
});

describe('status', () => {
  test('--json before init', () => {
    const repo = createRepo(workPath('app'));
    const result = sds(['status', '--json'], repo);
    assert.equal(result.exitCode, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.registry.state, 'missing');
    assert.equal(report.sessionStart, 'not-initialised');
    assert.equal(report.recognition, null);
    assert.deepEqual(report.project.firstCommits, firstCommitsOf(repo));
    assert.equal(fs.existsSync(path.join(sandbox.configRoot, 'sds')), false, 'status writes nothing before init');
  });

  test('--json for a recognised project with an unlinked memory folder', () => {
    const repo = createRepo(workPath('alpha'), { remote: 'https://github.com/acme/alpha' });
    writeRegistry(sandbox, { projects: { alpha: projectEntry({ remotes: ['github.com/acme/alpha'] }) } });
    fs.mkdirSync(memoryDirFor(sandbox, repo), { recursive: true });
    fs.writeFileSync(path.join(memoryDirFor(sandbox, repo), 'MEMORY.md'), '');
    const report = JSON.parse(sds(['status', '--json'], repo).stdout);
    assert.equal(report.sessionStart, 'found');
    assert.equal(report.recognition.key, 'alpha');
    assert.equal(report.recognition.signal, 'remote');
    assert.equal(report.memory.state, 'directory');
    assert.equal(report.memory.fileCount, 1);
    assert.deepEqual(readRegistry(sandbox).projects.alpha.paths, [], 'status records nothing');
  });

  test('plain text for an unknown project', () => {
    writeRegistry(sandbox);
    const repo = createRepo(workPath('app'));
    const result = sds(['status'], repo);
    assert.match(result.stdout, /Not recognised: its first commit, remote and path are all unknown/);
    assert.match(result.stdout, /asks the owner which SDS project/);
  });
});
