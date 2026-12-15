import {checkQuery, queryEndpoint, discover, lookupTerms, rowsToTriples, neighborhoodQuery} from './sparql.js';
import {searchTerms, makeQuery, summarize} from './model.js';
import {renderGraph, table} from './graph.js';
import {findPaths} from './paths.js';
import {createPathPlayer} from './player.js';

const $ = id => document.getElementById(id);
let config = null, lastGeneratedQuery = '', busy = false, lastExecution = null, generatedTopics = [];
const player = createPathPlayer();
const fields = ['endpoint','username','password','modelUrl','model','apiKey'];

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
  if (message) $('error').scrollIntoView({block:'nearest'});
}
function setBusy(value, message = '') {
  busy = value;
  for (const id of ['ask','runQuery','runGraph','runPath']) $(id).disabled = value;
  $('progress').textContent = message;
}
function progress(message) { $('progress').textContent = message; }
function settingsVisible(value) {
  $('settings').hidden = !value;
  $('settingsToggle').setAttribute('aria-expanded',String(value));
}
function parseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('请输入完整的 HTTP 或 HTTPS URL。'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.hash)
    throw new Error('URL 必须使用 HTTP 或 HTTPS，且不能包含凭据或片段。');
  return url;
}
function originPattern(url) { return url.protocol + '//' + url.hostname + '/*'; }

async function loadConfig() {
  const [local, session] = await Promise.all([
    chrome.storage.local.get('kgConfig'), chrome.storage.session.get('kgSecrets')
  ]);
  if (local.kgConfig?.endpoint) {
    config = {...local.kgConfig,...(session.kgSecrets || {})};
    for (const id of fields) if (config[id] != null) $(id).value = config[id];
    settingsVisible(false);
  } else settingsVisible(true);
}
$('settingsToggle').addEventListener('click',() => settingsVisible($('settings').hidden));
$('settingsForm').addEventListener('submit',async e => {
  e.preventDefault();
  $('settingsStatus').textContent = '';
  try {
    const values = Object.fromEntries(fields.map(id => [id, $(id).value.trim()]));
    const endpoint = parseUrl(values.endpoint), model = parseUrl(values.modelUrl);
    if (!values.model) throw new Error('请输入模型名称。');
    const origins = [...new Set([originPattern(endpoint),originPattern(model)])];
    // Request during the submit gesture so the browser can show its permission dialog.
    const granted = await chrome.permissions.request({origins});
    if (!granted) throw new Error('未获得站点访问权限，连接未保存。');
    const {password,apiKey,...publicConfig} = values;
    await chrome.storage.local.set({kgConfig:publicConfig});
    await chrome.storage.session.set({kgSecrets:{password,apiKey}});
    config = values;
    $('settingsStatus').textContent = '已保存。';
    showError('');
    settingsVisible(false);
  } catch (err) { $('settingsStatus').textContent = err.message; }
});

function displayResult(result) {
  const wrap = $('tableWrap');
  wrap.replaceChildren();
  wrap.hidden = result.form !== 'SELECT';
  if (result.form === 'SELECT') {
    const vars = result.data.head.vars;
    const rows = result.data.results.bindings.slice(0,200);
    table(wrap,vars,rows.map(r => vars.map(v => r[v]?.value || '')));
    if (result.data.results.bindings.length > 200) {
      const p = document.createElement('p'); p.className = 'hint'; p.textContent = '表格仅显示前 200 行。'; wrap.append(p);
    }
    return '查询返回 ' + result.data.results.bindings.length + ' 行。';
  }
  if (result.form === 'ASK') return result.data.boolean ? '是（true）。' : '否（false）。';
  return '查询返回 ' + result.triples.length + ' 条三元组。';
}
function draw(triples, description, paths = []) {
  player.reset();
  const stats = renderGraph(triples,paths);
  if (paths.length) player.attach(stats,paths);
  $('graphInfo').textContent = description + ' · 显示 ' + stats.edges + ' / ' + stats.total +
    ' 条三元组，' + stats.nodes + ' 个节点。悬停关系查看谓词，点击节点查看信息。';
}
async function loadPaths(config, pathQuery) {
  if (!lastExecution) return;
  draw(lastExecution.triples,lastExecution.description);
  if (!pathQuery) {
    $('pathStatus').textContent = '请填写路径证据查询。';
    return;
  }
  $('pathStatus').textContent = '正在读取路径证据…';
  try {
    if (checkQuery(pathQuery) !== 'SELECT') throw new Error('路径证据查询必须为 SELECT。');
    const witness = await queryEndpoint(config,pathQuery);
    const {result,triples,description,topics} = lastExecution;
    const paths = findPaths(witness.data.results.bindings,result,triples,topics);
    draw(triples,description,paths);
    $('pathStatus').textContent = paths.length ?
      '路径由 KG 返回的匹配关系组成。最终用金色突出显示，可选择路径并重播。' :
      '未找到与答案匹配的完整路径。可查看路径证据查询，或检查 Topic 和 Answer 是否为实体。';
  } catch (err) {
    $('pathStatus').textContent = '路径证据查询未完成。' + err.message;
  }
}
async function execute(config, query, graphQuery, question, pathQuery = '', topics = []) {
  const result = await queryEndpoint(config,query);
  lastExecution = null;
  $('pathDetails').hidden = false;
  $('pathQuery').value = pathQuery;
  $('pathStatus').textContent = '';
  $('results').hidden = false;
  const fallback = displayResult(result);
  $('answer').textContent = fallback;
  $('neighborDetails').hidden = true;
  const direct = result.form === 'CONSTRUCT' ? result.triples :
    result.form === 'SELECT' ? rowsToTriples(result.data.results.bindings) : [];
  let triples = direct, description = '主查询返回的子图';
  if (direct.length || result.form === 'CONSTRUCT') {
    // The main query already supplies triples.
  } else {
    let gq = graphQuery;
    description = '与问题对应的子图查询结果';
    if (!gq && result.form === 'SELECT') {
      gq = neighborhoodQuery(result.data.results.bindings);
      description = '结果中资源的有限一跳邻域';
    }
    if (gq) {
      $('neighborDetails').hidden = false;
      $('neighborQuery').value = gq;
      try {
        if (checkQuery(gq) !== 'CONSTRUCT') throw new Error('子图查询必须为 CONSTRUCT。');
        const graphResult = await queryEndpoint(config,gq);
        triples = graphResult.triples;
      } catch (err) {
        description = '子图查询未完成。' + err.message;
      }
    } else description = '此查询没有返回可展示的子图';
  }
  draw(triples,description);
  lastExecution = {result,triples,description,topics};
  if (pathQuery) await loadPaths(config,pathQuery);
  else $('pathStatus').textContent = '此查询没有提供可播放的实体路径。';
  if (question && config.modelUrl) {
    progress('正在整理回答…');
    try { $('answer').textContent = await summarize(config,question,result); }
    catch (err) { $('answer').textContent = fallback + '\n回答整理失败：' + err.message; }
  }
}

