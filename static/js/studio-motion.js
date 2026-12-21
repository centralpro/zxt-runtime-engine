/** Shared motion and interactions. Native scrolling, progressive enhancement. */
(() => {
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover:hover) and (pointer:fine)');
  const controls = [...document.querySelectorAll('[data-motion-toggle]')];
  const scenes = [...document.querySelectorAll('[data-scene]')];
  const chapters = [...document.querySelectorAll('[data-chapter]')];
  const reveals = [...document.querySelectorAll('[data-reveal], .about-content > *')];
  const reading = document.querySelector('[data-article-body]');
  const bar = document.querySelector('[data-reading-bar]');
  let paused = false, frame = 0;
  try { paused = localStorage.getItem('zxt:motion') === 'paused'; } catch (_) {}
  const enabled = () => !paused && !reduce.matches;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  function update() {
    frame = 0;
    document.body.classList.toggle('has-scrolled', scrollY > 60);
    scenes.forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      const progress = clamp((innerHeight / 2 - (r.top + r.height / 2)) / innerHeight, -1, 1);
      el.style.setProperty('--scene-y', enabled() ? `${progress * 45}px` : '0px');
      el.style.setProperty('--scene-scale', enabled() ? String(1.04 + Math.abs(progress) * .025) : '1');
    });
    if (reading && bar) {
      const r = reading.getBoundingClientRect();
      bar.style.setProperty('--reading-progress', String(clamp(-r.top / Math.max(1,r.height-innerHeight),0,1)));
    }
    if (chapters.length) {
      let active = chapters[0];
      chapters.forEach(el => { if (el.getBoundingClientRect().top < innerHeight * .5) active = el; });
      document.querySelectorAll('.site-nav a[href="/#projects"]').forEach(a => { if(active.id==='projects')a.setAttribute('aria-current','location');else a.removeAttribute('aria-current'); });
      document.querySelectorAll('.chapter-nav a').forEach(a => {
        if (a.hash === `#${active.id}`) a.setAttribute('aria-current','location'); else a.removeAttribute('aria-current');
      });
    }
  }
  function request() { if (!frame && !document.hidden) frame = requestAnimationFrame(update); }
  function sync() {
    root.classList.toggle('motion-paused', !enabled());
    controls.forEach(btn => { btn.textContent = reduce.matches ? '动态已减少' : paused ? '开启动效' : '暂停动效'; btn.disabled = reduce.matches; btn.setAttribute('aria-pressed',String(!enabled())); });
    if (!enabled()) reveals.forEach(el => { el.classList.remove('reveal-pending'); el.classList.add('is-visible'); });
    request();
  }
  controls.forEach(btn => btn.addEventListener('click', () => { paused=!paused; try {localStorage.setItem('zxt:motion',paused?'paused':'on');} catch (_) {} sync(); }));
  reduce.addEventListener('change',sync);
  window.addEventListener('storage',e=>{if(e.key==='zxt:motion'||e.key===null){paused=e.newValue==='paused';sync();}});
  window.addEventListener('scroll',request,{passive:true}); window.addEventListener('resize',request,{passive:true}); document.addEventListener('visibilitychange',request);
  if ('IntersectionObserver' in window) {
    const observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('is-visible');e.target.classList.remove('reveal-pending');observer.unobserve(e.target);}}),{threshold:.08});
    reveals.forEach(el=>{el.setAttribute('data-reveal',''); if(enabled()&&el.getBoundingClientRect().top>innerHeight) el.classList.add('reveal-pending');observer.observe(el);});
    root.classList.add('motion-ready');
  }
  const hero=document.querySelector('.studio-hero');
  if(hero) {
    hero.addEventListener('pointermove',e=>{if(!enabled()||!fine.matches)return;const r=hero.getBoundingClientRect();hero.style.setProperty('--pointer-x',`${(e.clientX/r.width-.5)*14}px`);hero.style.setProperty('--pointer-y',`${((e.clientY-r.top)/r.height-.5)*8}px`);},{passive:true});
    hero.addEventListener('pointerleave',()=>{hero.style.setProperty('--pointer-x','0px');hero.style.setProperty('--pointer-y','0px');});
  }
  document.querySelectorAll('[data-project-deck]').forEach(deck=>{
    const tabs=[...deck.querySelectorAll('[data-project-tab]')], panels=[...deck.querySelectorAll('[data-project-panel]')];
    function indicator(){const t=tabs.find(t=>t.getAttribute('aria-selected')==='true');if(!t)return;const box=t.parentElement;box.style.setProperty('--tab-x',`${t.offsetLeft}px`);box.style.setProperty('--tab-width',`${t.offsetWidth}px`);}
    window.addEventListener('resize',indicator,{passive:true});
    function select(index,focus=false) {tabs.forEach((t,i)=>{t.setAttribute('aria-selected',String(i===index));t.tabIndex=i===index?0:-1;panels[i].hidden=i!==index;});indicator();if(focus)tabs[index].focus();}
    tabs.forEach((t,i)=>{t.addEventListener('click',()=>select(i));t.addEventListener('keydown',e=>{let next=i;if(e.key==='ArrowRight')next=(i+1)%tabs.length;else if(e.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=tabs.length-1;else return;e.preventDefault();select(next,true);});});
    if(tabs.length){deck.classList.add('is-ready');select(0);}
  });
  const strip=document.querySelector('[data-filmstrip]');
  if(strip){
    const frames=[...strip.children],prev=document.querySelector('[data-film-prev]'),next=document.querySelector('[data-film-next]'),count=document.querySelector('[data-film-count]');
    let index=0;
    function refresh(){const left=strip.getBoundingClientRect().left;index=frames.reduce((best,f,i)=>Math.abs(f.getBoundingClientRect().left-left-20)<Math.abs(frames[best].getBoundingClientRect().left-left-20)?i:best,0);prev.disabled=strip.scrollLeft<5;next.disabled=strip.scrollLeft+strip.clientWidth>=strip.scrollWidth-5;if(next.disabled)index=frames.length-1;count.textContent=`${frames.length?index+1:0} / ${frames.length}`;}
    function move(dir){const f=frames[clamp(index+dir,0,frames.length-1)];if(f)strip.scrollBy({left:f.getBoundingClientRect().left-strip.getBoundingClientRect().left-parseFloat(getComputedStyle(strip).paddingLeft),behavior:enabled()?'smooth':'instant'});}
    prev.addEventListener('click',()=>move(-1));next.addEventListener('click',()=>move(1));strip.addEventListener('scroll',refresh,{passive:true});window.addEventListener('resize',refresh);refresh();
  }
  const search=document.querySelector('[data-post-search]');
  if(search){const entries=[...document.querySelectorAll('[data-search-text]')],count=document.querySelector('[data-post-count]'),empty=document.querySelector('[data-post-empty]');function filter(){const q=search.value.trim().toLocaleLowerCase();let total=0;entries.forEach(el=>{const match=el.dataset.searchText.toLocaleLowerCase().includes(q);el.hidden=!match;if(match){total++;el.classList.remove('reveal-pending');el.classList.add('is-visible');}});count.textContent=`${total} 篇`;empty.hidden=total!==0;}search.addEventListener('input',filter);count.textContent=`${entries.length} 篇`;}
  const months=[...document.querySelectorAll('.photos-month')];
  if(months.length&&'IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>{entries.forEach(e=>{if(e.isIntersecting)document.querySelectorAll('.photos-rail__link').forEach(a=>{if(a.hash===`#${e.target.id}`)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');});});},{rootMargin:'-15% 0px -65% 0px'});months.forEach(el=>observer.observe(el));}
  sync();
})();
