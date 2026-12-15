const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}) {
  const el = document.createElementNS(NS,tag);
  for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,String(v));
  return el;
}
function key(t) { return JSON.stringify([t.type,t.value,t['xml:lang'] || t.suffix || '',t.datatype || '']); }
function short(t) {
  if (t.type === 'bnode') return '_:' + t.value;
  if (t.type !== 'uri') return t.value;
  const part = t.value.split(/[/#]/).filter(Boolean).pop() || t.value;
  try { return decodeURIComponent(part); } catch { return part; }
}
function crop(s,n) { return s.length > n ? s.slice(0,n-1) + '…' : s; }
function full(t) {
  if (t.type === 'uri') return '<' + t.value + '>';
  if (t.type === 'bnode') return '_:' + t.value;
  return JSON.stringify(t.value) + (t.suffix || (t['xml:lang'] ? '@' + t['xml:lang'] : t.datatype ? '^^<' + t.datatype + '>' : ''));
}
export function table(container, headers, rows) {
  container.replaceChildren();
  const el = document.createElement('table');
  const head = el.createTHead().insertRow();
  for (const h of headers) { const th = document.createElement('th'); th.textContent = h; head.append(th); }
  const body = el.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const cell of row) tr.insertCell().textContent = cell ?? '';
  }
  container.append(el);
}
export function renderGraph(triples) {
  const host = document.querySelector('#graph');
  const info = document.querySelector('#nodeInfo');
  const detail = document.querySelector('#triples');
  host.replaceChildren();
  info.textContent = '点击节点查看完整信息。';
  const unique = [...new Map(triples.map(t => [t.map(key).join('|'),t])).values()];
  const labelPredicates = new Set([
    'http://www.w3.org/2000/01/rdf-schema#label',
    'http://www.w3.org/2004/02/skos/core#prefLabel',
    'http://xmlns.com/foaf/0.1/name'
  ]);
  const labels = new Map();
  for (const [s,p,o] of unique) {
    if (labelPredicates.has(p.value) && o.type === 'literal' && !labels.has(key(s))) labels.set(key(s),o.value);
  }
  table(detail,['主体','谓词','客体'],unique.map(t => t.map(full)));
  const nodes = new Map(), edges = [];
  for (const [s,p,o] of unique) {
    const sk = key(s), ok = key(o);
    if (nodes.size + Number(!nodes.has(sk)) + Number(!nodes.has(ok)) > 75 || edges.length >= 100) continue;
    if (!nodes.has(sk)) nodes.set(sk,{term:s});
    if (!nodes.has(ok)) nodes.set(ok,{term:o});
    edges.push({sk,ok,p});
  }
  if (!nodes.size) {
    const empty = document.createElement('p'); empty.className = 'hint'; empty.style.padding = '12px';
    empty.textContent = '没有可显示的三元组。'; host.append(empty);
    return {nodes:0,edges:0,total:unique.length};
  }
  const width = 900, height = Math.max(360, Math.min(540, 300 + nodes.size * 3));
  const canvas = svg('svg',{viewBox:'0 0 ' + width + ' ' + height,role:'img','aria-label':'RDF 节点与关系图'});
  const defs = svg('defs'), marker = svg('marker',{id:'arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto'});
  marker.append(svg('path',{d:'M 0 0 L 10 5 L 0 10 z',fill:'#76909e'})); defs.append(marker); canvas.append(defs);
  const list = [...nodes.values()];
  list.forEach((n,i) => {
    const ring = list.length <= 12 ? 0 : i % 2;
    const count = list.length <= 12 ? list.length : Math.ceil((list.length - ring) / 2);
    const index = list.length <= 12 ? i : Math.floor(i / 2);
    const angle = 2 * Math.PI * index / count - Math.PI / 2 + ring * .12;
    const scale = list.length === 1 ? 0 : ring ? .61 : 1;
    n.x = width / 2 + Math.cos(angle) * (width / 2 - 100) * scale;
    n.y = height / 2 + Math.sin(angle) * (height / 2 - 50) * scale;
  });
  for (const {sk,ok,p} of edges) {
    const a = nodes.get(sk), b = nodes.get(ok);
    const dx = b.x-a.x, dy = b.y-a.y, dist = Math.hypot(dx,dy) || 1;
    let d;
    if (sk === ok) d = 'M ' + (a.x-8) + ' ' + (a.y-10) + ' C ' + (a.x-45) + ' ' + (a.y-65) + ' ' + (a.x+45) + ' ' + (a.y-65) + ' ' + (a.x+8) + ' ' + (a.y-10);
    else d = 'M ' + (a.x+dx/dist*13) + ' ' + (a.y+dy/dist*13) + ' L ' + (b.x-dx/dist*16) + ' ' + (b.y-dy/dist*16);
    const path = svg('path',{d,stroke:'#91a7b3','stroke-width':1.4,fill:'none','marker-end':'url(#arrow)'});
    const title = svg('title'); title.textContent = full(p); path.append(title); canvas.append(path);
  }
  for (const [k,n] of nodes) {
    const group = svg('g',{class:'node',tabindex:0,role:'button','aria-label':full(n.term)});
    group.append(svg('circle',{cx:n.x,cy:n.y,r:12,fill:n.term.type === 'uri' ? '#167580' : '#bd8132',stroke:'white','stroke-width':2}));
    const label = svg('text',{x:n.x,y:n.y+25,'text-anchor':'middle','font-size':11,fill:'#243b4a',stroke:'#f5f8fa','stroke-width':3,'paint-order':'stroke'});
    label.textContent = crop(labels.get(k) || short(n.term),20); group.append(label);
    const show = () => {
      const related = unique.filter(t => key(t[0]) === k || key(t[2]) === k);
      info.textContent = full(n.term) + ' · ' + related.length + ' 条关联三元组';
    };
    group.addEventListener('click',show);
    group.addEventListener('keydown',e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } });
    canvas.append(group);
  }
  host.append(canvas);
  return {nodes:nodes.size,edges:edges.length,total:unique.length};
}
