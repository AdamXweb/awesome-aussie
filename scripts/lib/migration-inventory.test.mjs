import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcile } from './migration-inventory.mjs';

const source = (id, Provider) => ({ id, Provider, Status: 'Submitted' });
const imported = (id, Provider, recordId, status = 'Submitted') => ({
  id, Provider, 'Airtable record ID': recordId, Status: { value: status },
});
const decision = {
  'Public decision reason': 'The product closed.',
  'Reviewed on': '2026-12-03',
  'Public evidence URL': 'https://example.org/closure',
};

test('stable IDs survive renames and duplicate names; legacy imports still use unique names', () => {
  const result = reconcile(
    [source('rec1', 'Same'), source('rec2', 'Same'), source('rec3', 'CAFÉ')],
    [imported(1, 'Same', 'rec2'), imported(2, 'Renamed', 'rec1'), imported(3, ' cafe\u0301 ')],
    'Provider', true,
  );
  assert.equal(result.matchedByRecordId, 2);
  assert.equal(result.matchedByName, 1);
  assert.equal(result.matchingNameAndStatus, 2);
  assert.equal(result.matchingStatusAfterRename, 1);
  assert.deepEqual(result.differences.map(item => item.difference), ['different name']);
  assert.equal(result.differences[0].baserow[0].airtableRecordId, 'rec1');
});

test('orphan and repeated IDs and name collisions cannot produce fallback matches', () => {
  const result = reconcile(
    [source('a', 'A'), source('b', 'B'), source('c', 'C'), source('d', 'C'), source('e', 'E')],
    [imported(1, 'B', 'orphan'), imported(2, 'A', 'a'), imported(3, 'wrong', 'a'),
      imported(4, 'C', 'c'), imported(5, 'C'), imported(6, 'Renamed', 'e'), imported(7, 'E')],
    'Provider', true,
  );
  assert.equal(result.matchedByRecordId, 2);
  assert.equal(result.matchedByName, 0);
  assert.equal(result.airtableOnly, 1);
  assert.equal(result.baserowOnly, 1);
  assert.equal(result.ambiguousAirtableRows, 2);
  assert.equal(result.ambiguousBaserowRows, 4);
  const ambiguousRows = result.differences.filter(item => item.difference === 'ambiguous identity');
  assert.deepEqual(ambiguousRows.flatMap(item => item.baserow.map(row => row.id)).sort(), [2, 3, 5, 7]);
});

test('only provider archives with a complete public decision explain a status change', () => {
  const variants = [
    decision,
    { ...decision, 'Public decision reason': ' ' },
    { ...decision, 'Reviewed on': '2026-02-30' },
    { ...decision, 'Public evidence URL': 'javascript:void(0)' },
    { ...decision, 'Public evidence URL': 'https://user:secret@example.org' },
    { Notes: 'archive reviewed with evidence' },
  ];
  const left = variants.map((_, i) => source('rec' + i, 'Company ' + i));
  const right = variants.map((fields, i) => ({ ...imported(i + 1, left[i].Provider, left[i].id, 'Archived'), ...fields }));
  const result = reconcile(left, right, 'Provider');
  assert.equal(result.documentedArchives, 1);
  assert.equal(result.changedStatus, 5);
  assert.ok(!Object.hasOwn(result, 'differences'));
  const detailed = reconcile(left, right, 'Provider', true);
  assert.deepEqual(detailed.differences[0].decision, {
    reason: 'The product closed.', date: '2026-12-03', evidence: 'https://example.org/closure',
  });
  assert.equal(reconcile(left, right, 'Game').documentedArchives, 0);
});
