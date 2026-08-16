import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultDirectory = path.join(repositoryRoot, 'packages/db/migrations');
const defaultExemptions = path.join(repositoryRoot, 'tools/migration-symmetry-exemptions.json');
function normaliseIdentifier(identifier) {
  return identifier.replaceAll('"', '').toLowerCase();
}

function readIdentifier(source, start) {
  let index = start;
  while (/\s/.test(source[index] ?? '')) index += 1;

  const begin = index;
  let quoted = false;
  while (index < source.length) {
    const character = source[index];
    if (character === '"') {
      if (source[index + 1] === '"') {
        index += 2;
        continue;
      }
      quoted = !quoted;
      index += 1;
      continue;
    }
    if (!quoted && !/[A-Za-z0-9_$.]/.test(character)) break;
    index += 1;
  }

  const raw = source.slice(begin, index).trim();
  if (!raw || raw === '"') return null;
  return { name: normaliseIdentifier(raw), end: index };
}

function findDollarTag(source, index) {
  const match = source.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
  return match?.[0] ?? null;
}

/** Remove SQL comments while retaining newlines for useful finding locations. */
export function stripSqlComments(source) {
  let output = '';
  let index = 0;
  let quote = null;
  let dollarTag = null;

  while (index < source.length) {
    if (dollarTag) {
      const close = source.indexOf(dollarTag, index);
      if (close === -1) return output + source.slice(index);
      output += source.slice(index, close + dollarTag.length);
      index = close + dollarTag.length;
      dollarTag = null;
      continue;
    }

    const character = source[index];
    if (quote === "'") {
      output += character;
      if (character === "'" && source[index + 1] === "'") {
        output += source[index + 1];
        index += 2;
      } else {
        if (character === "'") quote = null;
        index += 1;
      }
      continue;
    }
    if (quote === '"') {
      output += character;
      if (character === '"' && source[index + 1] === '"') {
        output += source[index + 1];
        index += 2;
      } else {
        if (character === '"') quote = null;
        index += 1;
      }
      continue;
    }

    if (character === "'") {
      quote = "'";
      output += character;
      index += 1;
      continue;
    }
    if (character === '"') {
      quote = '"';
      output += character;
      index += 1;
      continue;
    }

    const possibleDollarTag = character === '$' ? findDollarTag(source, index) : null;
    if (possibleDollarTag) {
      dollarTag = possibleDollarTag;
      output += dollarTag;
      index += dollarTag.length;
      continue;
    }

    if (character === '-' && source[index + 1] === '-') {
      output += '  ';
      index += 2;
      while (index < source.length && source[index] !== '\n') {
        output += ' ';
        index += 1;
      }
      continue;
    }
    if (character === '/' && source[index + 1] === '*') {
      output += '  ';
      index += 2;
      while (index < source.length) {
        if (source[index] === '*' && source[index + 1] === '/') {
          output += '  ';
          index += 2;
          break;
        }
        output += source[index] === '\n' ? '\n' : ' ';
        index += 1;
      }
      continue;
    }

    output += character;
    index += 1;
  }

  return output;
}

function splitDelimited(source, delimiter) {
  const parts = [];
  let start = 0;
  let index = 0;
  let depth = 0;
  let quote = null;
  let dollarTag = null;

  while (index < source.length) {
    if (dollarTag) {
      const close = source.indexOf(dollarTag, index);
      if (close === -1) break;
      index = close + dollarTag.length;
      dollarTag = null;
      continue;
    }

    const character = source[index];
    if (quote === "'") {
      if (character === "'" && source[index + 1] === "'") index += 2;
      else {
        if (character === "'") quote = null;
        index += 1;
      }
      continue;
    }
    if (quote === '"') {
      if (character === '"' && source[index + 1] === '"') index += 2;
      else {
        if (character === '"') quote = null;
        index += 1;
      }
      continue;
    }
    if (character === "'") {
      quote = "'";
      index += 1;
      continue;
    }
    if (character === '"') {
      quote = '"';
      index += 1;
      continue;
    }
    const possibleDollarTag = character === '$' ? findDollarTag(source, index) : null;
    if (possibleDollarTag) {
      dollarTag = possibleDollarTag;
      index += dollarTag.length;
      continue;
    }
    if (character === '(') depth += 1;
    if (character === ')') depth = Math.max(0, depth - 1);
    if (character === delimiter && depth === 0) {
      parts.push({ text: source.slice(start, index), start });
      start = index + 1;
    }
    index += 1;
  }

  parts.push({ text: source.slice(start), start });
  return parts;
}

