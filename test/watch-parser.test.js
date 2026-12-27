import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import { parseJsonObjects, parseHumanReadable, parseWatchOutput, readWatchEvents, trimBuffer } from '../lib/watch-parser.js';

// ─── parseJsonObjects ────────────────────────────────────────────────

describe('parseJsonObjects', () => {

  it('parses a single complete JSON object', () => {
    const buffer = '{"task_id":42,"event":"task.created","title":"Fix bug"}';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 42);
    assert.equal(events[0].event, 'task.created');
    assert.equal(events[0].title, 'Fix bug');
    assert.equal(remaining, '');
  });

  it('parses multiple JSON objects in a single buffer', () => {
    const obj1 = '{"task_id":1,"event":"task.created"}';
    const obj2 = '{"task_id":2,"event":"task.created"}';
    const buffer = obj1 + '\n' + obj2;
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 2);
    assert.equal(events[0].task_id, 1);
    assert.equal(events[1].task_id, 2);
    assert.equal(remaining, '');
  });

  it('returns incomplete JSON as remaining', () => {
    const buffer = '{"task_id":42,"event":"task.cre';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 0);
    assert.equal(remaining, buffer);
  });

  it('handles complete object followed by incomplete object', () => {
    const complete = '{"task_id":1}';
    const incomplete = '{"task_id":2,"tit';
    const buffer = complete + incomplete;
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 1);
    assert.equal(remaining, incomplete);
  });

  it('handles leading non-JSON text before a valid object', () => {
    const buffer = 'Connected to server\n{"task_id":99,"event":"task.created"}';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 99);
    assert.equal(remaining, '');
  });

  it('handles nested JSON objects', () => {
    const buffer = '{"task_id":5,"payload":{"attempts":3,"meta":{"priority":"high"}}}';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 5);
    assert.deepEqual(events[0].payload, { attempts: 3, meta: { priority: 'high' } });
    assert.equal(remaining, '');
  });

  it('skips invalid JSON that has matching braces', () => {
    // Braces match but content is not valid JSON
    const buffer = '{not json at all}{"task_id":10}';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 10);
    assert.equal(remaining, '');
  });

  it('returns empty events for empty buffer', () => {
    const { events, remaining } = parseJsonObjects('');
    assert.equal(events.length, 0);
    assert.equal(remaining, '');
  });

  it('returns empty events for buffer with no braces', () => {
    const buffer = 'just some plain text with no json';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 0);
    assert.equal(remaining, buffer);
  });

  it('handles JSON with strings containing braces', () => {
    const buffer = '{"title":"fix {issue} with curly braces","task_id":7}';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 7);
    assert.equal(events[0].title, 'fix {issue} with curly braces');
  });

  it('handles whitespace-separated JSON objects', () => {
    const buffer = '  {"task_id":1}  \n  {"task_id":2}  \n';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 2);
    assert.equal(events[0].task_id, 1);
    assert.equal(events[1].task_id, 2);
  });

  it('handles JSON with array values', () => {
    const buffer = '{"task_id":3,"tags":["urgent","fix"]}';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].tags, ['urgent', 'fix']);
  });

  it('handles JSON where closing brace is the last character', () => {
    const buffer = '{"a":1}';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 1);
    assert.equal(remaining, '');
  });

  it('handles buffer that is just an opening brace', () => {
    const buffer = '{';
    const { events, remaining } = parseJsonObjects(buffer);
    assert.equal(events.length, 0);
    assert.equal(remaining, '{');
  });
});

// ─── parseHumanReadable ──────────────────────────────────────────────

