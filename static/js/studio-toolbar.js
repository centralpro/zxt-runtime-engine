/** Compact, progressively enhanced global search; no third-party runtime. */
(() => {
 const toolbar=document.querySelector('[data-toolbar]'); if(!toolbar)return;
 const open=toolbar.querySelector('[data-search-open]'),close=toolbar.querySelector('[data-search-close]'),field=toolbar.querySelector('[data-global-search]'),form=toolbar.querySelector('.toolbar-search'),results=toolbar.querySelector('[data-global-results]'),status=toolbar.querySelector('[data-search-status]'),links=toolbar.querySelector('[data-search-links]'),appearance=toolbar.querySelector('details');
 let index=null, pending=null, generation=0;
 const load=()=>{if(index)return Promise.resolve(index);if(!pending)pending=fetch('/search-index.json').then(r=>{if(!r.ok)throw Error('search');return r.json();}).then(data=>index=data).finally(()=>pending=null);return pending;};
 async function search(){const current=++generation,q=field.value.trim().toLocaleLowerCase();links.replaceChildren();if(!q){status.textContent='输入关键词，找到一篇记录。';return;}status.textContent='正在查找…';try{const data=await load();if(current!==generation)return;const matches=data.filter(p=>[p.title,p.description,...p.tags,p.category].join(' ').toLocaleLowerCase().includes(q));status.textContent=matches.length?`找到 ${matches.length} 篇记录`:'暂时没有匹配的记录，换个关键词试试。';matches.slice(0,6).forEach(p=>{const a=document.createElement('a'),meta=document.createElement('small');a.href=p.url;a.target='_blank';a.rel='noopener noreferrer';meta.textContent=p.tags.slice(0,2).join(' / ')||p.category;a.append(meta,document.createTextNode(p.title));links.append(a);});}catch(_){if(current===generation)status.textContent='搜索暂时不可用，可以打开全部文章继续浏览。';}}
 function show(){toolbar.classList.add('search-open');appearance.open=false;form.hidden=false;results.hidden=false;open.setAttribute('aria-expanded','true');field.focus();search();}
 function hide(restore=true){++generation;toolbar.classList.remove('search-open');form.hidden=true;results.hidden=true;open.setAttribute('aria-expanded','false');if(restore)open.focus();}
 open.addEventListener('click',show);close.addEventListener('click',()=>hide());field.addEventListener('input',search);
 field.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){const a=links.querySelector('a');if(a){e.preventDefault();a.focus();}}else if(e.key==='Enter'){const a=links.querySelector('a');if(a)a.click();}});
 document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(form.hidden)show();else hide();}else if(e.key==='Escape'){if(!form.hidden)hide();if(appearance.open){appearance.open=false;appearance.querySelector('summary').focus();}}});
 document.addEventListener('pointerdown',e=>{if(!toolbar.contains(e.target)){if(!form.hidden)hide(false);appearance.open=false;}});
 document.addEventListener('focusin',e=>{if(!toolbar.contains(e.target)){if(!form.hidden)hide(false);appearance.open=false;}});
})();
