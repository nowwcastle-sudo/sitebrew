// Browser side of the built-in pieces (open-now, hours-week, tabs, order-total). It is sitebrew's script, inlined into every design
// page by runtime.mjs. Each piece works on markup sitebrew already wrote, so a page with no script is still true and readable.
export const PIECE_RUNTIME = String.raw`
function now(tz){var W={Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6,Sun:0},d=0,h=0,m=0;
new Intl.DateTimeFormat('en-US',{timeZone:tz,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).forEach(function(x){if(x.type==='weekday')d=W[x.value];if(x.type==='hour')h=+x.value;if(x.type==='minute')m=+x.value});return{d:d,t:h*60+m}}
function each(sel,fn){var n=document.querySelectorAll(sel);for(var i=0;i<n.length;i++){try{fn(n[i])}catch(e){}}}
function openNow(el){var c=JSON.parse(el.getAttribute('data-sb-open-config')),x=now(c.timeZone),d=x.d,t=x.t,w=c.week,td=w[d];
function ck(v){var h=Math.floor(v/60),m=('0'+v%60).slice(-2);if(c.clock12)return(h%12||12)+':'+m+(h>=12&&h<24?' pm':' am');return('0'+h).slice(-2)+':'+m}var s='';
if(c.unlisted&&c.unlisted.indexOf(d)>=0)return;
if(td&&t>=td[0]&&t<td[1])s=c.text.open.replace('{time}',ck(td[1]));else if(td&&t<td[0])s=c.text.before.replace('{time}',ck(td[0]));
else for(var k=1;k<=7;k++){var nd=(d+k)%7;if(w[nd]){s=(td?c.text.closed:c.text.dayoff).replace('{day}',k===1?c.text.tomorrow:c.days[nd]).replace('{time}',ck(w[nd][0]));break}}
if(s)el.textContent=s}
function hoursWeek(el){var c=JSON.parse(el.getAttribute('data-sb-hours-config')),r=el.querySelector('[data-day="'+now(c.timeZone).d+'"]');if(r){r.setAttribute('data-today','');r.setAttribute('aria-current','date')}}
function tabs(host){var list=host.querySelector('[role=tablist]');if(!list)return;var tabs=[].slice.call(list.querySelectorAll('[role=tab]')),
panels=tabs.map(function(t){return document.getElementById(t.getAttribute('aria-controls'))});
function show(at,focus){tabs.forEach(function(t,k){var on=k===at;t.setAttribute('aria-selected',on?'true':'false');t.tabIndex=on?0:-1;if(panels[k])panels[k].hidden=!on});if(focus)tabs[at].focus()}
list.hidden=false;show(0);
list.addEventListener('click',function(e){var t=e.target.closest('[role=tab]');if(t)show(tabs.indexOf(t))});
list.addEventListener('keydown',function(e){var at=tabs.indexOf(document.activeElement);if(at<0)return;var k=e.key,
to=k==='ArrowRight'||k==='ArrowDown'?(at+1)%tabs.length:k==='ArrowLeft'||k==='ArrowUp'?(at+tabs.length-1)%tabs.length:k==='Home'?0:k==='End'?tabs.length-1:-1;
if(to>=0){e.preventDefault();show(to,true)}})}
function order(host){var c=JSON.parse(host.getAttribute('data-sb-order-config')),ul=host.querySelector('ul');if(!ul||host.querySelector('[data-order-total]'))return;
var qty=c.rows.map(function(){return 0}),outs=[];
function fmt(cents){var p=(cents/100).toFixed(c.decimals).split('.');if(c.grouping)p[0]=p[0].replace(/\B(?=(\d{3})+(?!\d))/g,',');return c.prefix+p.join('.')+c.suffix}
function make(tag,text){var e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e}
var total=make('output',fmt(0));
function sum(){var s=0;qty.forEach(function(q,k){s+=q*c.rows[k].cents});total.textContent=fmt(s)}
[].forEach.call(ul.children,function(li,k){var row=c.rows[k];if(row.cents===null)return;var box=make('span');box.setAttribute('role','group');box.setAttribute('aria-label',c.text.quantity+': '+row.title);
function step(by,label,sign){var b=make('button',sign);b.type='button';b.setAttribute('aria-label',label+': '+row.title);b.addEventListener('click',function(){qty[k]=Math.max(0,Math.min(99,qty[k]+by));outs[k].textContent=qty[k];li.setAttribute('data-qty',qty[k]);sum()});return b}
var out=make('output','0');outs[k]=out;box.appendChild(step(-1,c.text.less,'\u2212'));box.appendChild(out);box.appendChild(step(1,c.text.more,'+'));li.appendChild(box)});
var line=make('p');line.setAttribute('data-order-total','');line.appendChild(make('span',c.text.total));line.appendChild(document.createTextNode(' '));total.setAttribute('aria-live','polite');line.appendChild(total);
host.appendChild(line);host.appendChild(make('p',host.closest('form[data-sb-form]')?c.text.noteForm:c.text.note))}
function orderSummary(form){var o=form.querySelector('[data-sb-order-config]');if(!o)return '';var L=[];[].forEach.call(o.querySelectorAll('li[data-qty]'),function(li){if(+li.getAttribute('data-qty')>0)L.push(li.firstChild.textContent+' x '+li.getAttribute('data-qty'))});var t=o.querySelector('[data-order-total] output');return L.length?L.join(', ')+' / '+(t?t.textContent:''):''}
function checklist(host){var boxes=host.querySelectorAll('input[type=checkbox]'),bar=host.querySelector('[data-sb-checklist-bar]'),out=bar&&bar.querySelector('output'),print=bar&&bar.querySelector('[data-sb-print]');if(!bar)return;bar.hidden=false;
function upd(){var n=0;[].forEach.call(boxes,function(b){if(b.checked)n++});out.textContent=n+' / '+boxes.length}
host.addEventListener('change',upd);if(print)print.addEventListener('click',function(){window.print()})}
function menu(host){var d=host.querySelector('details[data-sb-menu]');if(!d||!window.matchMedia)return;var m=matchMedia('(min-width:720px)');function s(){d.open=m.matches;host.toggleAttribute('data-sb-wide',m.matches)}s();if(m.addEventListener)m.addEventListener('change',s)}
function pieces(){each('[data-sb-open-config]',openNow);each('[data-sb-hours-config]',hoursWeek);each('[data-sb-piece="tabs"]',tabs);each('[data-sb-order-config]',order);each('[data-sb-piece="checklist"]',checklist);each('[data-sb-piece="menu"]',menu)}`
