export const xml = (value: unknown) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(
      /[<>&"']/g,
      (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch]!
    );
export function decodeCellText(value: string) {
  return value.replace(/_x([0-9a-f]{4})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
}
export function encodeCellText(value: string) {
  const escaped = value.replace(/_(?=x[0-9a-f]{4}_)|[\x00-\x08\x0b-\x1f\ud800-\udfff\ufffe\uffff]/giu,
    ch => '_x' + ch.charCodeAt(0).toString(16).padStart(4, '0') + '_');
  return xml(escaped);
}
