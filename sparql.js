// Network and RDF helpers. Only read queries are accepted by the UI.
export function checkQuery(query) {
  const clean = query.replace(/#[^\n\r]*|<[^<>"{}|^\\\s]*>|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ' ');
  const words = [...clean.matchAll(/[A-Za-z_][\w-]*/g)]
    .filter(m => clean[m.index - 1] !== ':' && clean[m.index + m[0].length] !== ':' && clean[m.index - 1] !== '?' && clean[m.index - 1] !== '$')
    .map(m => m[0].toUpperCase());
  const form = words.find(w => ['SELECT', 'ASK', 'CONSTRUCT', 'DESCRIBE', 'INSERT', 'DELETE', 'LOAD', 'CLEAR', 'CREATE', 'DROP', 'COPY', 'MOVE', 'ADD', 'WITH'].includes(w));
  if (!['SELECT', 'ASK', 'CONSTRUCT'].includes(form) ||
      words.some(w => ['SERVICE', 'FROM', 'INSERT', 'DELETE', 'LOAD', 'CLEAR', 'CREATE', 'DROP', 'COPY', 'MOVE', 'ADD', 'WITH', 'USING'].includes(w))) {
    throw new Error('仅支持当前 endpoint 上的 SELECT、ASK 和 CONSTRUCT 只读查询；禁止远程 SERVICE、FROM 和更新操作。');
  }
  return form;
}

export function literal(value) {
  return JSON.stringify(String(value));
}

function basic(user, password) {
  const bytes = new TextEncoder().encode(user + ':' + password);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return 'Basic ' + btoa(binary);
}

export async function readLimited(response, max = 3_000_000) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0, result = '';
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new Error('响应超过大小限制，请缩小查询范围。');
    }
    result += decoder.decode(value, {stream:true});
  }
  return result + decoder.decode();
}

export async function queryEndpoint(config, query) {
  const form = checkQuery(query);
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    Accept: form === 'CONSTRUCT' ? 'application/n-triples' : 'application/sparql-results+json'
  };
  if (config.username || config.password) headers.Authorization = basic(config.username || '', config.password || '');
  const response = await fetch(config.endpoint, {
    method:'POST', headers, body:new URLSearchParams({query}).toString(),
    signal:AbortSignal.timeout(45000), redirect:'error', credentials:'omit'
  });
  if (!response.ok) throw new Error('SPARQL endpoint 返回 HTTP ' + response.status + '。请检查地址、权限和查询。');
  const body = await readLimited(response);
  if (form === 'CONSTRUCT') return {form, triples:parseNTriples(body)};
  let data;
  try { data = JSON.parse(body); } catch { throw new Error('Endpoint 未返回 SPARQL JSON。请确认 URL 指向查询接口。'); }
  if (form === 'ASK' && typeof data.boolean !== 'boolean') throw new Error('ASK 响应格式无效。');
  if (form === 'SELECT' && (!Array.isArray(data.head?.vars) || !Array.isArray(data.results?.bindings))) throw new Error('SELECT 响应格式无效。');
  return {form, data};
}

// N-Triples terms: IRI, blank node and escaped literal with optional language/datatype.
export function parseNTriples(text) {
  const term = '(?:<[^>]*>|_:[A-Za-z0-9_][A-Za-z0-9_.-]*|"(?:\\\\.|[^"\\\\])*"(?:@[A-Za-z0-9-]+|\\^\\^<[^>]*>)?)';
  const pattern = new RegExp('^\\s*(' + term + ')\\s+(' + term + ')\\s+(' + term + ')\\s*\\.\\s*(?:#.*)?$');
  const triples = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const match = line.match(pattern);
    if (!match) throw new Error('无法解析 N-Triples 响应；请确认 endpoint 支持 application/n-triples。');
    triples.push(match.slice(1,4).map(parseTerm));
    if (triples.length >= 1000) break;
  }
  return triples;
}

function parseTerm(raw) {
  if (raw.startsWith('<')) return {type:'uri', value:raw.slice(1,-1)};
  if (raw.startsWith('_:')) return {type:'bnode', value:raw.slice(2)};
  const match = raw.match(/^"((?:\\.|[^"\\])*)"(.*)$/);
  let value = match[1];
  try { value = JSON.parse('"' + value + '"'); } catch { /* Keep uncommon RDF escapes visible. */ }
  return {type:'literal', value, suffix:match[2]};
}

export function rowsToTriples(rows) {
  return rows.filter(r => (r.s || r.subject) && (r.p || r.predicate) && (r.o || r.object))
    .map(r => [r.s || r.subject, r.p || r.predicate, r.o || r.object]);
}

export function iri(value) {
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || /[<>"{}|^\\\x00-\x20]/.test(value)) throw new Error('无效的 RDF IRI。');
  return '<' + value + '>';
}

export async function discover(config) {
  const q = 'SELECT DISTINCT ?p WHERE { ?s ?p ?o } LIMIT 100';
  const t = 'SELECT DISTINCT ?type WHERE { ?s a ?type } LIMIT 60';
  const [preds, types] = await Promise.all([queryEndpoint(config,q), queryEndpoint(config,t)]);
  return {
    predicates:preds.data.results.bindings.map(r => r.p?.value).filter(Boolean),
    types:types.data.results.bindings.map(r => r.type?.value).filter(Boolean)
  };
}

export async function lookupTerms(config, terms) {
  const safe = terms.filter(t => typeof t === 'string' && t.trim()).slice(0,6).map(t => literal(t.toLowerCase().slice(0,100)));
  if (!safe.length) return [];
  const q = 'SELECT DISTINCT ?entity ?label WHERE { ?entity ?labelProperty ?label . ' +
    'FILTER(isIRI(?entity) && isLiteral(?label)) ' +
    'FILTER(?labelProperty IN (<http://www.w3.org/2000/01/rdf-schema#label>, <http://www.w3.org/2004/02/skos/core#prefLabel>, <http://xmlns.com/foaf/0.1/name>, <http://schema.org/name>, <https://schema.org/name>)) ' +
    'FILTER(' + safe.map(t => 'CONTAINS(LCASE(STR(?label)), ' + t + ')').join(' || ') + ') } LIMIT 60';
  const res = await queryEndpoint(config,q);
  return res.data.results.bindings.map(r => ({iri:r.entity.value,label:r.label.value}));
}

export function neighborhoodQuery(rows) {
  const uris = [...new Set(rows.flatMap(r => Object.values(r).filter(v => v?.type === 'uri').map(v => v.value)))]
    .filter(v => { try { iri(v); return true; } catch { return false; } }).slice(0,20);
  if (!uris.length) return '';
  return 'CONSTRUCT { ?s ?p ?o } WHERE {\n  VALUES ?focus { ' + uris.map(iri).join(' ') +
    ' }\n  { ?focus ?p ?o . BIND(?focus AS ?s) }\n  UNION\n  { ?s ?p ?focus . BIND(?focus AS ?o) }\n} LIMIT 100';
}
