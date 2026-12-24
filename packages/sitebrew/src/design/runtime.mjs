// The only script a design page gets. It is ours, not the agent's: it turns a <form data-sb-form="contact">
// into an honest mail or POST submission and says what happened.
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

export function designRuntime({ mailto, endpoint, locale, brandName, preview = false }) {
  const ko = /^ko/i.test(locale ?? '')
  const text = ko
    ? { subject: '[홈페이지 문의] ', mail: '메일 앱이 열렸어요. 메일 앱에서 보내기를 눌러야 문의가 전달돼요.', sent: '문의를 보냈어요.', fail: '보내지 못했어요. 잠시 뒤 다시 시도하거나 메일로 보내 주세요.', none: '문의를 받을 메일 주소가 아직 없어요.', preview: '미리보기라서 여기서는 보내지 않아요. 만든 사이트에서 보낼 수 있어요.' }
    : { subject: '[Website inquiry] ', mail: 'Your mail app opened. Press send there to deliver your message.', sent: 'Your message was sent.', fail: 'Could not send. Try again later or email us.', none: 'No inbox is set up for this form yet.', preview: 'Preview only: nothing is sent from here. The finished site sends it.' }
  const config = { preview, to: mailto ?? null, endpoint: endpoint ?? null, text, brand: brandName ?? '' }
  return `(function(){var C=${scriptJson(config)};
function status(f,msg){var s=f.querySelector('[data-sb-form-status]')||f.parentNode.querySelector('[data-sb-form-status]');if(!s){s=document.createElement('p');s.setAttribute('data-sb-form-status','');f.appendChild(s)}s.setAttribute('role','status');s.textContent=msg}
function pieces(){var W={Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6,Sun:0},n=document.querySelectorAll('[data-sb-open-config]');for(var i=0;i<n.length;i++){var c;try{c=JSON.parse(n[i].getAttribute('data-sb-open-config'))}catch(e){continue}
var d=0,h=0,m=0;new Intl.DateTimeFormat('en-US',{timeZone:c.timeZone,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).forEach(function(x){if(x.type==='weekday')d=W[x.value];if(x.type==='hour')h=+x.value;if(x.type==='minute')m=+x.value});
var t=h*60+m,w=c.week,td=w[d];function ck(v){return('0'+Math.floor(v/60)).slice(-2)+':'+('0'+v%60).slice(-2)}var s='';
if(td&&t>=td[0]&&t<td[1])s=c.text.open.replace('{time}',ck(td[1]));else if(td&&t<td[0])s=c.text.before.replace('{time}',ck(td[0]));
else for(var k=1;k<=7;k++){var nd=(d+k)%7;if(w[nd]){s=(td?c.text.closed:c.text.dayoff).replace('{day}',k===1?c.text.tomorrow:c.days[nd]).replace('{time}',ck(w[nd][0]));break}}
if(s)n[i].textContent=s}}
try{pieces()}catch(e){}
document.addEventListener('submit',function(e){var f=e.target.closest&&e.target.closest('form[data-sb-form]');if(!f)return;e.preventDefault();
if(C.preview){status(f,C.text.preview);return}
var d={};new FormData(f).forEach(function(v,k){d[k]=String(v)});
if(C.endpoint){fetch(C.endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)}).then(function(r){status(f,r.ok?C.text.sent:C.text.fail)},function(){status(f,C.text.fail)});return}
if(!C.to){status(f,C.text.none);return}
var body=Object.keys(d).map(function(k){return k+': '+d[k]}).join('\\n');
location.href='mailto:'+C.to+'?subject='+encodeURIComponent(C.text.subject+C.brand)+'&body='+encodeURIComponent(body);status(f,C.text.mail)});})();`
}
