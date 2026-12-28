// Ek kütüphane olmadan tek sayfalık .xlsx üretir (sıkıştırmasız zip)
window.excelOlustur = ({ baslik, bilgi, basliklar, satirlar, genislikler, ortali, saatSutunu, logo }) => {
  const kodla = new TextEncoder();
  const kacis = (s) => String(s).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Date: yerel saatle Excel tarih sayısı. Metinler inlineStr: formül olarak çalışmaz
  const harf = (i) => String.fromCharCode(65 + i);
  const sonHarf = harf(basliklar.length - 1);
  const hucre = (d, ref, stil) => d instanceof Date
    ? `<c r="${ref}" s="${stil}"><v>${(d.getTime() - d.getTimezoneOffset() * 60000) / 86400000 + 25569}</v></c>`
    : `<c r="${ref}" t="inlineStr" s="${stil}"><is><t xml:space="preserve">${kacis(d)}</t></is></c>`;
  const sayiHucre = (d, ref, stil) => typeof d === 'number' ? `<c r="${ref}" s="${stil}"><v>${d}</v></c>` : hucre(d, ref, stil);
  const satir = (no, h, stil, boy) =>
    `<row r="${no}" ht="${boy}" customHeight="1">${h.map((d, i) => sayiHucre(d, harf(i) + no, stil(d, i))).join('')}</row>`;
  // Uzun metin kesilmesin diye satır yüksekliği tahmin edilir
  const boyHesapla = (h) => Math.max(22, 6 + 15 * Math.max(...h.map((d, i) =>
    d instanceof Date ? 1 : Math.ceil(String(d).length / (genislikler[i] - 3)) || 1)));
  const sonSatir = 5 + satirlar.length;
  const veri = [
    '<row r="1" ht="36" customHeight="1"/>',
    satir(2, [baslik], () => 1, 26),
    satir(3, [bilgi], () => 2, 18),
    satir(5, basliklar, () => 3, 26),
    // stil: 4 metin, 6 ortalı, 8 tarih, 10 saat; çift satırlarda +1 (açık zemin)
    ...satirlar.map((h, n) => satir(6 + n, h,
      (d, i) => (d instanceof Date ? (i === saatSutunu ? 10 : 8) : ortali.includes(i) ? 6 : 4) + (n % 2), boyHesapla(h)))
  ].join('');

  const ana = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const iliski = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const paket = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const tur = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const dosyalar = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="${tur}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${tur}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${tur}.styles+xml"/>${logo ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}</Types>`,
    '_rels/.rels': `<Relationships xmlns="${paket}"><Relationship Id="rId1" Type="${iliski}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${ana}" xmlns:r="${iliski}"><sheets><sheet name="Aramalar" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Aramalar!$A$5:$${sonHarf}$${sonSatir}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">Aramalar!$5:$5</definedName></definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${paket}"><Relationship Id="rId1" Type="${iliski}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${iliski}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${ana}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/></numFmts><fonts count="5">${[['11', '172033', ''], ['18', '002D74', '<b/>'], ['10', '687586', ''], ['11', 'FFFFFF', '<b/>'], ['11', '172033', '']].map(([boy, renk, kalin]) => `<font>${kalin}<sz val="${boy}"/><color rgb="FF${renk}"/><name val="Calibri"/></font>`).join('')}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${['002D74', 'F3F6FA'].map((r) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${r}"/></patternFill></fill>`).join('')}</fills><borders count="2"><border/><border>${['left', 'right', 'top', 'bottom'].map((k) => `<${k} style="thin"><color rgb="FFD5DCE6"/></${k}>`).join('')}</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="12">${[
      [0, 0, 0, 0, ''], [0, 1, 0, 0, ''], [0, 2, 0, 0, ''], [0, 3, 2, 1, 'center'],
      [0, 4, 0, 1, 'left'], [0, 4, 3, 1, 'left'], [0, 4, 0, 1, 'center'], [0, 4, 3, 1, 'center'],
      [164, 4, 0, 1, 'center'], [164, 4, 3, 1, 'center'], [165, 4, 0, 1, 'center'], [165, 4, 3, 1, 'center']
    ].map(([sayi, font, dolgu, kenar, yatay]) => `<xf xfId="0" numFmtId="${sayi}" fontId="${font}" fillId="${dolgu}" borderId="${kenar}" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"${yatay ? ` horizontal="${yatay}" wrapText="1"` : ''}${yatay === 'left' ? ' indent="1"' : ''}/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${ana}" xmlns:r="${iliski}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${genislikler.map((g, i) => `<col min="${i + 1}" max="${i + 1}" width="${g}" customWidth="1"/>`).join('')}</cols><sheetData>${veri}</sheetData><autoFilter ref="A5:${sonHarf}${sonSatir}"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;CSayfa &amp;P / &amp;N</oddFooter></headerFooter>${logo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`
  };
  if (logo) {
    dosyalar['xl/worksheets/_rels/sheet1.xml.rels'] = `<Relationships xmlns="${paket}"><Relationship Id="rId1" Type="${iliski}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`;
    dosyalar['xl/drawings/_rels/drawing1.xml.rels'] = `<Relationships xmlns="${paket}"><Relationship Id="rId1" Type="${iliski}/image" Target="../media/logo.png"/></Relationships>`;
    // 1 piksel = 9525 EMU; logo 200 x 24 piksel
    dosyalar['xl/drawings/drawing1.xml'] = `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${iliski}"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>95250</xdr:rowOff></xdr:from><xdr:ext cx="1905000" cy="228600"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Logo" descr="Acıbadem"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
    dosyalar['xl/media/logo.png'] = logo;
  }

  const tablo = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const crc = (v) => (v.reduce((c, b) => tablo[(c ^ b) & 255] ^ (c >>> 8), 0xFFFFFFFF) ^ 0xFFFFFFFF) >>> 0;
  const yaz = (alanlar) => {
    const d = new DataView(new ArrayBuffer(alanlar.reduce((t, a) => t + a[0], 0)));
    let i = 0;
    for (const [boy, deger] of alanlar) {
      if (boy === 2) d.setUint16(i, deger, true); else d.setUint32(i, deger, true);
      i += boy;
    }
    return new Uint8Array(d.buffer);
  };
  const parcalar = [], dizin = [];
  let konum = 0;
  for (const [ad, metin] of Object.entries(dosyalar)) {
    const isim = kodla.encode(ad), veri = typeof metin === 'string' ? kodla.encode(metin) : metin;
    const ortak = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc(veri)], [4, veri.length], [4, veri.length], [2, isim.length], [2, 0]];
    const yerel = yaz([[4, 0x04034b50], ...ortak]);
    parcalar.push(yerel, isim, veri);
    dizin.push(yaz([[4, 0x02014b50], [2, 20], ...ortak, [2, 0], [2, 0], [2, 0], [4, 0], [4, konum]]), isim);
    konum += yerel.length + isim.length + veri.length;
  }
  const boyut = dizin.reduce((t, p) => t + p.length, 0);
  const adet = dizin.length / 2;
  const son = yaz([[4, 0x06054b50], [2, 0], [2, 0], [2, adet], [2, adet], [4, boyut], [4, konum], [2, 0]]);
  return new Blob([...parcalar, ...dizin, son], { type: `${tur}.sheet` });
};