describe('parseHumanReadable', () => {

  it('parses a standard human-readable task.created event', () => {
    const buffer = [
      '[10:55:42 AM] task.created',
      '  Task #492: Fix login page bug',
      '',
    ].join('\n');
    const { events, remaining } = parseHumanReadable(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 492);
    assert.equal(events[0].title, 'Fix login page bug');
    assert.equal(events[0].event, 'task.created');
  });

  it('parses multiple human-readable events', () => {
    const buffer = [
      '[10:55:42 AM] task.created',
      '  Task #100: First task',
      '',
      '[10:56:00 AM] task.created',
      '  Task #101: Second task',
      '',
    ].join('\n');
    const { events, remaining } = parseHumanReadable(buffer);
    assert.equal(events.length, 2);
    assert.equal(events[0].task_id, 100);
    assert.equal(events[0].title, 'First task');
    assert.equal(events[1].task_id, 101);
    assert.equal(events[1].title, 'Second task');
  });

  it('returns empty events when no task.created lines present', () => {
    const buffer = 'Watching channel: my-channel\nConnected.\n';
    const { events, remaining } = parseHumanReadable(buffer);
    assert.equal(events.length, 0);
    assert.equal(remaining, buffer);
  });

  it('handles task.created line without matching Task # line', () => {
    const buffer = [
      '[10:55:42 AM] task.created',
      '  Some other format without task id',
      '',
    ].join('\n');
    const { events, remaining } = parseHumanReadable(buffer);
    assert.equal(events.length, 0);
    assert.equal(remaining, buffer);
  });

  it('handles Task # on the same line as task.created', () => {
    const buffer = 'task.created Task #200: Inline task title\nother line\n';
    const { events, remaining } = parseHumanReadable(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 200);
    assert.equal(events[0].title, 'Inline task title');
  });

  it('handles Task # on the line after task.created', () => {
    const buffer = [
      'Event: task.created',
      'Task #333: Next line title',
      'extra info',
    ].join('\n');
    const { events, remaining } = parseHumanReadable(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 333);
    assert.equal(events[0].title, 'Next line title');
  });

  it('preserves remaining buffer after consumed lines', () => {
    const buffer = [
      '[10:55:42 AM] task.created',
      '  Task #50: My task',
      '',
      'some trailing text',
    ].join('\n');
    const { events, remaining } = parseHumanReadable(buffer);
    assert.equal(events.length, 1);
    assert.equal(remaining, 'some trailing text');
  });

  it('handles empty buffer', () => {
    const { events, remaining } = parseHumanReadable('');
    assert.equal(events.length, 0);
    assert.equal(remaining, '');
  });

  it('task_id is parsed as integer', () => {
    const buffer = 'task.created\n  Task #007: Leading zeros\n\n';
    const { events } = parseHumanReadable(buffer);
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 7);
    assert.equal(typeof events[0].task_id, 'number');
  });

  it('trims whitespace from title', () => {
    const buffer = 'task.created\n  Task #10:    lots of spaces   \n\n';
    const { events } = parseHumanReadable(buffer);
    assert.equal(events[0].title, 'lots of spaces');
  });
});

// ─── trimBuffer ──────────────────────────────────────────────────────

describe('trimBuffer', () => {

  it('returns buffer unchanged when under max length', () => {
    const buffer = '{"task_id":1}';
    assert.equal(trimBuffer(buffer, 10000), buffer);
  });

  it('returns buffer unchanged when exactly at max length', () => {
    const buffer = 'x'.repeat(10000);
    assert.equal(trimBuffer(buffer, 10000), buffer);
  });

  it('keeps the JSON fragment after a long text prefix', () => {
    const prefix = 'x'.repeat(9990);
    const jsonPart = '{"task_id":1}';
    const buffer = prefix + jsonPart;
    const result = trimBuffer(buffer, 10000);
    assert.equal(result, jsonPart);
  });

  it('clears buffer entirely when no brace found and over limit', () => {
    const buffer = 'x'.repeat(10001);
    assert.equal(trimBuffer(buffer, 10000), '');
  });

  it('handles buffer with brace only at position 0 over limit', () => {
    const buffer = '{' + 'x'.repeat(10000);
    assert.equal(trimBuffer(buffer, 10000), '');
  });

  it('uses default max length of 10000', () => {
    const buffer = 'x'.repeat(9999);
    assert.equal(trimBuffer(buffer), buffer);
  });
});