$('questionForm').addEventListener('submit',async e => {
  e.preventDefault();
  if (busy) return;
  const question = $('question').value.trim();
  if (!question) return;
  if (!config) { settingsVisible(true); showError('请先保存连接设置。'); return; }
  showError('');
  $('results').hidden = true;
  player.reset();
  lastExecution = null;
  setBusy(true,'正在提取检索词…');
  try {
    const terms = await searchTerms(config,question);
    progress('正在读取图谱结构与实体…');
    const [schema,matches] = await Promise.all([discover(config),lookupTerms(config,terms)]);
    progress('正在生成 SPARQL…');
    const generated = await makeQuery(config,question,schema,matches);
    lastGeneratedQuery = generated.query;
    generatedTopics = [...new Set(matches.map(m => m.iri))];
    $('query').value = generated.query;
    $('neighborQuery').value = generated.graphQuery;
    $('results').hidden = false;
    $('answer').textContent = '正在执行查询…';
    $('tableWrap').hidden = true;
    $('neighborDetails').hidden = !generated.graphQuery;
    draw([],'等待查询结果');
    progress('正在执行查询…');
    await execute(config,generated.query,generated.graphQuery,question,generated.pathQuery,generatedTopics);
    progress('完成。');
  } catch (err) {
    progress('');
    if (!$('results').hidden) $('answer').textContent = '查询未完成，可编辑 SPARQL 后重试。';
    showError(err.message || '请求失败。');
  } finally { setBusy(false,$('progress').textContent); }
});

$('runQuery').addEventListener('click',async () => {
  if (busy || !config) return;
  showError('');
  const query = $('query').value.trim();
  // An edited answer query may no longer match the generated graph query.
  const graphQuery = query === lastGeneratedQuery ? $('neighborQuery').value.trim() : '';
  const pathQuery = query === lastGeneratedQuery ? $('pathQuery').value.trim() : '';
  setBusy(true,'正在执行查询…');
  try {
    await execute(config,query,graphQuery,$('question').value.trim(),pathQuery,
      query === lastGeneratedQuery ? generatedTopics : []);
    progress('完成。');
  } catch (err) { progress(''); showError(err.message); }
  finally { setBusy(false,$('progress').textContent); }
});
$('runGraph').addEventListener('click',async () => {
  if (busy || !config) return;
  showError('');
  setBusy(true,'正在执行子图查询…');
  try {
    const query = $('neighborQuery').value.trim();
    if (checkQuery(query) !== 'CONSTRUCT') throw new Error('子图查询必须为 CONSTRUCT。');
    const result = await queryEndpoint(config,query);
    draw(result.triples,'手动执行的子图查询结果');
    if (lastExecution) {
      lastExecution.triples = result.triples;
      lastExecution.description = '手动执行的子图查询结果';
    }
    $('pathStatus').textContent = '子图已更新，可重新提取路径。';
    progress('完成。');
  } catch (err) { progress(''); showError(err.message); }
  finally { setBusy(false,$('progress').textContent); }
});
$('runPath').addEventListener('click',async () => {
  if (busy || !config || !lastExecution) return;
  setBusy(true,'正在提取路径…');
  try { await loadPaths(config,$('pathQuery').value.trim()); }
  finally { setBusy(false); }
});
$('copyQuery').addEventListener('click',async () => {
  try { await navigator.clipboard.writeText($('query').value); progress('查询已复制。'); }
  catch { showError('无法复制，请手动选择查询文本。'); }
});
loadConfig().catch(err => showError(err.message));
