const entities: Record<string,string> = {
  quot:'"', apos:"'", amp:"&", lt:"<", gt:">", nbsp:" ",
};
export function field(xml:string, tag:string) {
  const value=new RegExp("<"+tag+">([\\s\\S]*?)</"+tag+">").exec(xml)?.[1] ?? "";
  return value.replace(/&(quot|apos|amp|lt|gt|nbsp|#\d{1,7}|#x[\da-fA-F]{1,6});/g,(_,code:string)=>{
    if (code[0]!=="#") return entities[code];
    const n=code[1]==="x" ? parseInt(code.slice(2),16) : Number(code.slice(1));
    return n>=32 && n<=0x10ffff ? String.fromCodePoint(n) : "";
  }).replace(/\s+/g," ").trim();
}
