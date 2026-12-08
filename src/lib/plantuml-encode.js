/** PlantUML's custom base64 alphabet (not standard RFC 4648). */
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";

export const PLANTUML_SVG_BASE = "https://www.plantuml.com/plantuml/svg";

function encode64(data) {
  let out = "";
  for (let i = 0; i < data.length; i += 3) {
    const b1 = data[i];
    const b2 = i + 1 < data.length ? data[i + 1] : 0;
    const b3 = i + 2 < data.length ? data[i + 2] : 0;
    out += ALPHABET[(b1 >> 2) & 63];
    out += ALPHABET[(((b1 & 3) << 4) | (b2 >> 4)) & 63];
    out += ALPHABET[(((b2 & 15) << 2) | (b3 >> 6)) & 63];
    out += ALPHABET[b3 & 63];
  }
  return out;
}

/** Deflate-raw + PlantUML encode64. Matches `plantuml-encoder`. */
export async function encodePlantUml(text) {
  const bytes = new TextEncoder().encode(text);
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return encode64(compressed);
}

export function plantumlSvgUrl(text) {
  return encodePlantUml(text).then((encoded) => `${PLANTUML_SVG_BASE}/${encoded}`);
}

export function isCompletePlantUml(code) {
  // Line-anchored so comments like "不要写 @startuml/@enduml" are not treated as a diagram.
  return /^\s*@startuml\b/im.test(code) && /^\s*@enduml\b/im.test(code);
}