export function splitSqlStatements(source) {
  return splitDelimited(source, ';').filter(({ text }) => text.trim().length > 0);
}

function objectKey(kind, name, owner) {
  if (kind === 'column' || kind === 'constraint' || kind === 'trigger') {
    return `${kind}:${owner ?? ''}:${name}`;
  }
  return `${kind}:${name}`;
}

function operation(kind, name, action, options = {}) {
  return {
    action,
    kind,
    name,
    owner: options.owner,
    parent: options.parent,
    replace: options.replace ?? false,
    key: objectKey(kind, name, options.owner),
    line: options.line,
  };
}

function identifierAfter(source, index) {
  return readIdentifier(source, index);
}

function parseCreate(statement, line) {
  const prefix = /^\s*CREATE\s+(OR\s+REPLACE\s+)?(?:(UNIQUE)\s+)?(TABLE|INDEX|VIEW|TYPE|FUNCTION|TRIGGER|SEQUENCE|SCHEMA)\b/i.exec(statement);
  if (!prefix) return { operations: [], a3: [] };

  const replace = Boolean(prefix[1]);
  const kind = prefix[3].toLowerCase();
  let cursor = prefix[0].length;
  if (kind === 'index' && /^\s+CONCURRENTLY\b/i.test(statement.slice(cursor))) {
    cursor += /^\s+CONCURRENTLY\b/i.exec(statement.slice(cursor))[0].length;
  }
  const ifNotExistsMatch = /^\s+IF\s+NOT\s+EXISTS\b/i.exec(statement.slice(cursor));
  const ifNotExists = Boolean(ifNotExistsMatch);
  if (ifNotExists) cursor += ifNotExistsMatch[0].length;

  const identifier = identifierAfter(statement, cursor);
  if (!identifier) return { operations: [], a3: [] };

  let owner;
  let parent;
  if (kind === 'index' || kind === 'trigger') {
    const onMatch = /\bON\s+/i.exec(statement.slice(identifier.end));
    if (onMatch) {
      const table = identifierAfter(statement, identifier.end + onMatch.index + onMatch[0].length);
      owner = table?.name;
    }
  }
  if (kind === 'table') {
    const partitionMatch = /\bPARTITION\s+OF\s+/i.exec(statement.slice(identifier.end));
    if (partitionMatch) {
      const parentIdentifier = identifierAfter(
        statement,
        identifier.end + partitionMatch.index + partitionMatch[0].length,
      );
      parent = parentIdentifier?.name;
    }
  }

  const parsed = {
    operations: [operation(kind, identifier.name, 'create', {
      line,
      owner,
      parent,
      replace,
    })],
    a3: [],
  };
  if (ifNotExists) parsed.a3.push(parsed.operations[0]);
  return parsed;
}

