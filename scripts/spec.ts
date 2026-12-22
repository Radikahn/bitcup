#!/usr/bin/env bun
/**
 * Looks things up in Bitbucket's API spec without reading the whole file.
 *   bun scripts/spec.ts pullrequests/{pull_request_id}/merge   endpoints whose path contains this
 *   bun scripts/spec.ts --tag Pipelines                        every endpoint with a tag
 *   bun scripts/spec.ts --schema pipeline_step                 the fields of a definition
 * One matching endpoint prints in full; several print as a list.
 */
import spec from '../spec/bitbucket.swagger.json';

type Json = any;
const paths = spec.paths as Json;
const definitions = spec.definitions as Json;
const [first = '', second = ''] = process.argv.slice(2);

const refName = (s: Json) => s?.$ref?.split('/').pop();
const typeOf = (s: Json): string =>
  refName(s) ?? (s?.enum ? s.enum.map((e: string) => JSON.stringify(e)).join(' | ') : s?.type === 'array' ? `${typeOf(s.items)}[]` : s?.properties ? `{ ${Object.keys(s.properties).join(', ')} }` : (s?.type ?? 'unknown'));
function fields(schema: Json): Record<string, Json> {
  const s = schema?.$ref ? definitions[refName(schema)] : schema;
  return Object.assign({}, ...(s?.allOf ?? []).map(fields), s?.properties);
}
const describe = (schema: Json) =>
  Object.entries(fields(schema))
    .map(([k, v]) => `  ${k}: ${typeOf(v)}${v.description ? `  // ${v.description.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`)
    .join('\n');

if (first === '--schema') {
  const names = Object.keys(definitions).filter((n) => n === second);
  if (!names.length) console.log(`Similar: ${Object.keys(definitions).filter((n) => n.includes(second)).join(', ') || 'none'}`);
  for (const n of names) console.log(`${n}\n${describe(definitions[n])}`);
} else {
  const hits = Object.entries(paths).flatMap(([p, ops]: [string, Json]) =>
    Object.entries(ops)
      .filter(([m, op]: [string, Json]) => m !== 'parameters' && (first === '--tag' ? op.tags?.includes(second) : p.includes(first)))
      .map(([m, op]) => ({ m: m.toUpperCase(), p, op: op as Json, shared: ops.parameters ?? [] })),
  );
  const exact = hits.filter((h) => h.p.endsWith(first));
  const full = first !== '--tag' && (exact.length ? exact : hits).length <= 4 ? (exact.length ? exact : hits) : [];
  if (!full.length) for (const h of hits) console.log(`${h.m.padEnd(6)} ${h.p}${h.op.deprecated ? '  (deprecated)' : ''}  ${h.op.summary ?? ''}`);
  for (const { m, p, op, shared } of full) {
    console.log(`\n${m} ${p}${op.deprecated ? '  (DEPRECATED)' : ''}\n${op.description ?? ''}\nScopes: ${JSON.stringify(op.security?.flatMap((s: Json) => s.oauth2 ?? []))}`);
    for (const a of [...(op.parameters ?? []), ...shared]) {
      if (a.in === 'body') console.log(`body ${typeOf(a.schema)}\n${describe(a.schema)}`);
      else if (a.in !== 'path') console.log(`${a.in} ${a.name}: ${a.description?.replace(/\s+/g, ' ') ?? ''}`);
    }
    for (const [status, r] of Object.entries(op.responses) as [string, Json][]) console.log(`${status}: ${r.schema ? typeOf(r.schema) : '(no body)'}  ${r.description?.replace(/\s+/g, ' ').slice(0, 160) ?? ''}`);
  }
}
