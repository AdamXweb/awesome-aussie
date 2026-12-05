export function status(row) {
  return (row.Status?.value ?? row.Status) || '(blank)';
}

function groupBy(rows, identity) {
  const groups = new Map();
  for (const row of rows) {
    const value = identity(row);
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value).push(row);
  }
  return groups;
}

function originalId(row) {
  return String(row['Airtable record ID'] ?? '').trim();
}

function documentedArchive(row) {
  const reason = row['Public decision reason'];
  const date = row['Reviewed on'];
  const evidence = row['Public evidence URL'];
  if (status(row) !== 'Archived' || typeof reason !== 'string' || !reason.trim()) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(date);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) return false;
  if (typeof evidence !== 'string' || !/^https?:\/\//i.test(evidence.trim()) || !URL.canParse(evidence)) return false;
  const url = new URL(evidence);
  return !url.username && !url.password;
}

export function reconcile(source, imported, key, details = false) {
  const counts = {
    matchedByRecordId: 0, matchedByName: 0, matchingNameAndStatus: 0, matchingStatusAfterRename: 0,
    documentedArchives: 0, changedStatus: 0, airtableOnly: 0, baserowOnly: 0,
    ambiguousAirtableRows: 0, ambiguousBaserowRows: 0,
  };
  const differences = [];
  const nameOf = row => String(row[key] ?? '').normalize('NFC').trim().toLowerCase();

  function report(difference, left, right, decision) {
    if (!details) return;
    const identify = row => ({ id: row.id, name: row[key] ?? '', status: status(row) });
    differences.push({
      difference, airtable: left.map(identify), baserow: right.map(row => {
        const item = identify(row);
        if (originalId(row)) item.airtableRecordId = originalId(row);
        return item;
      }), ...(decision && { decision }),
    });
  }

  function comparePair(left, right) {
    if (status(left) !== status(right)) {
      if (key === 'Provider' && documentedArchive(right)) {
        counts.documentedArchives++;
        report('documented archive', [left], [right], {
          reason: right['Public decision reason'], date: right['Reviewed on'], evidence: right['Public evidence URL'],
        });
      } else {
        counts.changedStatus++;
        report('different status', [left], [right]);
      }
    } else if (nameOf(left) !== nameOf(right)) {
      counts.matchingStatusAfterRename++;
      report('different name', [left], [right]);
    } else {
      counts.matchingNameAndStatus++;
    }
  }

  function ambiguous(left, right) {
    counts.ambiguousAirtableRows += left.length;
    counts.ambiguousBaserowRows += right.length;
    report('ambiguous identity', left, right);
  }

  // Reserve every claimed ID, even an orphan or a duplicate. A name must
  // never be allowed to override an explicit (possibly incorrect) identity.
  const sourcesById = new Map(source.map(row => [row.id, row]));
  const claims = groupBy(imported.filter(originalId), originalId);
  for (const [id, right] of claims) {
    const left = sourcesById.get(id);
    if (right.length > 1) {
      ambiguous(left ? [left] : [], right);
    } else if (!left) {
      counts.baserowOnly++;
      report('unknown Airtable record ID', [], right);
    } else {
      counts.matchedByRecordId++;
      comparePair(left, right[0]);
    }
  }

  // Imports without original IDs can use a name only if it is unique in
  // both full tables, including rows already accounted for by ID.
  const sourceNames = groupBy(source, nameOf);
  const importedNames = groupBy(imported, nameOf);
  for (const name of [...new Set([...sourceNames.keys(), ...importedNames.keys()])].sort()) {
    const allLeft = sourceNames.get(name) ?? [];
    const allRight = importedNames.get(name) ?? [];
    const left = allLeft.filter(row => !claims.has(row.id));
    const right = allRight.filter(row => !originalId(row));
    if (!left.length && !right.length) continue;
    if (!name || allLeft.length > 1 || allRight.length > 1 || (right.length && allLeft.length && !left.length)) {
      ambiguous(left, right);
    } else if (!left.length) {
      counts.baserowOnly++;
      report('only in Baserow', [], right);
    } else if (!right.length) {
      counts.airtableOnly++;
      report('only in Airtable', left, []);
    } else {
      counts.matchedByName++;
      comparePair(left[0], right[0]);
    }
  }
  return details ? { ...counts, differences } : counts;
}
