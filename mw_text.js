// Texto editavel: o Bambu Studio guarda o texto 3D num <text_info> dentro da
// parte; os fatiadores da familia Orca ignoram esse registro e usam
// <slic3rpe:shape> + <slic3rpe:text>. Aqui o primeiro e traduzido para o
// segundo, para o texto abrir na ferramenta de texto do fatiador de destino.
//
// A malha do texto nao e tocada: se algo falhar, o registro original fica
// como estava e o texto continua aparecendo igual (so nao fica editavel).
//
// Sem DOM: roda no navegador e no Node.

(function (root) {
  'use strict';

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function unescapeXml(s) {
    return String(s).replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (all, e) => {
      if (e[0] === '#') {
        const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : all;
      }
      return ENTITIES[e.toLowerCase()];
    });
  }
  function escapeXml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;');
  }
  function readAttrs(tag) {
    const out = {};
    const re = /([\w:.-]+)\s*=\s*"([^"]*)"/g;
    let m;
    while ((m = re.exec(tag))) out[m[1]] = unescapeXml(m[2]);
    return out;
  }
  function num(v, fallback) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }
  function fmt(n) {
    return String(Number(n.toPrecision(9)));
  }

  // Sistema de quem esta baixando: o fatiador so aceita a identificacao da
  // fonte gravada no formato do proprio sistema.
  function detectPlatform(hint) {
    let s = hint;
    if (!s && root.navigator) {
      s = (root.navigator.userAgentData && root.navigator.userAgentData.platform)
        || root.navigator.platform || root.navigator.userAgent || '';
    }
    s = String(s || '').toLowerCase();
    if (/win/.test(s) && !/darwin/.test(s)) return 'windows';
    if (/mac|darwin|iphone|ipad/.test(s)) return 'mac';
    if (/linux|x11|cros/.test(s)) return 'linux';
    return 'other';
  }

  function fontDescriptor(platform, face, sizeMm, bold, italic) {
    if (!face) return { descriptor: '', type: 'undefined' };
    if (platform === 'windows') {
      // wxNativeFontInfo do Windows (LOGFONT): versao;altura;largura;escape;
      // orientacao;peso;italico;sublinhado;riscado;charset;precisoes...;nome
      const d = [0, -16, 0, 0, 0, bold ? 700 : 400, italic ? 255 : 0, 0, 0, 1, 0, 0, 0, 0, face].join(';');
      return { descriptor: d, type: 'wxFontDescriptor_Windows' };
    }
    if (platform === 'mac' && !bold && !italic) {
      const d = '3;90;0;0;43;<plist version="1.0"><dict><key>NSCTFontTraitsAttribute</key><dict>'
        + '<key>NSCTFontProportionTrait</key><real>0.0</real><key>NSCTFontWeightTrait</key><real>0.0</real></dict>'
        + '<key>NSFontFamilyAttribute</key><string>' + escapeXml(face) + '</string>'
        + '<key>NSFontSizeAttribute</key><real>' + fmt(sizeMm) + '</real></dict></plist>';
      return { descriptor: d, type: 'wxFontDescriptor_MacOsX' };
    }
    // sem identificacao: o fatiador procura a fonte pelo nome
    return { descriptor: '', type: 'undefined' };
  }

  // objeto do projeto -> { parte -> arquivo onde esta a malha }
  function componentPaths(modelXml) {
    const map = new Map();
    const reObj = /<object\b[^>]*\bid="(\d+)"[^>]*>([\s\S]*?)<\/object>/g;
    let o;
    while ((o = reObj.exec(modelXml))) {
      const reComp = /<component\b[^>]*>/g;
      let c;
      while ((c = reComp.exec(o[2]))) {
        const a = readAttrs(c[0]);
        if (!a.objectid) continue;
        const path = (a['p:path'] || '/3D/3dmodel.model').replace(/\\/g, '/').replace(/^\/+/, '');
        map.set(o[1] + '/' + a.objectid, path);
      }
    }
    return map;
  }

  // centro da caixa da malha de um objeto, sem montar o arquivo inteiro
  function meshCenter(xml, objectId) {
    const start = xml.search(new RegExp('<object\\b[^>]*\\bid="' + objectId + '"'));
    if (start < 0) return null;
    const a = xml.indexOf('<vertices>', start);
    const end = xml.indexOf('</object>', start);
    if (a < 0 || (end >= 0 && a > end)) return null;
    const b = xml.indexOf('</vertices>', a);
    if (b < 0) return null;
    const block = xml.slice(a, b);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const re = /<vertex\b([^>]*)>/g;
    let m, count = 0;
    while ((m = re.exec(block))) {
      const x = /\bx="([^"]+)"/.exec(m[1]), y = /\by="([^"]+)"/.exec(m[1]), z = /\bz="([^"]+)"/.exec(m[1]);
      if (!x || !y || !z) continue;
      const p = [parseFloat(x[1]), parseFloat(y[1]), parseFloat(z[1])];
      if (!p.every(Number.isFinite)) continue;
      for (let i = 0; i < 3; i++) { if (p[i] < min[i]) min[i] = p[i]; if (p[i] > max[i]) max[i] = p[i]; }
      count++;
    }
    if (!count) return null;
    return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  }

  function buildTags(a, center, platform) {
    const text = a.text || '';
    if (!text) return null;
    // 0 reto, 1 acompanha a superficie, 2 idem mantendo na horizontal, 3 colado letra a letra
    // o formato antigo do Bambu Studio (sem surface_type) guarda a malha em outro
    // referencial; fica como esta ate ser conferido no fatiador
    const surface = parseInt(a.surface_type, 10);
    if (!Number.isFinite(surface)) return null;
    const thickness = num(a.thickness, 1);
    const embedded = Math.max(0, num(a.embeded_depth, 0));
    const size = num(a.font_size, 10);
    if (!(thickness + embedded > 0) || !(size > 0)) return null;
    const bold = a.bold === '1', italic = a.italic === '1';
    const face = a.font_name || '';
    const font = fontDescriptor(platform, face, size, bold, italic);

    const shape = '<slic3rpe:shape scale="1e-05" depth="' + fmt(thickness + embedded) + '" '
      + (surface === 3 ? 'use_surface="1" ' : '')
      + 'transform="1 0 0 0 1 0 0 0 1 ' + fmt(center[0]) + ' ' + fmt(center[1]) + ' ' + fmt(center[2] + embedded) + '" />';

    let t = '<slic3rpe:text text="' + escapeXml(text) + '" style_name="' + escapeXml(a.style_name || '') + '" '
      + 'font_descriptor="' + escapeXml(font.descriptor) + '" font_descriptor_type="' + font.type + '" ';
    const gap = Math.round(num(a.text_gap, 0));
    if (gap) t += 'char_gap="' + gap + '" ';
    t += 'line_height="' + fmt(size) + '" ';
    const boldness = num(a.boldness, 0), skew = num(a.skew, 0);
    if (Math.abs(boldness) > 1e-6) t += 'boldness="' + fmt(boldness) + '" ';
    if (Math.abs(skew) > 1e-6) t += 'skew="' + fmt(skew) + '" ';
    if (surface >= 1 && surface <= 3) t += 'per_glyph="1" ';
    const horizontal = /^(left|center|right)$/.test(a.horizontal || '') ? a.horizontal : 'center';
    const vertical = /^(top|middle|bottom)$/.test(a.vertical || '') ? a.vertical : 'middle';
    t += 'horizontal="' + horizontal + '" vertical="' + vertical + '" ';
    if (face) t += 'face_name="' + escapeXml(face) + '" ';
    if (italic) t += 'style="italic" ';
    if (bold) t += 'weight="bold" ';
    t += '/>';
    return { shape, text: t };
  }

  // modelSettingsXml: Metadata/model_settings.config
  // modelXml:         3D/3dmodel.model
  // readFile(path):   Promise<string|null> com outro arquivo do 3MF
  // Devolve { xml, converted, skipped }.
  async function translateTexts(modelSettingsXml, modelXml, readFile, options) {
    const result = { xml: modelSettingsXml, converted: 0, skipped: 0 };
    if (!modelSettingsXml || modelSettingsXml.indexOf('<text_info') < 0) return result;
    const platform = detectPlatform(options && options.platform);
    const paths = componentPaths(modelXml || '');
    const files = new Map();
    const load = async path => {
      if (path === '3D/3dmodel.model') return modelXml;
      if (!files.has(path)) {
        let content = null;
        try { content = await readFile(path); } catch (e) { content = null; }
        files.set(path, content);
      }
      return files.get(path);
    };

    const pieces = [];
    let last = 0;
    const reObj = /<object\b[^>]*\bid="(\d+)"[^>]*>[\s\S]*?<\/object>/g;
    let o;
    while ((o = reObj.exec(modelSettingsXml))) {
      if (o[0].indexOf('<text_info') < 0) continue;
      let body = o[0];
      const reParts = /<part\b[^>]*\bid="(\d+)"[^>]*>[\s\S]*?<\/part>/g;
      const edits = [];
      let p;
      while ((p = reParts.exec(body))) {
        const info = /[ \t]*<text_info\b[^>]*\/>[ \t]*\r?\n?/.exec(p[0]);
        if (!info) continue;
        // parte que ja tem o registro do Orca: nao mexe
        if (p[0].indexOf('<slic3rpe:text') >= 0) continue;
        let tags = null;
        try {
          const path = paths.get(o[1] + '/' + p[1]);
          const xml = path ? await load(path) : null;
          const center = xml ? meshCenter(xml, p[1]) : null;
          if (center) tags = buildTags(readAttrs(info[0]), center, platform);
        } catch (e) { tags = null; }
        if (!tags) { result.skipped++; continue; }
        const indent = (/^[ \t]*/.exec(info[0]) || [''])[0];
        const eol = /\r\n$/.test(info[0]) ? '\r\n' : '\n';
        edits.push({
          at: p.index + info.index, length: info[0].length,
          text: indent + tags.shape + eol + indent + tags.text + eol,
        });
        result.converted++;
      }
      for (let i = edits.length - 1; i >= 0; i--) {
        const e = edits[i];
        body = body.slice(0, e.at) + e.text + body.slice(e.at + e.length);
      }
      pieces.push(modelSettingsXml.slice(last, o.index), body);
      last = o.index + o[0].length;
    }
    pieces.push(modelSettingsXml.slice(last));
    result.xml = pieces.join('');
    return result;
  }

  const api = { translateTexts, detectPlatform };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MWText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
