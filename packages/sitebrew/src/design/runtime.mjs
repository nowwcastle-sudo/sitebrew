// The only script a design page gets. It is ours, not the agent's: it turns a <form data-sb-form="contact">
// into an honest mail or POST submission and says what happened.
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

export function designRuntime({ mailto, endpoint, locale, brandName }) {
  const ko = /^ko/i.test(locale ?? '')
  const text = ko
    ? { subject: '[홈페이지 문의] ', mail: '메일 앱이 열렸어요. 메일 앱에서 보내기를 눌러야 문의가 전달돼요.', sent: '문의를 보냈어요.', fail: '보내지 못했어요. 잠시 뒤 다시 시도하거나 메일로 보내 주세요.', none: '문의를 받을 메일 주소가 아직 없어요.' }
    : { subject: '[Website inquiry] ', mail: 'Your mail app opened. Press send there to deliver your message.', sent: 'Your message was sent.', fail: 'Could not send. Try again later or email us.', none: 'No inbox is set up for this form yet.' }
  const config = { to: mailto ?? null, endpoint: endpoint ?? null, text, brand: brandName ?? '' }
  return `(function(){var C=${scriptJson(config)};
function status(f,msg){var s=f.querySelector('[data-sb-form-status]')||f.parentNode.querySelector('[data-sb-form-status]');if(!s){s=document.createElement('p');s.setAttribute('data-sb-form-status','');f.appendChild(s)}s.setAttribute('role','status');s.textContent=msg}
function pieces(){var n=document.querySelectorAll('[data-sb-open-config]');for(var i=0;i<n.length;i++){var c;try{c=JSON.parse(n[i].getAttribute('data-sb-open-config'))}catch(e){continue}
var p=new Intl.DateTimeFormat('en-GB',{timeZone:c.timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()),h=0,m=0;p.forEach(function(x){if(x.type==='hour')h=+x.value;if(x.type==='minute')m=+x.value});
var t=h*60+m;n[i].textContent=t>=c.open&&t<c.close?c.text.open:t<c.open?c.text.before:c.text.closed}}
try{pieces()}catch(e){}
document.addEventListener('submit',function(e){var f=e.target.closest&&e.target.closest('form[data-sb-form]');if(!f)return;e.preventDefault();
var d={};new FormData(f).forEach(function(v,k){d[k]=String(v)});
if(C.endpoint){fetch(C.endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)}).then(function(r){status(f,r.ok?C.text.sent:C.text.fail)},function(){status(f,C.text.fail)});return}
if(!C.to){status(f,C.text.none);return}
var body=Object.keys(d).map(function(k){return k+': '+d[k]}).join('\\n');
location.href='mailto:'+C.to+'?subject='+encodeURIComponent(C.text.subject+C.brand)+'&body='+encodeURIComponent(body);status(f,C.text.mail)});})();`
}