function parseDrop(statement, line) {
  const prefix = /^\s*DROP\s+(TABLE|INDEX|VIEW|TYPE|FUNCTION|TRIGGER|SEQUENCE|SCHEMA)\b/i.exec(statement);
  if (!prefix) return [];

  const kind = prefix[1].toLowerCase();
  let cursor = prefix[0].length;
  if (kind === 'index' && /^\s+CONCURRENTLY\b/i.test(statement.slice(cursor))) {
    cursor += /^\s+CONCURRENTLY\b/i.exec(statement.slice(cursor))[0].length;
  }
  const ifExistsMatch = /^\s+IF\s+EXISTS\b/i.exec(statement.slice(cursor));
  if (ifExistsMatch) cursor += ifExistsMatch[0].length;
  const identifier = identifierAfter(statement, cursor);
  if (!identifier) return [];

  let owner;
  if (kind === 'trigger') {
    const onMatch = /\bON\s+/i.exec(statement.slice(identifier.end));
    if (onMatch) {
      const table = identifierAfter(statement, identifier.end + onMatch.index + onMatch[0].length);
      owner = table?.name;
    }
  }
  return [operation(kind, identifier.name.replace(/\(.*$/, ''), 'drop', { line, owner })];
}

function parseAlter(statement, line) {
  const tablePrefix = /^\s*ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?/i.exec(statement);
  if (!tablePrefix) return { operations: [], a3: [] };
  const table = identifierAfter(statement, tablePrefix[0].length);
  if (!table) return { operations: [], a3: [] };

  const actionsStart = table.end;
  const operations = [];
  const a3 = [];
  for (const { text: action } of splitDelimited(statement.slice(actionsStart), ',')) {
    const addColumn = /^\s*ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?/i.exec(action);
    if (addColumn) {
      const identifier = identifierAfter(action, addColumn[0].length);
      if (identifier) {
        operations.push(operation('column', identifier.name, 'create', { line, owner: table.name }));
        if (/^\s*ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\b/i.test(action)) {
          a3.push(operations.at(-1));
        }
      }
      continue;
    }

    const addConstraint = /^\s*ADD\s+CONSTRAINT\s+(?:IF\s+NOT\s+EXISTS\s+)?/i.exec(action);
    if (addConstraint) {
      const identifier = identifierAfter(action, addConstraint[0].length);
      if (identifier) {
        operations.push(operation('constraint', identifier.name, 'create', { line, owner: table.name }));
        if (/^\s*ADD\s+CONSTRAINT\s+IF\s+NOT\s+EXISTS\b/i.test(action)) {
          a3.push(operations.at(-1));
        }
      }
      continue;
    }

    const dropColumn = /^\s*DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?/i.exec(action);
    if (dropColumn) {
      const identifier = identifierAfter(action, dropColumn[0].length);
      if (identifier) operations.push(operation('column', identifier.name, 'drop', { line, owner: table.name }));
      continue;
    }

    const dropConstraint = /^\s*DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?/i.exec(action);
    if (dropConstraint) {
      const identifier = identifierAfter(action, dropConstraint[0].length);
      if (identifier) operations.push(operation('constraint', identifier.name, 'drop', { line, owner: table.name }));
    }
  }
  return { operations, a3 };
}

function parseStatement(statement, line) {
  const create = parseCreate(statement, line);
  if (create.operations.length > 0 || create.a3.length > 0) return create;
  const alter = parseAlter(statement, line);
  if (alter.operations.length > 0 || alter.a3.length > 0) return alter;
  return { operations: parseDrop(statement, line), a3: [] };
}

function lineAt(source, offset) {
  return source.slice(0, offset).split('\n').length;
}

function sectionOperations(source) {
  const stripped = stripSqlComments(source);
  const operations = [];
  const a3 = [];
  for (const statement of splitSqlStatements(stripped)) {
    const line = lineAt(stripped, statement.start);
    const parsed = parseStatement(statement.text, line);
    operations.push(...parsed.operations);
    a3.push(...parsed.a3);
  }
  return { operations, a3 };
}

export function splitMigration(source, migration) {
  const markers = [];
  const markerPattern = /^[ \t]*--[ \t]+(up|down)[ \t]*$/gim;
  for (const match of source.matchAll(markerPattern)) {
    markers.push({ name: match[1].toLowerCase(), index: match.index, end: match.index + match[0].length });
  }
  if (markers.length !== 2 || markers[0].name !== 'up' || markers[1].name !== 'down') {
    throw new Error(`${migration}: expected exactly one -- up followed by one -- down marker`);
  }
  return {
    up: source.slice(markers[0].end, markers[1].index),
    down: source.slice(markers[1].end),
  };
}

export function parseMigration(source, migration) {
  const sections = splitMigration(source, migration);
  return {
    migration,
    up: sectionOperations(sections.up),
    down: sectionOperations(sections.down),
  };
}

function sameObject(left, right) {
  return left.key === right.key;
}

function isOwnedByDroppedTable(created, downOperations) {
  const owner = created.owner ?? created.parent;
  if (!owner || !['column', 'constraint', 'index', 'trigger', 'table'].includes(created.kind)) return false;
  return downOperations.some((candidate) => candidate.action === 'drop'
    && candidate.kind === 'table'
    && candidate.key === objectKey('table', owner));
}

function displayObject(object) {
  if (object.kind === 'column' || object.kind === 'constraint' || object.kind === 'trigger') {
    return `${object.kind} ${object.owner}.${object.name}`;
  }
  return `${object.kind} ${object.name}`;
}

export function findMigrationFindings(parsed) {
  const findings = [];
  const upOperations = parsed.up.operations;
  const downOperations = parsed.down.operations;

  for (const created of upOperations.filter((item) => item.action === 'create')) {
    const hasDrop = downOperations.some((item) => item.action === 'drop' && sameObject(item, created));
    const hasMatchingReplace = created.replace && downOperations.some((item) => (
      item.action === 'create' && item.replace && sameObject(item, created)
    ));
    if (!hasDrop && !hasMatchingReplace && !isOwnedByDroppedTable(created, downOperations)) {
      findings.push({
        rule: 'A1',
        migration: parsed.migration,
        object: created,
        message: `${displayObject(created)} is created in -- up but not dropped or restored in -- down`,
      });
    }
  }

  for (const dropped of downOperations.filter((item) => item.action === 'drop')) {
    const createdByUp = upOperations.some((item) => item.action === 'create' && sameObject(item, dropped));
    if (!createdByUp) {
      findings.push({
        rule: 'A2',
        migration: parsed.migration,
        object: dropped,
        message: `${displayObject(dropped)} is dropped in -- down but not created in -- up`,
      });
    }
  }

  for (const object of parsed.up.a3) {
    findings.push({
      rule: 'A3',
      migration: parsed.migration,
      object,
      message: `${displayObject(object)} uses IF NOT EXISTS in -- up`,
    });
  }

  return findings;
}

function readExemptions(filePath) {
  const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!Array.isArray(value)) throw new Error(`${filePath}: expected a JSON array`);
  const seen = new Set();
  return value.map((entry, index) => {
    if (!entry || typeof entry !== 'object') throw new Error(`${filePath}[${index}]: expected an object`);
    const { migration, rule, reason, added } = entry;
    if (typeof migration !== 'string' || !/^\d{4}_[a-z0-9_]+$/.test(migration)) {
      throw new Error(`${filePath}[${index}]: invalid migration`);
    }
    if (!['A1', 'A2', 'A3'].includes(rule)) throw new Error(`${filePath}[${index}]: invalid rule`);
    if (typeof reason !== 'string' || reason.trim() === '') throw new Error(`${filePath}[${index}]: missing reason`);
    if (typeof added !== 'string' || added.trim() === '') throw new Error(`${filePath}[${index}]: missing added date`);
    const key = `${migration}:${rule}`;
    if (seen.has(key)) throw new Error(`${filePath}[${index}]: duplicate ${key}`);
    seen.add(key);
    return { migration, rule, reason, added, key };
  });
}

function migrationFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort();
}

function optionsFromArgs(args) {
  const options = { directory: defaultDirectory, exemptions: defaultExemptions };
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--directory' || flag === '--exemptions') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`Usage: node tools/migration-symmetry.mjs [--directory path] [--exemptions path]`);
      options[flag === '--directory' ? 'directory' : 'exemptions'] = path.resolve(process.cwd(), value);
      index += 1;
    } else if (flag === '--help') {
      options.help = true;
    } else {
      throw new Error(`Usage: node tools/migration-symmetry.mjs [--directory path] [--exemptions path]`);
    }
  }
  return options;
}

export function main(args = process.argv.slice(2)) {
  let options;
  try {
    options = optionsFromArgs(args);
    if (options.help) {
      console.log('Usage: node tools/migration-symmetry.mjs [--directory path] [--exemptions path]');
      return 0;
    }

    const files = migrationFiles(options.directory);
    if (files.length === 0) throw new Error(`${options.directory}: no .sql migrations found`);
    const parsed = files.map((file) => parseMigration(
      fs.readFileSync(path.join(options.directory, file), 'utf8'),
      path.basename(file, '.sql'),
    ));
    const findings = parsed.flatMap(findMigrationFindings);
    const exemptions = readExemptions(options.exemptions);
    const exemptionKeys = new Set(exemptions.map((entry) => entry.key));
    const applied = findings.filter((finding) => exemptionKeys.has(`${finding.migration}:${finding.rule}`));
    const remaining = findings.filter((finding) => !exemptionKeys.has(`${finding.migration}:${finding.rule}`));
    const appliedKeys = new Set(applied.map((finding) => `${finding.migration}:${finding.rule}`));
    const unused = exemptions.filter((entry) => !appliedKeys.has(entry.key));

    if (remaining.length > 0 || unused.length > 0) {
      if (remaining.length > 0) {
        console.error('Migration symmetry violations:');
        for (const finding of remaining) {
          console.error(`- ${finding.rule} ${finding.migration}: ${finding.message}`);
        }
      }
      if (unused.length > 0) {
        console.error('Unused migration symmetry exemptions:');
        for (const entry of unused) console.error(`- ${entry.migration}/${entry.rule}`);
      }
      return 1;
    }

    const exemptionMessage = applied.length === 0
      ? 'no exemptions'
      : `${applied.length} exemption${applied.length === 1 ? '' : 's'} (${applied.map((finding) => `${finding.migration}/${finding.rule}`).join(', ')})`;
    console.log(`Migration symmetry passed: ${files.length} migrations; ${exemptionMessage}.`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main();
}
