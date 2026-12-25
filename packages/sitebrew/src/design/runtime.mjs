// The only script a design page gets. It is ours, not the agent's: it turns a <form data-sb-form="contact">
// into an honest mail or POST submission and says what happened.
import { PIECE_RUNTIME } from './piece-runtime.mjs'
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

export function designRuntime({ mailto, endpoint, locale, brandName, preview = false }) {
  const ko = /^ko/i.test(locale ?? '')
  const text = ko
    ? { subject: '[홈페이지 문의] ', mail: '메일 앱이 열렸어요. 메일 앱에서 보내기를 눌러야 문의가 전달돼요.', sent: '문의를 보냈어요.', fail: '보내지 못했어요. 잠시 뒤 다시 시도하거나 메일로 보내 주세요.', none: '문의를 받을 메일 주소가 아직 없어요.', noMail: '메일 앱이 열리지 않았나요? 아래 내용을 복사해 직접 보내 주세요.', copy: '복사해서 보낼 문의 내용', preview: '미리보기라서 여기서는 보내지 않아요. 만든 사이트에서 보낼 수 있어요.' }
    : { subject: '[Website inquiry] ', mail: 'Your mail app opened. Press send there to deliver your message.', sent: 'Your message was sent.', fail: 'Could not send. Try again later or email us.', none: 'No inbox is set up for this form yet.', noMail: 'Mail app did not open? Copy this and send it yourself.', copy: 'Your message, to copy and send', preview: 'Preview only: nothing is sent from here. The finished site sends it.' }
  const config = { preview, to: mailto ?? null, endpoint: endpoint ?? null, text, brand: brandName ?? '' }
  return `(function(){var C=${scriptJson(config)};
function fallback(f,body){var o=f.querySelector('[data-sb-form-fallback]');if(o)o.remove();var d=document.createElement('details');d.setAttribute('data-sb-form-fallback','');var s=document.createElement('summary');s.textContent=C.text.noMail;var t=document.createElement('textarea');t.readOnly=true;t.rows=7;t.value=C.to+'\\n\\n'+body;t.setAttribute('aria-label',C.text.copy);d.appendChild(s);d.appendChild(t);f.appendChild(d)}
function status(f,msg){var s=f.querySelector('[data-sb-form-status]')||f.parentNode.querySelector('[data-sb-form-status]');if(!s){s=document.createElement('p');s.setAttribute('data-sb-form-status','');f.appendChild(s)}s.setAttribute('role','status');s.textContent=msg}
${PIECE_RUNTIME}
try{pieces()}catch(e){}
document.addEventListener('submit',function(e){var f=e.target.closest&&e.target.closest('form[data-sb-form]');if(!f)return;e.preventDefault();
if(C.preview){status(f,C.text.preview);return}
var d={};new FormData(f).forEach(function(v,k){d[k]=String(v)});var os=orderSummary(f);if(os)d.order=os;
if(C.endpoint){fetch(C.endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)}).then(function(r){status(f,r.ok?C.text.sent:C.text.fail)},function(){status(f,C.text.fail)});return}
if(!C.to){status(f,C.text.none);return}
var body=Object.keys(d).map(function(k){return k+': '+d[k]}).join('\\n');
location.href='mailto:'+C.to+'?subject='+encodeURIComponent(C.text.subject+C.brand)+'&body='+encodeURIComponent(body);status(f,C.text.mail);fallback(f,body)});})();`
}
