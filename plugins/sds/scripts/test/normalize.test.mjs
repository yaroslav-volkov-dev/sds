import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sanitizeProjectDirName } from '../lib/memory-link.mjs';
import { isValidKey, normalizePath, normalizeRemote, slugifyKey } from '../lib/normalize.mjs';

describe('normalizeRemote', () => {
  const sameRepository = [
    'git@github.com:Owner/Repo.git',
    'https://github.com/owner/repo',
    'https://github.com/owner/repo.git',
    'https://github.com/owner/repo/',
    'https://user:secret@github.com/owner/repo.git',
    'ssh://git@github.com:22/owner/repo.git',
    'git+ssh://git@github.com/owner/repo',
    'http://GitHub.com/Owner/Repo',
    'github.com/owner/repo',
    '  https://github.com/owner/repo.git  ',
  ];

  sameRepository.map((url) =>
    test(`"${url}" gives github.com/owner/repo`, () => {
      assert.equal(normalizeRemote(url), 'github.com/owner/repo');
    }),
  );

  test('keeps nested groups', () => {
    assert.equal(normalizeRemote('git@gitlab.com:group/sub/project.git'), 'gitlab.com/group/sub/project');
    assert.equal(normalizeRemote('https://gitlab.example.com:8443/group/sub/project'), 'gitlab.example.com/group/sub/project');
  });

  test('a local remote becomes its normalized path', () => {
    assert.equal(normalizeRemote('file:///C:/Temp/source', 'win32'), 'c:/temp/source');
    assert.equal(normalizeRemote('C:\\Temp\\Source\\.git', 'win32'), 'c:/temp/source');
    assert.equal(normalizeRemote('/srv/git/project.git', 'linux'), '/srv/git/project');
  });

  test('nothing usable gives null', () => {
    assert.equal(normalizeRemote(''), null);
    assert.equal(normalizeRemote('   '), null);
    assert.equal(normalizeRemote('just-a-word'), null);
    assert.equal(normalizeRemote('https://github.com/'), null);
  });
});

describe('normalizePath', () => {
  test('Windows: forward slashes, no trailing slash, lowercase', () => {
    assert.equal(normalizePath('C:\\Users\\Ярослав\\Desktop\\Dev\\Radar\\', 'win32'), 'c:/users/ярослав/desktop/dev/radar');
    assert.equal(normalizePath('C:/Users/Ярослав/Desktop/dev/radar', 'win32'), 'c:/users/ярослав/desktop/dev/radar');
    assert.equal(normalizePath('\\\\?\\C:\\Work\\App', 'win32'), 'c:/work/app');
  });

  test('POSIX: case is kept', () => {
    assert.equal(normalizePath('/home/Dev/App/', 'linux'), '/home/Dev/App');
    assert.equal(normalizePath('/', 'linux'), '/');
  });
});

describe('keys', () => {
  test('valid keys', () => {
    ['radar', 'my-app', 'a', 'app2025', 'x'.repeat(64), 'a--b'].map((key) => assert.equal(isValidKey(key), true, key));
  });

  test('invalid keys', () => {
    ['', 'Radar', '-radar', 'radar-', 'my_app', 'my app', 'x'.repeat(65), 'ключ', 'a.b', '../x'].map((key) =>
      assert.equal(isValidKey(key), false, key),
    );
    assert.equal(isValidKey(undefined), false);
  });

  test('slugifyKey makes a key from a project name', () => {
    assert.equal(slugifyKey('everydayApp2025'), 'everydayapp2025');
    assert.equal(slugifyKey('  Service Hive!  '), 'service-hive');
    assert.equal(slugifyKey('Проєкт'), '');
  });
});

describe('sanitizeProjectDirName', () => {
  test('matches the folder names Claude Code uses', () => {
    assert.equal(sanitizeProjectDirName('C:\\Users\\Ярослав\\Desktop\\dev\\radar'), 'C--Users---------Desktop-dev-radar');
    assert.equal(sanitizeProjectDirName('/home/dev/my.app'), '-home-dev-my-app');
  });
});