describe('watch output', () => {
  function parseChunks(chunks) {
    let buffer = '';
    const received = [];
    for (const chunk of chunks) {
      const result = parseWatchOutput(buffer + chunk);
      received.push(...result.events);
      buffer = result.remaining;
    }
    return received;
  }

  it('processes a JSON event immediately, even without a newline', () => {
    assert.deepEqual(parseChunks(['{"task_id":42,"event":"task.created"}']), [
      { task_id: 42, event: 'task.created' },
    ]);
  });

  it('uses the text fallback for older versions of the ATS CLI', () => {
    assert.deepEqual(parseChunks(['[10:55:42 AM] task.created\n  Task #42: Fix it\n']), [
      { task_id: 42, event: 'task.created', title: 'Fix it' },
    ]);
  });

  it('keeps JSON and legacy text events in order within a chunk', () => {
    const input = [
      '[11:00:00 AM] task.created',
      '  Task #1: First',
      '{"task_id":2}',
      'task.created Task #3: Third',
      '{"task_id":4}',
      'task.created Task #5: Fifth',
      '',
    ].join('\n');
    assert.deepEqual(parseChunks([input]).map(e => e.task_id), [1, 2, 3, 4, 5]);
  });

  it('ignores startup noise, invalid objects and non-created text events', () => {
    const input = 'Connected\n{not JSON}\ntask.updated\nTask #23: Updated\n';
    assert.deepEqual(parseChunks([input]), []);
  });

  it('preserves adjacent compact text events and waits for a complete title', () => {
    const first = parseWatchOutput('task.created Task #1: First\ntask.created Task #2: Sec');
    assert.deepEqual(first.events.map(e => e.title), ['First']);
    const second = parseWatchOutput(first.remaining + 'ond\ntask.created Task #3: Third\n');
    assert.deepEqual(second.events.map(e => e.title), ['Second', 'Third']);
  });

  it('keeps braces, escaped quotes and backslashes in titles at every split point', () => {
    const events = [
      { task_id: 1, title: 'Unclosed { and "quote"', payload: { note: 'end }' } },
      { task_id: 2, title: 'Unopened } with slash \\ and a quote "' },
      { task_id: 3, title: 'Ends in a backslash \\' },
      { task_id: 4, title: 'task.created Task #99: this is title text }' },
      { task_id: 5, title: 'Next event' },
    ];
    const input = events.map(e => JSON.stringify(e)).join('');
    for (let i = 1; i < input.length; i++) {
      assert.deepEqual(parseChunks([input.slice(0, i), input.slice(i)]), events, 'split at ' + i);
    }
    assert.deepEqual(parseChunks([...input]), events);
  });

  it('preserves JSON-looking titles and unpaired braces in the text fallback', () => {
    const input = [
      '[11:00:00 AM] task.created',
      '  Task #1: Fix {brace} handling',
      'task.created Task #2: Literal {"task_id": 99}',
      'task.created Task #3: Unmatched {',
      '{"task_id":4,"title":"Next event"}',
      '',
    ].join('\r\n');
    const tasks = parseChunks([...input]);
    assert.deepEqual(tasks.map(e => e.task_id), [1, 2, 3, 4]);
    assert.deepEqual(tasks.map(e => e.title), [
      'Fix {brace} handling', 'Literal {"task_id": 99}', 'Unmatched {', 'Next event',
    ]);
  });

  it('retains pretty-printed JSON across multiple chunks', () => {
    const task = { task_id: 1, title: '}\\', payload: { note: 'quote " and unmatched {' } };
    assert.deepEqual(parseChunks([...JSON.stringify(task, null, 2)]), [task]);
  });

  it('does not emit a text event embedded in incomplete JSON', () => {
    const input = '{"event":"task.created","title":"task.created Task #9: text }","task_id":1}';
    assert.deepEqual(parseChunks([...input]), [JSON.parse(input)]);
  });

  it('decodes UTF-8 across byte boundaries and flushes the final text line', async () => {
    const stream = new PassThrough();
    const tasks = [];
    readWatchEvents(stream, task => tasks.push(task));
    const input = '{"task_id":1,"title":"café }"}\ntask.created Task #2: 🧩';
    for (const byte of Buffer.from(input)) stream.write(Buffer.of(byte));
    stream.end();
    await once(stream, 'end');
    assert.deepEqual(tasks.map(e => e.title), ['café }', '🧩']);
  });
});

// ─── Streaming simulation ────────────────────────────────────────────

describe('streaming: incremental buffer accumulation', () => {

  it('handles JSON split across multiple chunks', () => {
    const chunks = ['{"task_id":', '42,"event":', '"task.created"}'];
    let buffer = '';
    let allEvents = [];

    for (const chunk of chunks) {
      buffer += chunk;
      const { events, remaining } = parseJsonObjects(buffer);
      allEvents.push(...events);
      buffer = remaining;
    }

    assert.equal(allEvents.length, 1);
    assert.equal(allEvents[0].task_id, 42);
    assert.equal(buffer, '');
  });

  it('handles multiple JSON objects arriving in small chunks', () => {
    const full = '{"id":1}{"id":2}{"id":3}';
    const chunkSize = 5;
    let buffer = '';
    let allEvents = [];

    for (let i = 0; i < full.length; i += chunkSize) {
      buffer += full.slice(i, i + chunkSize);
      const { events, remaining } = parseJsonObjects(buffer);
      allEvents.push(...events);
      buffer = remaining;
    }

    assert.equal(allEvents.length, 3);
    assert.equal(allEvents[0].id, 1);
    assert.equal(allEvents[1].id, 2);
    assert.equal(allEvents[2].id, 3);
    assert.equal(buffer, '');
  });

  it('handles human-readable event split across chunks', () => {
    const chunk1 = '[10:55:42 AM] task.created\n';
    const chunk2 = '  Task #500: Test json watch\n';
    let buffer = '';
    let allEvents = [];

    buffer += chunk1;
    let result = parseHumanReadable(buffer);
    allEvents.push(...result.events);
    // First chunk alone won't have the Task # line yet, but the regex looks
    // at a 3-line window — it might not match yet. Depends on buffer state.
    // In any case, accumulate.
    if (result.events.length === 0) {
      // Keep full buffer
    } else {
      buffer = result.remaining;
    }

    buffer += chunk2;
    result = parseHumanReadable(buffer);
    allEvents.push(...result.events);
    buffer = result.remaining;

    assert.equal(allEvents.length, 1);
    assert.equal(allEvents[0].task_id, 500);
    assert.equal(allEvents[0].title, 'Test json watch');
  });
});
