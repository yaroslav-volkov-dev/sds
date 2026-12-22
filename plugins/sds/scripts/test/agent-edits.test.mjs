import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { isWaitingForAgents, listsBehaviourChanges, recordsBehaviourCheck } from '../lib/agent-edits.mjs';
import { createRepo, createSandbox, firstCommitsOf, projectEntry, runSds, sdsDirFor, writeRegistry } from './helpers.mjs';

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;
/** @type {string} */
let repo;

const SESSION = 'session-1';
const CHECK_RECORD = `node "C:/x/plugins/sds/scripts/sds.mjs" append ~/.claude/sds/demo/features/home/tasks/03-x/logbook.md <<'EOF'\n## 2026-12-17 — Agents' work checked\n- Behaviour check: 5 existing files read against HEAD; 1 unasked change reverted.\nEOF`;

beforeEach(() => {
  sandbox = createSandbox();
  repo = createRepo(path.join(sandbox.workRoot, 'app'));
  writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
  fs.mkdirSync(sdsDirFor(sandbox, 'demo'), { recursive: true });
});

afterEach(() => {
  sandbox.dispose();
});

/** @param {string} name @param {Array<Record<string, unknown>>} entries */
const writeTranscript = (name, entries) => {
  const transcriptPath = path.join(sandbox.root, name);
  fs.writeFileSync(transcriptPath, entries.map((entry) => JSON.stringify(entry)).join('\n'));
  return transcriptPath;
};

/** @param {Array<Record<string, unknown>>} toolUses @param {string} [text] */
const assistantEntry = (toolUses, text = '') => ({
  type: 'assistant',
  message: { role: 'assistant', content: [...toolUses.map((use) => ({ type: 'tool_use', ...use })), ...(text === '' ? [] : [{ type: 'text', text }])] },
});

/** @param {string} text */
const userEntry = (text) => ({ type: 'user', message: { role: 'user', content: text } });

/** @param {string} filePath */
const editOf = (filePath) => ({ name: 'Edit', input: { file_path: filePath, old_string: 'a', new_string: 'b' } });

/** @param {Record<string, unknown>} input */
const subagentStop = (input) =>
  runSds({ sandbox, args: ['subagent-stop'], stdin: JSON.stringify({ session_id: SESSION, cwd: repo, ...input }) }).stdout.trim();

/** @param {Record<string, unknown>} input */
const stop = (input) => runSds({ sandbox, args: ['stop'], stdin: JSON.stringify({ session_id: SESSION, cwd: repo, ...input }) }).stdout.trim();

const stateFile = () => path.join(sandbox.configRoot, 'sds', '.agent-edits', `${SESSION}.json`);

/** @param {string} output */
const decisionOf = (output) => (output === '' ? null : JSON.parse(output).decision);

