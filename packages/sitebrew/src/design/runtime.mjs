// The only script a design page gets. It is ours, not the agent's: it turns a <form data-sb-form="contact">
// into an honest mail or POST submission and says what happened.
import { PIECE_RUNTIME } from './piece-runtime.mjs'
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

export function designRuntime({ mailto, endpoint, accessKey, locale, brandName, preview = false, timeoutMs = 15000 }) {
  const ko = /^ko/i.test(locale ?? '')
  const text = ko
    ? { subject: '[홈페이지 문의] ', mail: '메일 앱이 열렸어요. 메일 앱에서 보내기를 눌러야 문의가 전달돼요.', sending: '보내는 중이에요…', sent: '문의를 보냈어요.', fail: '보내지 못했어요. 쓰신 내용은 그대로 있어요. 잠시 뒤 다시 시도하거나 메일로 보내 주세요.', none: '문의를 받을 메일 주소가 아직 없어요.', noMail: '메일 앱이 열리지 않았나요? 아래 내용을 복사해 직접 보내 주세요.', copy: '복사해서 보낼 문의 내용', preview: '미리보기라서 여기서는 보내지 않아요. 만든 사이트에서 보낼 수 있어요.', required: '빠진 칸이 있어요. 채워 주세요: ' }
    : { subject: '[Website inquiry] ', mail: 'Your mail app opened. Press send there to deliver your message.', sending: 'Sending…', sent: 'Your message was sent.', fail: 'Could not send. What you wrote is still here. Try again later or email us.', none: 'No inbox is set up for this form yet.', noMail: 'Mail app did not open? Copy this and send it yourself.', copy: 'Your message, to copy and send', preview: 'Preview only: nothing is sent from here. The finished site sends it.', required: 'Please fill in: ' }
  const config = { preview, to: mailto ?? null, endpoint: endpoint ?? null, accessKey: accessKey ?? null, text, brand: brandName ?? '', timeoutMs }
  return `(function(){var C=${scriptJson(config)};
function fallback(f,body){var o=f.querySelector('[data-sb-form-fallback]');if(o)o.remove();var d=document.createElement('details');d.setAttribute('data-sb-form-fallback','');var s=document.createElement('summary');s.textContent=C.text.noMail;var t=document.createElement('textarea');t.readOnly=true;t.rows=7;t.value=C.to+'\\n\\n'+body;t.setAttribute('aria-label',C.text.copy);d.appendChild(s);d.appendChild(t);f.appendChild(d)}
function status(f,msg){var s=f.querySelector('[data-sb-form-status]')||f.parentNode.querySelector('[data-sb-form-status]');if(!s){s=document.createElement('p');s.setAttribute('data-sb-form-status','');f.appendChild(s)}s.setAttribute('role','status');s.textContent=msg}
${PIECE_RUNTIME}
try{pieces()}catch(e){}
// A field marked aria-required but not required is not stopped by the browser: an empty form went out. A group (radios, checkboxes sharing a name, or a
// container with role radiogroup/group) is satisfied by one checked box, so no group demands every box.
function missing(f){var out=[],seen={};f.querySelectorAll('[aria-required="true"]').forEach(function(el){if(el.disabled||el.type==='hidden'||el.hasAttribute('required'))return;
if(!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)){var g=el.querySelectorAll('input[type=radio],input[type=checkbox]');if(g.length&&![].some.call(g,function(x){return x.checked}))out.push(g[0]);return}
var t=(el.type||'').toLowerCase(),n=el.name;
if(t==='radio'||t==='checkbox'){if(n){if(seen[n])return;seen[n]=1;var g2=f.querySelectorAll('input[type='+t+']');var same=[].filter.call(g2,function(x){return x.name===n});if(![].some.call(same,function(x){return x.checked}))out.push(same[0]);return}if(!el.checked)out.push(el);return}
if(!String(el.value||'').trim())out.push(el)});return out}
function label(el){var l=el.id&&el.ownerDocument.querySelector('label[for="'+el.id+'"]');l=l||el.closest('label');var g=!l&&el.closest('[role=radiogroup],[role=group],fieldset');var x=(l&&l.textContent)||el.getAttribute('aria-label')||(g&&(g.getAttribute('aria-label')||(g.querySelector('legend')||{}).textContent))||el.name||'';return String(x).replace(/\\s+/g,' ').trim().slice(0,30)}
document.addEventListener('submit',function(e){var f=e.target.closest&&e.target.closest('form[data-sb-form]');if(!f)return;e.preventDefault();
var gone=missing(f);f.querySelectorAll('[aria-invalid="true"]').forEach(function(x){x.removeAttribute('aria-invalid')});
if(gone.length){gone.forEach(function(x){x.setAttribute('aria-invalid','true')});gone[0].focus();status(f,C.text.required+gone.map(label).filter(Boolean).join(', '));return}
if(C.preview){status(f,C.text.preview);return}
var d={};new FormData(f).forEach(function(v,k){d[k]=String(v)});var os=orderSummary(f);if(os)d.order=os;
if(C.endpoint){if(f.hasAttribute('data-sb-sending'))return;var b=f.querySelector('[type=submit],button:not([type])'),ctl=typeof AbortController==='function'?new AbortController():null,timer=ctl&&setTimeout(function(){ctl.abort()},C.timeoutMs),text=Object.keys(d).map(function(k){return k+': '+d[k]}).join('\\n');
f.setAttribute('data-sb-sending','');if(b)b.disabled=true;status(f,C.text.sending);
function finish(ok){clearTimeout(timer);f.removeAttribute('data-sb-sending');if(b)b.disabled=false;status(f,ok?C.text.sent:C.text.fail);var o=f.querySelector('[data-sb-form-fallback]');if(o)o.remove();if(ok)f.reset();else if(C.to)fallback(f,text)}
if(C.accessKey)d.access_key=C.accessKey;fetch(C.endpoint,{method:'POST',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify(d),signal:ctl?ctl.signal:undefined}).then(function(r){finish(r.ok)},function(){finish(false)});return}
if(!C.to){status(f,C.text.none);return}
var body=Object.keys(d).map(function(k){return k+': '+d[k]}).join('\\n');
location.href='mailto:'+C.to+'?subject='+encodeURIComponent(C.text.subject+C.brand)+'&body='+encodeURIComponent(body);status(f,C.text.mail);fallback(f,body)});})();`
}
