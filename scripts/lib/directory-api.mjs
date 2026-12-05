const services = {
  airtable: { origin: 'https://api.airtable.com', prefix: 'Bearer', token: 'AIRTABLE_PAT' },
  baserow: { origin: 'https://api.baserow.io', prefix: 'Token', token: 'BASEROW_API_TOKEN' },
};

async function request(service, path, params, { method = 'GET', body, tokenName } = {}) {
  const { origin, prefix } = services[service];
  const token = tokenName || services[service].token;
  if (!process.env[token]) throw new Error(`Set ${token} to read ${service}.`);
  const url = new URL(path, origin);
  url.search = new URLSearchParams(params);
  const response = await fetch(url, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: `${prefix} ${process.env[token]}` },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`${service} ${path} returned HTTP ${response.status}.`);
  return response.json();
}

export async function airtableRows(baseId, tableId, fields) {
  const rows = [];
  const offsets = new Set();
  const seen = new Set();
  let offset;
  do {
    const params = fields.map(field => ['fields[]', field]);
    if (offset) params.push(['offset', offset]);
    const page = await request('airtable', `/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(tableId)}`, params);
    for (const row of page.records) {
      if (seen.has(row.id)) throw new Error('Airtable returned duplicate row IDs. Retry the inventory.');
      seen.add(row.id);
      rows.push({ ...row.fields, id: row.id });
    }
    offset = page.offset;
    if (offset && offsets.has(offset)) throw new Error('Airtable returned a repeated pagination offset.');
    offsets.add(offset);
  } while (offset);
  return rows;
}

export function baserowRequest(path, params, options) {
  return request('baserow', path, params, options);
}

export async function baserowRows(tableId, options) {
  const rows = [];
  let page = 1;
  let expected;
  for (;;) {
    const data = await baserowRequest(`/api/database/rows/table/${encodeURIComponent(tableId)}/`, {
      user_field_names: 'true', size: '200', page: String(page),
    }, options);
    if (expected === undefined) expected = data.count;
    if (!Array.isArray(data.results) || data.count !== expected) throw new Error('Baserow returned an inconsistent page. Retry the export.');
    rows.push(...data.results);
    if (!data.next) break;
    if (!data.results.length || rows.length >= expected) throw new Error('Baserow returned inconsistent pagination.');
    page += 1;
  }
  if (rows.length !== expected || new Set(rows.map(row => row.id)).size !== expected) {
    throw new Error('Baserow export was incomplete or contained duplicate row IDs.');
  }
  return rows;
}
