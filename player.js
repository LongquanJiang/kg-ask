import {entityName} from './paths.js';

export function createPathPlayer() {
  const el = id => document.getElementById(id);
  const panel = el('pathPlayer'), select = el('pathSelect'), play = el('pathPlay');
  const next = el('pathNext'), range = el('pathProgress'), stepText = el('pathStep');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paths = [], graph = null, index = 0, stage = 0, timer = null, observer = null;
  const max = () => paths[index] ? paths[index].steps.length + 2 : 0;
  function stop() {
    if (timer !== null) clearTimeout(timer);
    if (observer) observer.disconnect();
    observer = null;
    timer = null;
    play.textContent = stage >= max() ? '重播' : '播放';
  }
  function update() {
    const path = paths[index];
    if (!path || !graph) return;
    graph.setStage(path,stage);
    range.max = String(max()); range.value = String(stage);
    const label = stage === 0 ? 'Topic' : stage <= path.steps.length ?
      '关系 ' + stage + ' / ' + path.steps.length : stage === max() ? '完整路径' : 'Answer';
    stepText.textContent = label;
    range.setAttribute('aria-valuetext',label);
    next.disabled = stage >= max();
  }
  function schedule() {
    if (stage >= max()) { stop(); return; }
    play.textContent = '暂停';
    timer = setTimeout(() => {
      timer = null; stage++; update(); schedule();
    },700);
  }
  function begin() {
    stop();
    if (stage >= max()) stage = 0;
    update(); schedule();
  }
  function autoPlayWhenVisible() {
    const target = el('graph');
    if (!('IntersectionObserver' in window)) { schedule(); return; }
    observer = new IntersectionObserver(entries => {
      if (!observer) return;
      if (entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= .25)) {
        observer.disconnect(); observer = null;
        schedule();
      }
    }, {threshold:.25});
    observer.observe(target);
  }
  function reset() {
    stop(); paths = []; graph = null; index = 0; stage = 0;
    panel.hidden = true; select.replaceChildren();
  }
  function choose() {
    stop(); index = Number(select.value); stage = reduced.matches ? max() : 0;
    update();
    if (!reduced.matches) autoPlayWhenVisible();
    else stop();
  }
  function attach(newGraph,newPaths) {
    reset();
    if (!newPaths.length) return;
    graph = newGraph; paths = newPaths;
    paths.forEach((path,i) => {
      const option = document.createElement('option');
      option.value = String(i);
      option.textContent = (i+1) + '. ' + entityName(path.topic) + ' → ' + entityName(path.answer) +
        ' · ' + path.steps.length + ' 跳';
      select.append(option);
    });
    panel.hidden = false; select.value = '0'; choose();
  }
  play.addEventListener('click',() => { if (timer !== null) stop(); else begin(); });
  next.addEventListener('click',() => { stop(); stage = Math.min(max(),stage+1); update(); stop(); });
  range.addEventListener('input',() => { stop(); stage = Number(range.value); update(); stop(); });
  select.addEventListener('change',choose);
  reduced.addEventListener('change',() => {
    if (reduced.matches && paths.length) { stop(); stage = max(); update(); stop(); }
  });
  return {reset,attach};
}
