/** Encode a data.go.kr key once. An already encoded key is left as-is. */
export function serviceKeyQuery(apiKey: string) {
  const key = apiKey.trim();
  if (!key) return "";
  if (/%[0-9A-Fa-f]{2}/.test(key)) return key;
  return encodeURIComponent(key);
}

export function dataGoKrUrl(base: string, apiKey: string, params: Record<string, string>) {
  const query = new URLSearchParams(params).toString();
  return `${base}?serviceKey=${serviceKeyQuery(apiKey)}${query ? `&${query}` : ""}`;
}

export function gatewayCode(text: string) {
  const json = text.trim().startsWith("{")
    ? (() => {
        try {
          return JSON.parse(text) as {
            OpenAPI_ServiceResponse?: { cmmMsgHeader?: { returnReasonCode?: string; errMsg?: string } };
            response?: { msgHeader?: { resultCode?: string | number }; header?: { resultCode?: string } };
          };
        } catch {
          return null;
        }
      })()
    : null;
  if (json?.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode) {
    return String(json.OpenAPI_ServiceResponse.cmmMsgHeader.returnReasonCode);
  }
  const xml = text.match(/<returnReasonCode>\s*([^<]+)\s*<\/returnReasonCode>/i);
  if (xml) return xml[1].trim();
  const xmlResult = text.match(/<resultCode>\s*([^<]+)\s*<\/resultCode>/i);
  if (xmlResult) return xmlResult[1].trim();
  const gbis = json?.response?.msgHeader?.resultCode;
  if (gbis != null) return String(gbis);
  const tago = json?.response?.header?.resultCode;
  if (tago != null) return String(tago);
  return "";
}
