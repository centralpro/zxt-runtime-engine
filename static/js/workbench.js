(()=>{
const $=s=>document.querySelector(s)
const dialog=$('#info2')
for(const b of document.querySelectorAll('[data-info]'))b.onclick=()=>{
 dialog.querySelector('div').replaceChildren($('#detail'+b.dataset.info).content.cloneNode(true))
 dialog.showModal()
}
$('#close2').onclick=()=>dialog.close()
dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
$('#switch2').onclick=e=>{
 const more=$('#more2')
 more.hidden=!more.hidden
 e.target.textContent=more.hidden?'查看全部作品　＋':'收起作品　−'
 e.target.setAttribute('aria-expanded',!more.hidden)
}
const tabs=[...document.querySelectorAll('.filters2 button')],rows=[...document.querySelectorAll('.row2')]
let filter=0,expanded=false
function showRows(){
 let count=0
 for(const row of rows){
 const match=!filter||row.dataset.tags.split('|').includes(tabs[filter].textContent)
 row.hidden=!match||(++count>5&&!expanded)
 }
 $('#expand2').setAttribute('aria-expanded',String(expanded))
 $('#expand2').hidden=count<=5
 $('#expand2').textContent=expanded?'收起 ↑':'展开更多 ↓'
}
tabs.forEach((b,i)=>b.onclick=()=>{
 filter=i;expanded=false
 tabs.forEach(t=>t.setAttribute('aria-pressed',t===b))
 showRows()
})
$('#expand2').onclick=()=>{expanded=!expanded;showRows();if(!expanded)$('#latest-posts').scrollIntoView()}
showRows()
const parts=[...document.querySelectorAll('#projects,#latest-posts,#field')]
function markSection(){
 for (const section of parts){
 const el=document.querySelector('.site-nav a[href$="#'+section.id+'"]')
 if(!el)continue
 const rect=section.getBoundingClientRect()
 if(rect.top<innerHeight*.5&&rect.bottom>innerHeight*.5)el.setAttribute('aria-current','location')
 else el.removeAttribute('aria-current')
 }
}
window.addEventListener('scroll',markSection,{passive:true})
markSection()
})()
