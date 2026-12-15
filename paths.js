// Paths are built only from triples returned by the endpoint's witness query.
export function termKey(t) {
  return JSON.stringify([t.type,t.value,t['xml:lang'] || t.suffix || '',t.datatype || '']);
}
export function edgeKey(triple) { return triple.map(termKey).join('|'); }
export function entityName(t) {
  const part = t.value.split(/[/#]/).filter(Boolean).pop() || t.value;
  try { return decodeURIComponent(part); } catch { return part; }
}
function isEntity(t) { return t?.type === 'uri' && typeof t.value === 'string'; }

export function findPaths(rows, answerResult, graphTriples, topicIris = []) {
  const answers = new Set();
  if (answerResult.form === 'SELECT') {
    for (const row of answerResult.data.results.bindings) {
      // Only a named answer entity can be matched to the witness query.
      if (isEntity(row.answer)) answers.add(termKey(row.answer));
    }
  } else if (answerResult.form === 'ASK' && !answerResult.data.boolean) return [];
  else {
    for (const [s,,o] of graphTriples) {
      if (isEntity(s)) answers.add(termKey(s));
      if (isEntity(o)) answers.add(termKey(o));
    }
  }
  const groups = new Map();
  const knownTopics = new Set(topicIris);
  for (const row of rows) {
    const {topic,answer,s,p,o,trace} = row;
    if (!trace?.value || ![topic,answer,s,p,o].every(isEntity) || !answers.has(termKey(answer))) continue;
    if (knownTopics.size && !knownTopics.has(topic.value)) continue;
    const start = termKey(topic), end = termKey(answer);
    if (start === end) continue;
    const id = JSON.stringify([start,end,trace.value]);
    if (!groups.has(id)) groups.set(id,{topic,answer,edges:new Map()});
    const triple = [s,p,o];
    groups.get(id).edges.set(edgeKey(triple),triple);
  }
  const paths = [], seenPaths = new Set();
  for (const {topic,answer,edges} of groups.values()) {
    const adjacency = new Map();
    const add = (from,to,triple,reverse) => {
      const k = termKey(from);
      if (!adjacency.has(k)) adjacency.set(k,[]);
      adjacency.get(k).push({from,to,triple,reverse});
    };
    for (const triple of edges.values()) {
      add(triple[0],triple[2],triple,false);
      add(triple[2],triple[0],triple,true);
    }
    const target = termKey(answer), start = termKey(topic);
    const queue = [{node:start,steps:[]}], visited = new Set([start]);
    for (let i=0; i<queue.length; i++) {
      const {node,steps} = queue[i];
      if (node === target) {
        const id = JSON.stringify([start,target,steps.map(s => edgeKey(s.triple))]);
        if (!seenPaths.has(id)) { seenPaths.add(id); paths.push({topic,answer,steps}); }
        break;
      }
      if (steps.length >= 6) continue;
      for (const step of adjacency.get(node) || []) {
        const next = termKey(step.to);
        if (!visited.has(next)) { visited.add(next); queue.push({node:next,steps:[...steps,step]}); }
      }
    }
  }
  return paths.sort((a,b) => a.steps.length-b.steps.length).slice(0,5);
}
