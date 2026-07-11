#!/usr/bin/env node
// Shared helper for the worktree-dashboard prompt-logging hooks.
//
// This replaces jq so the hooks need no external JSON tooling — Node is always
// available (it's what runs this package), while jq is not. The hooks
// (log-prompt-start.sh / log-prompt.sh) still handle git, backgrounding, and
// the `claude` summarizer call in bash; they shell out here for the JSON parts.
//
// Subcommands:
//   field <name>            Print top-level string field <name> from JSON on stdin
//   changed-files <path>    Print a JSON array of files edited in the latest turn
//   start-line <branch> <prompt>            Print one {kind:"start"} JSONL entry
//   done-line  <branch> <summary> <files>   Print one {kind:"done"}  JSONL entry
import { readFileSync } from 'fs';

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function parse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

// Files written/edited in the latest turn: Write/Edit/NotebookEdit tool_uses
// that come after the last *human* prompt (a user event whose content is a
// string, or an array containing a text block — i.e. not just a tool_result).
function changedFiles(transcriptPath) {
  let raw;
  try {
    raw = readFileSync(transcriptPath, 'utf8');
  } catch {
    return [];
  }
  const events = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    const e = parse(line);
    if (e) events.push(e);
  }

  let lastHuman = -1;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (!e || e.type !== 'user') continue;
    const content = e.message?.content;
    const isString = typeof content === 'string';
    const hasText = Array.isArray(content) && content.some(c => c?.type === 'text');
    if (isString || hasText) lastHuman = i;
  }

  const files = new Set();
  for (let i = lastHuman + 1; i < events.length; i++) {
    const e = events[i];
    if (!e || e.type !== 'assistant') continue;
    const content = e.message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (c?.type !== 'tool_use') continue;
      if (c.name !== 'Write' && c.name !== 'Edit' && c.name !== 'NotebookEdit') continue;
      const fp = c.input?.file_path;
      if (fp != null) files.add(fp);
    }
  }
  return [...files].sort();
}

const [cmd, ...args] = process.argv.slice(2);

if (cmd === 'field') {
  const obj = parse(readStdin());
  const v = obj?.[args[0]];
  process.stdout.write(v == null ? '' : String(v));
} else if (cmd === 'changed-files') {
  process.stdout.write(JSON.stringify(changedFiles(args[0])));
} else if (cmd === 'start-line') {
  process.stdout.write(
    JSON.stringify({ ts: Date.now(), branch: args[0] ?? '', kind: 'start', prompt: args[1] ?? '' }) + '\n',
  );
} else if (cmd === 'done-line') {
  process.stdout.write(
    JSON.stringify({
      ts: Date.now(),
      branch: args[0] ?? '',
      kind: 'done',
      summary: args[1] ?? '',
      files: parse(args[2]) ?? [],
    }) + '\n',
  );
}
