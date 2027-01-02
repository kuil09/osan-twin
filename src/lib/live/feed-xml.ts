// The feed endpoints are fixed in their respective publisher modules.
// Reject incomplete envelopes before a truncated release becomes a cached
// "no posts" result. Never retain a response body or log publisher text.
const limit=2*1024*1024;
export async function readFeedXml(response:Response) {
  if(!response.ok || !response.body || Number(response.headers.get("content-length"))>limit) {
    await response.body?.cancel().catch(()=>{});
    throw Error("Feed unavailable");
  }
  const reader=response.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});
  let size=0, text="";
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done) return text+decoder.decode();
      size+=value.byteLength;
      if(size>limit) throw Error("Oversize feed");
      text+=decoder.decode(value,{stream:true});
    }
  } catch (error) {
    await reader.cancel().catch(()=>{});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

// Only the two simple repeated elements supported by the parsers below.
// Pairs must be complete and may not nest. A real empty RSS channel is valid.
export function assertEntries(xml:string, tag:"entry"|"item") {
  const tokens=tag==="entry" ? /<\/?entry(?=[\s/>])[^>]*>/g : /<\/?item(?=[\s/>])[^>]*>/g;
  let open=false, n=0;
  for(const [token] of xml.matchAll(tokens)) {
    if(token!==(open?"</"+tag+">":"<"+tag+">")) throw Error("Invalid feed entry");
    open=!open;
    if(!open) n++;
  }
  if(open || (!n && tag==="entry")) throw Error("Incomplete feed");
}

export function atomHeader(xml:string) {
  if(xml.length>limit || /<!DOCTYPE|<!ENTITY/i.test(xml) ||
      !/^(?:<\?xml[^>]*>\s*)?<feed(?:\s[^>]*)?>/.test(xml.trimStart()) ||
      !xml.trimEnd().endsWith("</feed>")) throw Error("Invalid Atom feed");
  assertEntries(xml,"entry");
  return xml.split("<entry>",1)[0];
}
