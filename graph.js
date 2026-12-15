import {termKey, edgeKey} from './paths.js';
const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}) {
  const el = document.createElementNS(NS,tag);
  for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,String(v));
  return el;
}
const key = termKey;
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
export function renderGraph(triples, paths = []) {
  const host = document.querySelector('#graph');
  const info = document.querySelector('#nodeInfo');
  const detail = document.querySelector('#triples');
  host.replaceChildren();
  info.textContent = '点击节点查看完整信息。';
  // Keep the selected paths visible even when the graph exceeds the display limit.
  const ordered = [...paths.flatMap(p => p.steps.map(s => s.triple)), ...triples];
  const unique = [...new Map(ordered.map(t => [edgeKey(t),t])).values()];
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
    return {nodes:0,edges:0,total:unique.length,setStage:() => {}};
  }
  const width = 900, height = Math.max(360, Math.min(540, 300 + nodes.size * 3));
  const canvas = svg('svg',{viewBox:'0 0 ' + width + ' ' + height,role:'img','aria-label':'RDF 节点与关系图'});
  const defs = svg('defs'), marker = svg('marker',{id:'arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto'});
  marker.append(svg('path',{d:'M 0 0 L 10 5 L 0 10 z',fill:'#76909e'})); defs.append(marker);
  for (const [id,color] of [['arrowPath','#087f91'],['arrowFinal','#b36a12']]) {
    const m = svg('marker',{id,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:5,markerHeight:5,orient:'auto'});
    m.append(svg('path',{d:'M 0 0 L 10 5 L 0 10 z',fill:color})); defs.append(m);
  }
  canvas.append(defs);
  const edgeElements = new Map(), nodeElements = new Map();
  const list = [...nodes.values()];
  list.forEach((n,i) => {
    const ring = list.length <= 12 ? 0 : i % 2;
    const count = list.length <= 12 ? list.length : Math.ceil((list.length - ring) / 2);
    const index = list.length <= 12 ? i : Math.floor(i / 2);
    const angle = 2 * Math.PI * index / count - Math.PI / 2 + ring * .12;
    const scale = list.length === 1 ? 0 : ring ? .61 : 1;
    n.x = width / 2 + Math.cos(angle) * (width / 2 - 100) * scale;
    n.y = height / 2 + Math.sin(angle) * (height / 2 - 50) * scale;
    n.baseX = n.x; n.baseY = n.y;
  });
  function edgeShape(sk,ok) {
    const a = nodes.get(sk), b = nodes.get(ok);
    const dx = b.x-a.x, dy = b.y-a.y, dist = Math.hypot(dx,dy) || 1;
    let d;
    if (sk === ok) d = 'M ' + (a.x-8) + ' ' + (a.y-10) + ' C ' + (a.x-45) + ' ' + (a.y-65) + ' ' + (a.x+45) + ' ' + (a.y-65) + ' ' + (a.x+8) + ' ' + (a.y-10);
    else d = 'M ' + (a.x+dx/dist*13) + ' ' + (a.y+dy/dist*13) + ' L ' + (b.x-dx/dist*16) + ' ' + (b.y-dy/dist*16);
    return {d,x:(a.x+b.x)/2,y:(a.y+b.y)/2-9};
  }
  for (const {sk,ok,p} of edges) {
    const a = nodes.get(sk), b = nodes.get(ok);
    const {d,x,y} = edgeShape(sk,ok);
    const path = svg('path',{d,class:'graph-edge',pathLength:1,stroke:'#91a7b3','stroke-width':1.4,fill:'none','marker-end':'url(#arrow)'});
    const label = svg('text',{class:'edge-label',x,y,'text-anchor':'middle','font-size':11});
    label.textContent = crop(short(p),24);
    edgeElements.set(edgeKey([a.term,p,b.term]),{path,label,sk,ok});
    const title = svg('title'); title.textContent = full(p); path.append(title); canvas.append(path);
    canvas.append(label);
  }
  for (const [k,n] of nodes) {
    const group = svg('g',{class:'node graph-node',tabindex:0,role:'button','aria-label':full(n.term)});
    nodeElements.set(k,group);
    group.append(svg('circle',{cx:n.x,cy:n.y,r:12,fill:n.term.type === 'uri' ? '#167580' : '#bd8132',stroke:'white','stroke-width':2}));
    const label = svg('text',{x:n.x,y:n.y+25,'text-anchor':'middle','font-size':11,fill:'#243b4a',stroke:'#f5f8fa','stroke-width':3,'paint-order':'stroke'});
    label.textContent = crop(labels.get(k) || short(n.term),20); group.append(label);
    const badge = svg('text',{class:'path-badge',x:n.x,y:n.y-20,'text-anchor':'middle','font-size':11,'font-weight':700});
    group.append(badge);
    const show = () => {
      const related = unique.filter(t => key(t[0]) === k || key(t[2]) === k);
      info.textContent = full(n.term) + ' · ' + related.length + ' 条关联三元组';
    };
    group.addEventListener('click',show);
    group.addEventListener('keydown',e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } });
    canvas.append(group);
  }
  host.append(canvas);
  let laidOutPath = null;
  function layoutPath(path) {
    if (laidOutPath === path) return;
    laidOutPath = path;
    const route = path ? [path.topic,...path.steps.map(s => s.to)].map(key) : [];
    const routeSet = new Set(route);
    const other = [...nodes.keys()].filter(k => !routeSet.has(k));
    route.forEach((k,i) => {
      const n = nodes.get(k);
      if (!n) return;
      n.x = 90 + (width-180) * i / Math.max(1,route.length-1);
      n.y = height / 2;
    });
    other.forEach((k,i) => {
      const n = nodes.get(k);
      if (!path) { n.x = n.baseX; n.y = n.baseY; return; }
      const count = Math.ceil((other.length - i%2)/2);
      n.x = 55 + (width-110) * (Math.floor(i/2)+.5) / count;
      n.y = i%2 ? height * .82 : height * .18;
    });
    for (const [k,n] of nodes) {
      nodeElements.get(k).setAttribute('transform','translate(' + (n.x-n.baseX) + ' ' + (n.y-n.baseY) + ')');
    }
    for (const {path:el,label,sk,ok} of edgeElements.values()) {
      const {d,x,y} = edgeShape(sk,ok);
      el.setAttribute('d',d); label.setAttribute('x',x); label.setAttribute('y',y);
    }
  }
  function setStage(path,stage) {
    const active = Boolean(path && stage >= 0);
    layoutPath(path);
    const final = active && stage >= path.steps.length + 2;
    canvas.classList.toggle('path-active',active);
    canvas.classList.toggle('path-final',final);
    for (const {path:el,label} of edgeElements.values()) {
      el.classList.remove('path-visible','path-current','path-reverse');
      label.classList.remove('path-visible');
    }
    for (const el of nodeElements.values()) {
      el.classList.remove('path-visible','path-current','path-topic','path-answer');
      el.querySelector('.path-badge').textContent = '';
    }
    if (!active) return;
    const markNode = (term,role,current) => {
      const el = nodeElements.get(key(term));
      if (!el) return;
      el.classList.add('path-visible');
      if (current) el.classList.add('path-current');
      if (role) {
        el.classList.add('path-' + role);
        el.querySelector('.path-badge').textContent = role === 'topic' ? 'Topic' : 'Answer';
      }
    };
    markNode(path.topic,'topic',stage === 0);
    path.steps.forEach((step,i) => {
      if (stage < i+1) return;
      const edge = edgeElements.get(edgeKey(step.triple));
      if (edge) {
        const el = edge.path;
        el.classList.add('path-visible');
        edge.label.classList.add('path-visible');
        if (stage === i+1) {
          el.classList.add('path-current');
          if (step.reverse) el.classList.add('path-reverse');
        }
      }
      markNode(step.to,null,stage === i+1);
    });
    if (stage >= path.steps.length+1) markNode(path.answer,'answer',stage === path.steps.length+1);
  }
  return {nodes:nodes.size,edges:edges.length,total:unique.length,setStage};
}
