// A page whose script asks the network is not frozen blindly: nothing may be answered offline, so the picture is kept only when it
// does not depend on the answer. The page runs twice at the same clock, once where every request is refused and once where every
// request is answered with an empty JSON object. The same markup both times means the script draws the same picture whatever the
// server says, and that picture is safe to keep. Different markup means the picture needs the server: it is not kept, and the places
// that differ are named so the owner can see which box will be empty.
export const NETWORK = /fetch\s*\(|XMLHttpRequest/
// What stays unfrozen whatever the answer: where the visitor is, a beacon, a live socket, cookies.
const NEVER = /navigator\.(?:geolocation|sendBeacon)|WebSocket|document\.cookie/

export const networkOnly = (text) => NETWORK.test(text) && !NEVER.test(text)

// Both stubs are plain scripts placed before the page's own, so every later request meets them.
export const REFUSED = '<script>(function(){window.fetch=function(){return Promise.reject(new TypeError("Failed to fetch"))};' +
  'function X(){this.readyState=0;this.status=0}X.prototype.open=function(){};X.prototype.setRequestHeader=function(){};' +
  'X.prototype.send=function(){var s=this;setTimeout(function(){s.readyState=4;if(s.onerror)s.onerror(new Event("error"));if(s.onloadend)s.onloadend(new Event("loadend"));if(s.onreadystatechange)s.onreadystatechange()},0)};' +
  'X.prototype.addEventListener=function(t,f){this["on"+t]=f};window.XMLHttpRequest=X})()</script>'
export const EMPTY_ANSWER = '<script>(function(){window.fetch=function(){return Promise.resolve(new Response("{}",{status:200,headers:{"content-type":"application/json"}}))};' +
  'function X(){this.readyState=0;this.status=0}X.prototype.open=function(){};X.prototype.setRequestHeader=function(){};' +
  'X.prototype.send=function(){var s=this;setTimeout(function(){s.readyState=4;s.status=200;s.responseText="{}";s.response="{}";if(s.onload)s.onload(new Event("load"));if(s.onloadend)s.onloadend(new Event("loadend"));if(s.onreadystatechange)s.onreadystatechange()},0)};' +
  'X.prototype.addEventListener=function(t,f){this["on"+t]=f};window.XMLHttpRequest=X})()</script>'

const SCRIPT_TAGS = /<script\b[\s\S]*?<\/script\s*>/gi
const tidy = (dom) => dom.replace(SCRIPT_TAGS, '').replace(/\s+/g, ' ').trim()
const attrOf = (tag, name) => new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag)?.slice(1).find((value) => value !== undefined)

// Names of the elements where two renderings differ: the closest enclosing tag that has an id or a class, as #id or .class.
export function differingSpots(first, second, limit = 3) {
  const a = tidy(first).split(/(<[^>]*>)/), b = tidy(second).split(/(<[^>]*>)/)
  const names = []
  const stack = []
  const VOID = /^<(?:br|hr|img|input|meta|link|wbr)\b/i
  for (let at = 0; at < Math.max(a.length, b.length) && names.length < limit; at++) {
    const token = a[at] ?? ''
    if (token.startsWith('</')) stack.pop()
    else if (token.startsWith('<') && !VOID.test(token) && !/\/>$/.test(token)) stack.push(token)
    if (token === (b[at] ?? '')) continue
    for (let k = stack.length - 1; k >= 0; k--) {
      const id = attrOf(stack[k], 'id'), cls = attrOf(stack[k], 'class')?.split(/\s+/)[0]
      const name = id ? '#' + id : cls ? '.' + cls : null
      if (name) { if (!names.includes(name)) names.push(name); break }
    }
    break
  }
  return names
}

// run(prelude) answers the page's markup after loading with that prelude in front of its script, or null when it could not run.
export async function judgeNetwork(run) {
  const [refused, answered] = [await run(REFUSED), await run(EMPTY_ANSWER)]
  if (!refused || !answered) return { frozen: false, why: 'the page could not be run offline to check it' }
  if (tidy(refused) === tidy(answered)) return { frozen: true }
  return { frozen: false, spots: differingSpots(refused, answered) }
}
