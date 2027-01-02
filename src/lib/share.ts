import type { NearbyPlace } from "@/components/HomeApp";

export const publicOrigin = "https://osan-twin.vercel.app";
export type SharedPlace = {
  kind: string;
  id: string;
  name: string;
  address: string;
  phone?: string;
  description?: string;
  place?: NearbyPlace;
};

// The share sheet accepts only public, printable fields. A nearby-place
// record may contain distances and other personal state.
export type ShareFact = {label:string; value:string};
export type ShareInfo = {category?:string; facts?:readonly ShareFact[]; asOf?:string; checkedAt?:string};
export type CardPlace = Pick<SharedPlace,"kind"|"id"|"name"|"address"> & ShareInfo;
export type ShareFormat = "card"|"named";

export function publicPhone(value?: string | null) {
  // Only published facility lines and national service numbers, never mobile numbers.
  const tel = value?.trim();
  return tel && /^(?:0(?:2|31|32|33|4[1-4]|5[1-5]|6[1-4]|70)[- ]?\d{3,4}|1[568]\d{2})[- ]?\d{4}$/.test(tel)
    ? tel : undefined;
}

// A compact public alias keeps Korean names and long identifiers out of QR
// payloads. No secret or access control: the server resolves only a registered
// row, never uses the input as a path, and rejects ambiguous codes.
export function shareCode(kind: string, id: string) {
  const value = id.normalize("NFC");
  let a = 2166136261, b = 5381;
  for (let i=0; i<value.length; i++) {
    const c = value.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  const short = (v:number) => (v >>> 0).toString(36).padStart(7,"0");
  return kind+"-"+short(a)+short(b);
}

export function shareHref(place: Pick<SharedPlace,"kind"|"id">) {
  return publicOrigin+(place.kind==="market" || place.kind==="visit" ? "/market/osaek" : "/")+"?place="+shareCode(place.kind,place.id);
}
