// A small PDF like a stage manager's own: page text as page content, cues as typed comments (FreeText), plus padding to make it big.
export function markedPdf(pad = 0) {
  const esc = (t) => 'FEFF' + [...t].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  const pages = [['The Cover', []], ['ACT ONE. Lights up on a room.', [['Stby Mics 3,\r4 & 5 \u2191', 740, 28], ['LxQ 5 \u2191', 690, 14], ['Mics 3, 4 & 5 \u2191', 660, 14]]], ['The phone rings.', [['Stby SQ Phone', 700, 14], ['SQ Phone', 640, 14], ['Scene Change', 200, 14]]], ['ACT TWO.', [['Lx Up \u2191', 700, 14], ['Fairy Lx \u2193', 500, 14]]]];
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', null, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'], kids = [], add = (o) => objs.push(o);
  for (const [text, notes] of pages) {
    const body = `BT /F 14 Tf 250 600 Td (${text}) Tj ET`, c = add(`<</Length ${body.length}>>\nstream\n${body}\nendstream`);
    const an = notes.map(([t, top, h]) => { const look = t.split('\r').map((r, i) => `BT /F 11 Tf 2 ${h - 11 - i * 14} Td (${r.replace(/[\u2191\u2193]/, '^')}) Tj ET`).join('\n'), ap = add(`<</Type/XObject/Subtype/Form/BBox[0 0 130 ${h}]/Resources<</Font<</F 3 0 R>>>>/Length ${look.length}>>\nstream\n${look}\nendstream`); return `${add(`<</Type/Annot/Subtype/FreeText/F 4/Rect[20 ${top - h} 150 ${top}]/DA(/F 11 Tf 0 g)/Contents<${esc(t)}>/AP<</N ${ap} 0 R>>>>`)} 0 R`; });
    kids.push(`${add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F 3 0 R>>>>/Contents ${c} 0 R/Annots[${an.join(' ')}]>>`)} 0 R`);
  }
  objs[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`;
  if (pad) add(`<</Length ${pad}>>\nstream\n${'x'.repeat(pad)}\nendstream`);
  let out = '%PDF-1.4\n'; const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; }), x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