describe('checking code that agents changed', () => {
  test('the report counts as listing behaviour changes in English, Russian, Ukrainian or as a schema field', () => {
    ['## Behaviour changes\nnone', 'Behavior changes: none', '{"behaviourChanges":[]}', 'Изменения поведения: нет', 'Зміни поведінки: немає'].forEach((text) =>
      assert.equal(listsBehaviourChanges(text), true, text),
    );
    assert.equal(listsBehaviourChanges('Done, all tests pass.'), false);
  });

  test('only an SDS write with a "Behaviour check:" line counts as the lead check', () => {
    assert.equal(recordsBehaviourCheck([CHECK_RECORD]), true);
    assert.equal(recordsBehaviourCheck(['git diff HEAD', 'echo "Behaviour check: done"']), false);
  });

  test('running subagents and workflows are waited for, finished ones and shells are not', () => {
    assert.equal(isWaitingForAgents([{ type: 'workflow', status: 'running' }]), true);
    assert.equal(isWaitingForAgents([{ type: 'subagent', status: 'running' }]), true);
    assert.equal(isWaitingForAgents([{ type: 'shell', status: 'running' }]), false);
    assert.equal(isWaitingForAgents([{ type: 'workflow', status: 'completed' }]), false);
    assert.equal(isWaitingForAgents(undefined), false);
  });

  test('an agent that edited code without listing its behaviour changes is sent back once, and its edits are remembered', () => {
    const codeFile = path.join(repo, 'src', 'home.ts');
    const agent = writeTranscript('agent.jsonl', [assistantEntry([editOf(codeFile)], 'Done.')]);
    const output = subagentStop({ agent_transcript_path: agent, last_assistant_message: 'Done.' });
    assert.equal(decisionOf(output), 'block');
    assert.match(JSON.parse(output).reason, /Behaviour changes/u);
    assert.deepEqual(JSON.parse(fs.readFileSync(stateFile(), 'utf8')).files, [codeFile]);
    assert.equal(subagentStop({ agent_transcript_path: agent, last_assistant_message: 'Done.', stop_hook_active: true }), '');
    assert.equal(subagentStop({ agent_transcript_path: agent, last_assistant_message: 'Done.\n## Behaviour changes\nnone' }), '');
  });

  test('a schema answer with behaviourChanges satisfies the agent check', () => {
    const agent = writeTranscript('agent.jsonl', [
      assistantEntry([editOf(path.join(repo, 'a.ts'))]),
      assistantEntry([{ name: 'StructuredOutput', input: { done: true, behaviourChanges: [] } }]),
    ]);
    assert.equal(subagentStop({ agent_transcript_path: agent }), '');
    assert.equal(fs.existsSync(stateFile()), true);
  });

  test('edits outside a git work tree or inside the Claude config folder, and reading agents, are left alone', () => {
    const plain = path.join(sandbox.root, 'scratch', 'notes.md');
    const sdsFile = path.join(sdsDirFor(sandbox, 'demo'), 'logbook.md');
    const agent = writeTranscript('agent.jsonl', [assistantEntry([editOf(plain), { name: 'Write', input: { file_path: sdsFile, content: 'x' } }, { name: 'Read', input: { file_path: path.join(repo, 'a.ts') } }])]);
    assert.equal(subagentStop({ agent_transcript_path: agent, last_assistant_message: 'Done.' }), '');
    assert.equal(fs.existsSync(stateFile()), false);
  });

  test('outside an SDS project the agent hook is silent', () => {
    const other = createRepo(path.join(sandbox.workRoot, 'other'));
    const agent = writeTranscript('agent.jsonl', [assistantEntry([editOf(path.join(other, 'a.ts'))])]);
    assert.equal(subagentStop({ agent_transcript_path: agent, cwd: other }), '');
    assert.equal(fs.existsSync(stateFile()), false);
  });

  test('the lead is sent back once until it records the behaviour check, but not while agents still run', () => {
    const agent = writeTranscript('agent.jsonl', [assistantEntry([editOf(path.join(repo, 'a.ts'))])]);
    subagentStop({ agent_transcript_path: agent, last_assistant_message: 'Behaviour changes: none' });

    const unchecked = writeTranscript('main.jsonl', [userEntry('делай'), assistantEntry([], 'Готово.')]);
    const output = stop({ transcript_path: unchecked, last_assistant_message: 'Готово.' });
    assert.equal(decisionOf(output), 'block');
    assert.match(JSON.parse(output).reason, /Behaviour check:/u);
    assert.equal(stop({ transcript_path: unchecked, stop_hook_active: true }), '');
    assert.equal(stop({ transcript_path: unchecked, background_tasks: [{ id: 't', type: 'workflow', status: 'running' }] }), '');
    assert.equal(stop({ transcript_path: unchecked, session_id: 'another-session' }), '');
    assert.equal(fs.existsSync(stateFile()), true);

    const checked = writeTranscript('main.jsonl', [userEntry('делай'), assistantEntry([{ name: 'Bash', input: { command: CHECK_RECORD } }], 'Готово.')]);
    assert.equal(stop({ transcript_path: checked }), '');
    assert.equal(fs.existsSync(stateFile()), false);
    assert.equal(stop({ transcript_path: unchecked }), '');
  });
});
