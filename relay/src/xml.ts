type XmlNode = { name: string; children: XmlNode[]; text: string };
type Json = string | Json[] | { [key: string]: Json };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (whole, e: string) => {
    switch (e) {
      case "amp": return "&";
      case "lt": return "<";
      case "gt": return ">";
      case "quot": return '"';
      case "apos": return "'";
      default: {
        const n = e.startsWith("#x") ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        if (!Number.isInteger(n) || n < 0 || n > 0x10ffff) throw new Error("Invalid XML entity");
        return String.fromCodePoint(n);
      }
    }
  });
}

function convert(node: XmlNode): Json {
  if (node.children.length === 0) return node.text.trim();
  const out: { [key: string]: Json } = {};
  for (const child of node.children) {
    const value = convert(child);
    if (Object.prototype.hasOwnProperty.call(out, child.name)) {
      const prev = out[child.name];
      // Repeated XML elements are represented as arrays.
      if (Array.isArray(prev)) prev.push(value);
      else set(out, child.name, [prev, value]);
    } else {
      set(out, child.name, value);
    }
  }
  return out;
}

function set(out: { [key: string]: Json }, key: string, value: Json) {
  Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true });
}

export function xmlToJson(xml: string): Json {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Unsupported XML declaration");
  const root: XmlNode = { name: "", children: [], text: "" };
  const stack: XmlNode[] = [root];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w:.-]*)(?:\s[^<>]*?)?\s*(\/?)>|([^<]+)|(<)/g;
  let m: RegExpExecArray | null;
  while ((m = token.exec(xml)) !== null) {
    const top = stack[stack.length - 1];
    if (m[6]) throw new Error("Malformed XML");
    if (m[1] !== undefined) top.text += m[1];
    else if (m[3] !== undefined) {
      if (m[2] === "/") {
        if (stack.length < 2 || top.name !== m[3]) throw new Error("Malformed XML");
        stack.pop();
      } else {
        const node: XmlNode = { name: m[3], children: [], text: "" };
        top.children.push(node);
        if (m[4] !== "/") {
          if (stack.length > 64) throw new Error("XML nesting too deep");
          stack.push(node);
        }
      }
    } else if (m[5] !== undefined) top.text += decodeEntities(m[5]);
  }
  if (stack.length !== 1 || root.children.length !== 1 || root.text.trim()) throw new Error("Malformed XML");
  return { [root.children[0].name]: convert(root.children[0]) };
}
