import { cached } from "./cache";
import { dataProxyBase, providerFetch } from "./proxy";
import { safetyPage } from "./safety-messages";

// Enabling ordinary transit feeds, or supplying an old provider key, must
// never opt the application into querying the emergency service.
export function safetyEndpoint() {
  if (process.env.OSAN_SAFETY_RELAY_ENABLED !== "true") return "";
  const base = dataProxyBase();
  if (!URL.canParse(base)) return "";
  const url = new URL(base);
  if (url.protocol !== "https:" || url.origin !== base) return "";
  return base + "/safekorea/sms";
}

const LIMIT=1_048_576;

async function readReply(res:Response) {
  if (!res.ok || !res.body || Number(res.headers.get("content-length"))>LIMIT) {
    await res.body?.cancel();
    return null;
  }
  const reader=res.body.getReader();
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let bytes=0, text="";
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) return safetyPage(JSON.parse(text+decoder.decode()));
      bytes+=value.byteLength;
      if (bytes>LIMIT) return null;
      text+=decoder.decode(value,{stream:true});
    }
  } finally {
    await reader.cancel().catch(()=>undefined);
  }
}

export async function readSafety() {
  const endpoint = safetyEndpoint();
  if (!endpoint) return null;
  // Cache failures too. The relay alone decides whether the upstream
  // provider can be called, for all clients combined.
  const result = await cached("sms:" + endpoint, 45_000, async () => {
    try {
      const res = await providerFetch(endpoint, {
        signal: AbortSignal.timeout(5500), cache: "no-store", redirect: "error",
      });
      return await readReply(res);
    } catch {
      return null;
    }
  });
  return safetyPage(result);
}
