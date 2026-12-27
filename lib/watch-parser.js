// Objects can be adjacent, pretty-printed or split across stdout chunks.
// Only count structural braces outside JSON strings.
function objectEnd(buffer, start) {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < buffer.length; i++) {
    const char = buffer[i];
    if (quoted && char === '\\') {
      i++; // Consume the escaped character, including a quote or another backslash.
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && char === '{') {
      depth++;
    } else if (!quoted && char === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

// The CLI also prints "task.created" and "Task #42: title" on one or two lines.
// Wait for the newline so a split title cannot be emitted early.
export function parseHumanReadable(buffer) {
  const events = [];
  const lines = buffer.split('\n');
  let consumed = 0;
  let waiting = false;
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const header = line.match(/^(?:\[[^\]]+\]\s*|Event:\s*)?task\.created\b\s*(.*)$/);
    if (!header && !waiting) continue;
    const body = header ? header[1] : line;
    waiting = !body;
    const match = body.match(/^Task #(\d+):\s*(.*)$/);
    if (!match) continue;
    events.push({ task_id: Number(match[1]), title: match[2], event: 'task.created' });
    consumed = i + 1;
  }
  if (!consumed) return { events, remaining: buffer };
  while (consumed < lines.length - 1 && !lines[consumed].trim()) consumed++;
  return { events, remaining: lines.slice(consumed).join('\n') };
}

export function parseJsonObjects(buffer, { includeText = false } = {}) {
  const events = [];
  let consumed = 0;
  let scan = 0;
  while (scan < buffer.length) {
    const start = buffer.indexOf('{', scan);
    if (start === -1) break;

    // A human-readable task title can itself contain JSON or unmatched braces.
    const before = buffer.slice(scan, start);
    const prefix = before.slice(before.lastIndexOf('\n') + 1);
    if (/Task #\d+:/.test(prefix)) {
      const newline = buffer.indexOf('\n', start);
      if (newline === -1) break;
      scan = newline + 1;
      continue;
    }

    const end = objectEnd(buffer, start);
    if (end === -1) {
      // Skip an unmatched brace in a log line before a later event.
      const newline = buffer.indexOf('\n', start);
      if (prefix.trim() && newline !== -1) {
        scan = newline + 1;
        continue;
      }
      break;
    }
    scan = end;
    let event;
    try {
      event = JSON.parse(buffer.slice(start, end));
    } catch {
      continue;
    }
    if (includeText && start > consumed) {
      events.push(...parseHumanReadable(buffer.slice(consumed, start)).events);
    }
    events.push(event);
    consumed = end;
  }

  const tail = buffer.slice(consumed);
  if (!includeText) return { events, remaining: tail };
  const text = parseHumanReadable(tail);
  events.push(...text.events);
  return { events, remaining: trimBuffer(text.remaining) };
}

export function parseWatchOutput(buffer) {
  return parseJsonObjects(buffer, { includeText: true });
}

// Bound the unprocessed tail without jumping into a nested payload or title.
export function trimBuffer(buffer, maxLength = 10000) {
  if (buffer.length <= maxLength) return buffer;
  const start = buffer.indexOf('{');
  return start > 0 && buffer.length - start <= maxLength ? buffer.slice(start) : '';
}

// Both initial subscriptions and reconnects use the same UTF-8 decoder and parser.
export function readWatchEvents(stdout, onEvent) {
  let buffer = '';
  function accept(chunk) {
    const { events, remaining } = parseWatchOutput(buffer + chunk);
    buffer = remaining;
    for (const event of events) onEvent(event);
  }
  stdout.setEncoding('utf8');
  stdout.on('data', accept);
  stdout.on('end', () => accept('\n'));
}
