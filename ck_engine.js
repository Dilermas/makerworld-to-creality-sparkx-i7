// Motor de conversao: projeto 3MF do MakerWorld / Bambu Studio -> projeto
// nativo do Creality Print para a Creality K2.
//
// Funciona igual no navegador (content script / pagina de opcoes) e no Node
// (testes), sem DOM: so JSZip e manipulacao de texto.
//
// Ideia geral (mesma das extensoes do Snapmaker U1 e da FlashForge C5):
//   1. Base = o que o Creality Print grava num projeto novo da K2
//      (maquina + processo + filamentos), gerado por tools/gerar_perfis.py.
//   2. Por cima, os ajustes que o autor mudou no projeto dele (lista
//      different_settings_to_system), menos os que dependem da maquina.
//   3. Temperaturas, ventoinhas, retracao, torre de purga e aceleracoes ficam
//      com os valores de fabrica da K2.
//   4. Geometria, pintura de cores, placas, objetos e ajustes por objeto sao
//      copiados como estao.

(function (root) {
  const BRAND = root.CK_BRAND ||
    (typeof require === 'function' ? require('./ck_settings.js').CK_BRAND : null);
  if (!BRAND) throw new Error('ck_settings.js was not loaded');

  'use strict';

  const TEXT = root.MWText ||
    (typeof require === 'function' ? require('./mw_text.js') : null);

  const ENGINE_VERSION = '1.0.0';

  const DEFAULT_OPTIONS = Object.freeze({
    printerModel: BRAND.defaultModel,
    nozzle: 'auto',                       // 'auto' | '0.2' | '0.4' | '0.6' | '0.8'
    printProfileMode: 'preserve',         // 'preserve' (camada do autor) | 'force'
    forcedLayerHeight: '0.20',
    keepAuthorSettings: true,             // aplica os ajustes de processo do autor
    padFilaments: false,                  // completa ate 4 filamentos (4 entradas do CFS)
    fixPlatePositions: true,              // reposiciona placas se a mesa de origem for diferente
    forceExcludeObject: false,
    autoFixTreeSupportVariableLayer: true,
  });

  // ---------------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------------

  function splitDiff(value) {
    if (!value) return [];
    const raw = Array.isArray(value) ? value.join(';') : String(value);
    return raw.split(/[;,\n]/).map(s => s.trim()).filter(Boolean);
  }

  function first(value) {
    return Array.isArray(value) ? value[0] : value;
  }

  function sameValue(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function xmlEscape(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function num(value) {
    const n = Number(String(value ?? '').replace('%', ''));
    return Number.isFinite(n) ? n : NaN;
  }

  // Coloca o valor do autor no formato que o Creality Print espera para a chave.
  function coerceToTarget(sourceValue, targetValue) {
    if (Array.isArray(targetValue)) {
      if (Array.isArray(sourceValue)) {
        if (sourceValue.length === targetValue.length) return sourceValue.slice();
        return targetValue.map((_, i) => String(sourceValue[Math.min(i, sourceValue.length - 1)] ?? first(sourceValue)));
      }
      return targetValue.map(() => String(sourceValue));
    }
    if (Array.isArray(sourceValue)) return String(sourceValue[0] ?? '');
    return sourceValue;
  }

  // ---------------------------------------------------------------------------
  // Quais ajustes do autor podem ir para a K2
  // ---------------------------------------------------------------------------

  // Dependem do hardware / foram calibrados para a K2: nunca copiar do autor.
  const BLOCKED_PATTERNS = [
    /acceleration/, /jerk/, /junction_deviation/, /temperature/, /temp$/, /fan/, /cooling/,
    /retract/, /deretraction/, /wipe_tower/, /prime_tower/, /prime_volume/, /flush/,
    /ooze/, /preheat/, /standby/, /z_hop/, /travel_slope/, /gcode/, /^machine_/,
    /^printer_/, /nozzle/, /extruder/, /^filament/, /^bed_/, /curr_bed_type/,
    /printable/, /chamber/, /exhaust/, /pressure_advance/, /timelapse/, /thumbnail/,
    /post_process/, /filename_format/, /compatible/, /inherits/, /settings_id/,
    /^default_/, /^version$/, /^name$/, /^from$/, /enable_prime_tower/, /single_extruder/,
    /purge/, /^wipe$/, /wipe_distance/, /print_extruder/, /^scan_first_layer/,
    /resonance/, /^tool_change/, /^physical_extruder/, /^master_extruder/,
    /^enable_wrapping/, /wrapping/, /^head_wrap/, /^support_air_filtration/,
    /^exclude_object$/, /^enable_exclude_object$/, /^reduce_infill_retraction/,
    /^independent_support_layer_height/, /^enable_arc_fitting$/, /^spiral_mode_max/,
  ];

  // Chaves de projeto que nao sao ajustes de impressao.
  const PROJECT_STATE_KEYS = new Set([
    'wipe_tower_x', 'wipe_tower_y', 'wipe_tower_rotation_angle', 'different_settings_to_system',
    'inherits_group', 'print_settings_id', 'printer_settings_id', 'filament_settings_id',
    'filament_colour', 'filament_ids', 'filament_type', 'name', 'from', 'version',
    // listas por filamento/cabecote que o conversor monta (nao sao ajustes de processo)
    'filament_multi_colour', 'filament_colour_type', 'filament_map', 'filament_map_mode', 'transmittance_matrix', 'filament_nozzle_variant',
    'flush_volumes_matrix', 'flush_volumes_vector', 'curr_bed_type', 'print_compatible_printers',
  ]);

  // Escolhas do autor que os padroes acima pegariam por engano.
  const ALLOWED_KEYS = new Set(['flush_into_infill', 'flush_into_objects', 'flush_into_support']);

  function isBlockedKey(key) {
    const k = String(key || '').toLowerCase();
    if (PROJECT_STATE_KEYS.has(k)) return true;
    if (ALLOWED_KEYS.has(k)) return false;
    return BLOCKED_PATTERNS.some(re => re.test(k));
  }

  // ---------------------------------------------------------------------------
  // Leitura de perfis
  // ---------------------------------------------------------------------------

  async function loadProfileData(loadJson, assetRoot, index, machineEntry, processEntry, filamentNames) {
    const machine = await loadJson(assetRoot + machineEntry.file);
    const process = await loadJson(assetRoot + processEntry.file);
    const filaments = [];
    for (const name of filamentNames) {
      const entry = index.filaments.find(f => f.name === name);
      filaments.push({ entry, flat: await loadJson(assetRoot + entry.file) });
    }
    return { machine, process, filaments };
  }

  function chooseMachine(index, options, source, report) {
    const model = options.printerModel;
    const machines = index.machines.filter(m => m.model === model);
    if (!machines.length) throw new Error(`Impressora não encontrada nos perfis: ${model}`);
    let nozzle = options.nozzle;
    if (!nozzle || nozzle === 'auto') {
      const src = String(first(source.nozzle_diameter) || '0.4');
      nozzle = machines.some(m => m.nozzle === src) ? src : '0.4';
      if (src !== nozzle) {
        report.warnings.push(`O projeto foi feito para bico ${src} mm, que a ${model} não tem; usado bico 0.4 mm.`);
      }
    }
    let machine = machines.find(m => m.nozzle === String(nozzle));
    if (!machine) {
      machine = machines.find(m => m.nozzle === '0.4') || machines[0];
      report.warnings.push(`A ${model} não tem bico ${nozzle} mm; usado bico ${machine.nozzle} mm.`);
    }
    return machine;
  }

  function chooseProcess(index, machineName, options, source, report) {
    const compatible = index.processes.filter(p => p.compatiblePrinters.includes(machineName));
    if (!compatible.length) throw new Error(`Nenhum perfil de processo para ${machineName}`);
    // so os perfis "Standard": os outros (High Quality, PETG Translucent...) sao
    // receitas da Creality para casos especificos
    const standard = compatible.filter(p => p.standard);
    const candidates = standard.length ? standard : compatible;
    const wanted = options.printProfileMode === 'force'
      ? num(options.forcedLayerHeight)
      : num(first(source.layer_height));
    const target = Number.isFinite(wanted) ? wanted : 0.2;
    let best = candidates[0];
    for (const c of candidates) {
      const d = Math.abs(num(c.layerHeight) - target);
      const bestD = Math.abs(num(best.layerHeight) - target);
      // empate (ex.: 0.16 entre 0.12 e 0.20): fica com o perfil de camada maior
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) < 1e-9 && num(c.layerHeight) > num(best.layerHeight))) best = c;
    }
    report.process = {
      sourceProfile: String(source.print_settings_id || ''),
      sourceLayerHeight: first(source.layer_height) ?? null,
      chosen: best.name,
      mode: options.printProfileMode,
    };
    return best;
  }

  // Perfil de filamento da K2 para cada filamento do projeto. O projeto do
  // autor cita perfis da Bambu, que o Creality Print nao tem: entra o
  // perfil Creality do mesmo material (a cor do autor e mantida).
  const DEFAULT_PLA = 'Hyper PLA';
  const BY_TYPE = [
    [/^(PLA-?CF|PLA CF)$/, ['Hyper PLA-CF', 'Generic PLA-CF']],
    [/^(PETG-?CF|PET-?CF)$/, ['Hyper PETG-CF', 'Generic PETG-CF', 'Hyper PETG', 'Generic PETG']],
    [/^(PETG|PET|PCTG|PETG-HF|PETG HF)/, ['Hyper PETG', 'Generic PETG', 'CR-PETG']],
    [/^ABS/, ['Hyper ABS', 'Generic ABS', 'CR-ABS']],
    [/^ASA/, ['Generic ASA', 'HP-ASA', 'Hyper ABS']],
    [/^(TPU|TPE|FLEX)/, ['Generic TPU', 'HP-TPU', 'CR-TPU']],
    [/^(PLA|SILK)/, [DEFAULT_PLA, 'Generic PLA', 'CR-PLA']],
  ];

  const PLA_BY_KEYWORD = [
    [/silk/i, ['Generic PLA-Silk', 'CR-Silk']],
    [/matte/i, ['CR-PLA Matte']],
    [/glow|lumin/i, ['Hyper Luminous']],
    [/marble/i, ['Hyper Marble']],
    [/sparkle|galaxy|glitter|stardust/i, ['Hyper Stardust']],
    [/(pla\+|\btough\b|\bpro\b)/i, ['EN-PLA+']],
  ];

  function chooseFilamentName(index, machineEntry, type, sourceName) {
    const compatible = index.filaments.filter(f => f.compatiblePrinters.includes(machineEntry.name));
    const find = base => compatible.find(f => f.base === base);

    const t = String(type || '').trim().toUpperCase();
    const name = String(sourceName || '');
    let wanted = null;
    for (const [re, bases] of BY_TYPE) {
      if (re.test(t)) { wanted = bases.slice(); break; }
    }
    let fallback = false;
    if (!wanted) { wanted = [DEFAULT_PLA, 'Generic PLA']; fallback = true; }
    if (wanted[0] === DEFAULT_PLA && !fallback) {
      const kw = t === 'SILK' ? PLA_BY_KEYWORD[0] : PLA_BY_KEYWORD.find(([re]) => re.test(name));
      if (kw) wanted.unshift(...kw[1]);
    }
    for (const base of wanted) {
      const found = find(base);
      if (found) return { name: found.name, fallback };
    }
    const last = find(DEFAULT_PLA) || find('Generic PLA') || compatible[0];
    return { name: last.name, fallback: true };
  }

  // ---------------------------------------------------------------------------
  // Placas e posicoes (mesma ideia da extensao do U1: grade de placas = mesa x 1.2)
  // ---------------------------------------------------------------------------

  const PLATE_GRID_FACTOR = 1.2;

  function parseArea(value) {
    const pts = (Array.isArray(value) ? value : [value])
      .map(v => String(v ?? '').match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi))
      .filter(m => m && m.length >= 2)
      .map(m => ({ x: Number(m[0]), y: Number(m[1]) }));
    if (pts.length < 2) return null;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const w = maxX - minX, h = maxY - minY;
    if (!(w > 0 && h > 0)) return null;
    return { minX, minY, width: w, height: h, cx: minX + w / 2, cy: minY + h / 2, stepX: w * PLATE_GRID_FACTOR, stepY: h * PLATE_GRID_FACTOR };
  }

  function getMeta(block, key) {
    const re = new RegExp(`<metadata\\s+key="${key}"\\s+value="([^"]*)"`);
    const m = block.match(re);
    return m ? m[1] : null;
  }

  function parsePlates(modelSettingsXml) {
    const plates = [];
    const plateRe = /<plate>([\s\S]*?)<\/plate>/g;
    let m;
    while ((m = plateRe.exec(modelSettingsXml))) {
      const body = m[1];
      const instances = [];
      const instRe = /<model_instance>([\s\S]*?)<\/model_instance>/g;
      let im;
      while ((im = instRe.exec(body))) {
        instances.push({ objectId: getMeta(im[1], 'object_id'), instanceId: Number(getMeta(im[1], 'instance_id') || 0) });
      }
      plates.push({ id: getMeta(body, 'plater_id') || String(plates.length + 1), instances });
    }
    return plates;
  }

  function parsePlateSequences(modelSettingsXml) {
    const out = [];
    const plateRe = /<plate>([\s\S]*?)<\/plate>/g;
    let m;
    while ((m = plateRe.exec(modelSettingsXml))) {
      out.push({ id: getMeta(m[1], 'plater_id') || String(out.length + 1), sequence: getMeta(m[1], 'print_sequence') });
    }
    return out;
  }

  // Move as instancias de cada placa da grade da mesa de origem para a grade da K2.
  function repositionPlates(modelXml, modelSettingsXml, sourceArea, targetArea, report) {
    const info = { applied: false, movedPlates: 0, movedItems: 0, skippedPlates: [] };
    report.plates = info;
    if (!modelXml || !modelSettingsXml || !sourceArea || !targetArea) return null;

    const dcx = targetArea.cx - sourceArea.cx;
    const dcy = targetArea.cy - sourceArea.cy;
    const dgx = targetArea.stepX - sourceArea.stepX;
    const dgy = targetArea.stepY - sourceArea.stepY;
    if (Math.abs(dcx) < 1e-6 && Math.abs(dcy) < 1e-6 && Math.abs(dgx) < 1e-6 && Math.abs(dgy) < 1e-6) {
      info.reason = 'mesma mesa';
      return null;
    }

    // itens do <build>, na ordem: o N-esimo item de um objeto e a instancia N
    const buildMatch = modelXml.match(/<build\b[^>]*>([\s\S]*?)<\/build>/);
    if (!buildMatch) return null;
    const items = [];
    const itemRe = /<item\b[^>]*\/>/g;
    let im;
    const buildStart = buildMatch.index + buildMatch[0].indexOf(buildMatch[1]);
    while ((im = itemRe.exec(buildMatch[1]))) {
      const tag = im[0];
      const objectId = (tag.match(/\bobjectid="([^"]*)"/) || [])[1];
      const tr = (tag.match(/\btransform="([^"]*)"/) || [])[1];
      items.push({ tag, start: buildStart + im.index, objectId, transform: tr ? tr.trim().split(/\s+/).map(Number) : null });
    }
    const byObject = new Map();
    for (const it of items) {
      if (!byObject.has(it.objectId)) byObject.set(it.objectId, []);
      byObject.get(it.objectId).push(it);
    }

    const replacements = [];
    for (const plate of parsePlates(modelSettingsXml)) {
      const linked = plate.instances.map(inst => (byObject.get(inst.objectId) || [])[inst.instanceId]);
      if (!linked.length) continue;
      if (linked.some(it => !it || !it.transform || it.transform.length !== 12 || it.transform.some(v => !Number.isFinite(v)))) {
        info.skippedPlates.push(plate.id);
        continue;
      }
      const cells = new Set(linked.map(it => {
        const col = Math.round((it.transform[9] - sourceArea.cx) / sourceArea.stepX);
        const row = Math.round((sourceArea.cy - it.transform[10]) / sourceArea.stepY);
        return `${col}:${row}`;
      }));
      if (cells.size !== 1) { info.skippedPlates.push(plate.id); continue; }
      const [col, row] = [...cells][0].split(':').map(Number);
      const dx = dcx + col * dgx;
      const dy = dcy - row * dgy;
      if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) continue;
      for (const it of linked) {
        const t = it.transform.slice();
        t[9] += dx; t[10] += dy;
        const serialized = t.map(v => String(Math.round(v * 1e8) / 1e8)).join(' ');
        replacements.push({ start: it.start, tag: it.tag, newTag: it.tag.replace(/\btransform="[^"]*"/, `transform="${serialized}"`) });
        info.movedItems++;
      }
      info.movedPlates++;
    }
    if (!replacements.length) return null;
    replacements.sort((a, b) => b.start - a.start);
    let out = modelXml;
    for (const r of replacements) {
      out = out.slice(0, r.start) + r.newTag + out.slice(r.start + r.tag.length);
    }
    info.applied = true;
    info.offset = { x: dcx, y: dcy };
    return out;
  }

  // ---------------------------------------------------------------------------
  // Metadados do 3MF
  // ---------------------------------------------------------------------------

  function rewriteModelHeader(modelXml, meta) {
    let out = modelXml;
    if (/<metadata name="Application">[^<]*<\/metadata>/.test(out)) {
      out = out.replace(/<metadata name="Application">[^<]*<\/metadata>/, `<metadata name="Application">${xmlEscape(meta.application)}</metadata>`);
    } else {
      out = out.replace(/(<model\b[^>]*>)/, `$1\n <metadata name="Application">${xmlEscape(meta.application)}</metadata>`);
    }
    if (meta.orcaSlicerVersion) {
      if (/<metadata name="OrcaSlicer">[^<]*<\/metadata>/.test(out)) {
        out = out.replace(/<metadata name="OrcaSlicer">[^<]*<\/metadata>/, `<metadata name="OrcaSlicer">${xmlEscape(meta.orcaSlicerVersion)}</metadata>`);
      } else {
        out = out.replace(/(<metadata name="Application">[^<]*<\/metadata>)/, `$1\n <metadata name="OrcaSlicer">${xmlEscape(meta.orcaSlicerVersion)}</metadata>`);
      }
    }
    return out;
  }

  // 7.3.3.6461 -> 07.03.03.6461 (como o Creality Print grava)
  function clientVersion(version) {
    return String(version || '').split('.').map((p, i) => (i < 3 ? p.padStart(2, '0') : p)).join('.');
  }

  // Arquivo proprio do Creality Print dentro do 3MF.
  function buildCrealityConfig(meta) {
    const today = new Date().toISOString().slice(0, 10);
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<config>',
      '    <metadata key="Company" value="Creality"/>',
      '    <metadata key="Application" value="Creality_Print"/>',
      `    <metadata key="AppVersion" value="${xmlEscape(meta.projectVersion || '')}"/>`,
      '    <metadata key="AppStage" value="Release"/>',
      '    <metadata key="FileVersion" value="1.0"/>',
      '    <metadata key="FileType" value="Undefined"/>',
      `    <metadata key="ProfileVersion" value="${xmlEscape(meta.profileVersion || '')}"/>`,
      `    <metadata key="CreationDate" value="${today}"/>`,
      '</config>',
      '',
    ].join('\n');
  }

  function buildSliceInfo(meta) {
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<config>',
      '  <header>',
      '    <header_item key="X-CX-Client-Type" value="creality_print"/>',
      `    <header_item key="X-CX-Client-Version" value="${xmlEscape(clientVersion(meta.projectVersion))}"/>`,
      '  </header>',
      '</config>',
      '',
    ].join('\n');
  }

  function rewriteModelSettings(xml, filamentCount, extruderMap) {
    let out = xml;
    // remapeia filamento de objetos/partes (so quando houve juncao de filamentos)
    if (extruderMap) {
      out = out.replace(/(<metadata\s+key="extruder"\s+value=")(\d+)(")/g, (all, a, v, b) => {
        const mapped = extruderMap[Number(v)];
        return mapped ? `${a}${mapped}${b}` : all;
      });
    }
    // o Creality Print nao grava mapas de filamento/bico por placa (sao da Bambu)
    out = out.replace(/<plate>([\s\S]*?)<\/plate>/g, (all, body) => {
      const b = body
        .replace(/\s*<metadata\s+key="filament_volume_maps"\s+value="[^"]*"\s*\/>/g, '')
        .replace(/\s*<metadata\s+key="filament_maps"\s+value="[^"]*"\s*\/>/g, '')
        .replace(/\s*<metadata\s+key="filament_nozzle_maps"\s+value="[^"]*"\s*\/>/g, '')
        .replace(/\s*<metadata\s+key="filament_map_mode"\s+value="[^"]*"\s*\/>/g, '')
        .replace(/\s*<metadata\s+key="gcode_file"\s+value="[^"]*"\s*\/>/g, '');
      return `<plate>${b}</plate>`;
    });
    return out;
  }

  // ---------------------------------------------------------------------------
  // Conversao principal
  // ---------------------------------------------------------------------------

  async function convertProject(inputBytes, userOptions, env) {
    const JSZip = env.JSZip;
    const loadJson = env.loadJson;
    const options = { ...DEFAULT_OPTIONS, ...(userOptions || {}) };
    const report = {
      engineVersion: ENGINE_VERSION,
      warnings: [],
      actions: [],
      mergedKeys: [],
      blockedKeys: [],
      skippedKeys: [],
    };

    const modelInfo = BRAND.models.find(m => m.id === options.printerModel);
    if (!modelInfo) throw new Error(`Impressora desconhecida: ${options.printerModel}`);
    const modelLabel = modelInfo.label;
    const assetRoot = 'assets/ck/' + modelInfo.family + '/';
    const zip = await JSZip.loadAsync(inputBytes);
    const settingsFile = zip.file('Metadata/project_settings.config');
    if (!zip.file('3D/3dmodel.model')) {
      throw new Error('O arquivo não é um projeto 3MF válido (falta 3D/3dmodel.model).');
    }
    let source = {};
    if (settingsFile) {
      source = JSON.parse(await settingsFile.async('string'));
    } else {
      report.warnings.push(`O 3MF não tem configurações de impressão (não veio do Bambu Studio/MakerWorld); usados só os perfis de fábrica da ${modelLabel}.`);
    }
    report.source = {
      printer: String(source.printer_settings_id || source.printer_model || ''),
      printProfile: String(source.print_settings_id || ''),
      filaments: Array.isArray(source.filament_settings_id) ? source.filament_settings_id.slice() : [],
      application: '',
    };

    const index = await loadJson(assetRoot + 'index.json');
    const machineEntry = chooseMachine(index, options, source, report);
    const processEntry = chooseProcess(index, machineEntry.name, options, source, report);

    // ---------------- filamentos
    const srcColors = Array.isArray(source.filament_colour) && source.filament_colour.length
      ? source.filament_colour.slice() : ['#FFFFFF'];
    const srcTypes = Array.isArray(source.filament_type) ? source.filament_type : [];
    const srcNames = Array.isArray(source.filament_settings_id) ? source.filament_settings_id : [];
    const aceSlots = 4; // entradas de um CFS

    const filamentPlan = srcColors.map((color, i) => {
      const choice = chooseFilamentName(index, machineEntry, srcTypes[i] || 'PLA', srcNames[i] || '');
      if (choice.fallback) {
        report.warnings.push(`Filamento ${i + 1} (${srcNames[i] || srcTypes[i] || '?'}) sem equivalente direto na ${modelLabel}; usado ${choice.name}.`);
      }
      return { color: String(color).toUpperCase().slice(0, 7), preset: choice.name, source: srcNames[i] || '', type: srcTypes[i] || '' };
    });
    if (filamentPlan.length > aceSlots) {
      report.warnings.push(`O projeto usa ${filamentPlan.length} cores. Um CFS tem ${aceSlots} entradas: com um CFS só, junte cores no Creality Print ou troque carretéis durante a impressão.`);
    }
    if (options.padFilaments && filamentPlan.length < aceSlots) {
      const palette = ['#FFFFFF', '#000000', '#898989', '#C12E1F', '#0A2989', '#FEC600'];
      const used = new Set(filamentPlan.map(f => f.color));
      const extraColors = palette.filter(c => !used.has(c));
      while (filamentPlan.length < aceSlots) {
        filamentPlan.push({ color: extraColors.shift() || '#FFFFFF', preset: filamentPlan[0].preset, source: '', type: '', padded: true });
      }
    }

    const data = await loadProfileData(loadJson, assetRoot, index, machineEntry, processEntry, filamentPlan.map(f => f.preset));
    const meta = index.generatedFrom || {};

    // ---------------- base: o que o Creality Print grava num projeto novo
    const base = { ...clone(data.machine), ...clone(data.process) };
    const combined = clone(base);
    const machineKeys = new Set(index.keys.machine);
    const filamentKeys = new Set(index.keys.filament);

    // ---------------- ajustes do autor
    if (settingsFile && options.keepAuthorSettings) {
      const keys = new Set(splitDiff(source.different_settings_to_system));
      // as primeiras posicoes da lista sao do processo; as outras sao de filamento/impressora
      const processDiff = Array.isArray(source.different_settings_to_system)
        ? splitDiff(source.different_settings_to_system[0]) : [...keys];
      const candidates = new Set(processDiff);
      if (options.printProfileMode !== 'force') {
        for (const k of ['layer_height', 'initial_layer_print_height']) if (source[k] !== undefined) candidates.add(k);
      }
      for (const key of candidates) {
        if (source[key] === undefined) { report.skippedKeys.push({ key, reason: 'ausente no projeto' }); continue; }
        if (!(key in combined)) { report.skippedKeys.push({ key, reason: 'o Creality Print não tem esta opção' }); continue; }
        if (machineKeys.has(key) || filamentKeys.has(key) || isBlockedKey(key)) {
          report.blockedKeys.push({ key, value: source[key], kept: combined[key] });
          continue;
        }
        const value = coerceToTarget(source[key], combined[key]);
        if (!sameValue(value, combined[key])) {
          report.mergedKeys.push({ key, from: combined[key], to: value });
          combined[key] = value;
        }
      }
    }

    // posicao da torre de purga escolhida pelo autor (por placa)
    const sourceArea = parseArea(source.printable_area);
    const targetArea = parseArea(combined.printable_area);
    if (Array.isArray(source.wipe_tower_x) && Array.isArray(source.wipe_tower_y) && source.wipe_tower_x.length) {
      const dx = sourceArea && targetArea ? targetArea.cx - sourceArea.cx : 0;
      const dy = sourceArea && targetArea ? targetArea.cy - sourceArea.cy : 0;
      const maxX = targetArea ? targetArea.minX + targetArea.width - num(combined.prime_tower_width || 30) - 5 : 200;
      const maxY = targetArea ? targetArea.minY + targetArea.height - 40 : 200;
      combined.wipe_tower_x = source.wipe_tower_x.map(v => String(Math.max(5, Math.min(maxX, num(v) + dx))));
      combined.wipe_tower_y = source.wipe_tower_y.map(v => String(Math.max(5, Math.min(maxY, num(v) + dy))));
      // a torre da K2 tem tamanho proprio; se a do autor era bem mais
      // estreita, a posicao dele pode nao ter espaco para ela
      const srcWidth = num(source.prime_tower_width);
      const dstWidth = num(combined.prime_tower_width);
      if (srcColors.length > 1 && Number.isFinite(srcWidth) && Number.isFinite(dstWidth) && srcWidth < dstWidth - 10) {
        report.warnings.push(`O autor usou uma torre de purga de ${srcWidth} mm de largura; a da ${modelLabel} tem ${dstWidth} mm e ficou na posição que ele escolheu. Se o fatiador acusar conflito com a peça, arraste a torre para um canto livre.`);
      }
    }

    // ---------------- regras de compatibilidade
    const hasVariableLayer = !!zip.file('Metadata/layer_heights_profile.txt');
    if (options.autoFixTreeSupportVariableLayer && hasVariableLayer && String(combined.enable_support) === '1'
        && /tree/i.test(String(combined.support_type)) && /^(default|organic|tree_organic)?$/i.test(String(combined.support_style || ''))) {
      combined.support_style = 'tree_hybrid';
      report.actions.push('Altura de camada variável + suporte em árvore: estilo do suporte trocado para Híbrido (o fatiador não aceita Orgânico com camada variável).');
    }
    if (num(combined.raft_first_layer_expansion) < 0) {
      combined.raft_first_layer_expansion = base.raft_first_layer_expansion;
      report.actions.push(`Expansão negativa da 1ª camada da balsa voltou ao padrão da ${modelLabel}.`);
    }
    if (num(combined.tree_support_wall_count) < 0) {
      combined.tree_support_wall_count = base.tree_support_wall_count;
      report.actions.push(`Paredes do suporte em árvore em "automático" (valor que o Creality Print não aceita): voltou ao padrão da ${modelLabel}.`);
    }
    if (options.forceExcludeObject) {
      combined.exclude_object = '1';
      report.actions.push('Excluir objeto ativado.');
    }

    // ---------------- filamentos no formato do projeto (uma posicao por filamento)
    const nFil = data.filaments.length;
    for (const key of index.keys.filament) {
      combined[key] = data.filaments.map(f => {
        const v = f.flat[key];
        return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
      });
    }
    // listas iguais para todos os filamentos, mas com uma posicao por filamento
    for (const key of index.keys.uniformPerFilament || []) {
      if (key in combined) combined[key] = Array(nFil).fill(String(first(combined[key]) ?? ''));
    }
    combined.filament_settings_id = data.filaments.map(f => f.entry.name);
    combined.filament_ids = data.filaments.map(f => f.entry.filamentId || '');
    combined.filament_colour = filamentPlan.map(f => f.color);
    combined.filament_multi_colour = filamentPlan.map(f => f.color);
    combined.filament_colour_type = Array(nFil).fill('1');
    combined.filament_map = Array(nFil).fill('1');
    // variante do bico de cada filamento, como o Creality Print numera
    {
      const variant = { '0.4': '0', '0.2': '1', '0.6': '2', '0.8': '3' }[String(first(combined.nozzle_diameter))];
      if (variant !== undefined) combined.filament_nozzle_variant = Array(nFil).fill(variant);
    }
    combined.transmittance_matrix = Array(nFil * nFil).fill('0.8');
    // o grafico fluxo x temperatura e do filamento; no projeto vale o do primeiro
    {
      const graph = data.filaments[0] && data.filaments[0].flat.__material_flow_temp_graph;
      if (graph) combined.material_flow_temp_graph = graph;
    }
    combined.flush_volumes_vector = Array(nFil * 2).fill('140');
    {
      // matriz de purga N x N (bico unico): a do autor quando existe
      const srcMatrix = Array.isArray(source.flush_volumes_matrix) ? source.flush_volumes_matrix : [];
      const srcN = srcColors.length;
      const hasSource = srcMatrix.length >= srcN * srcN && srcN > 0;
      const matrix = [];
      for (let r = 0; r < nFil; r++) {
        for (let c = 0; c < nFil; c++) {
          let v = r === c ? '0' : '280';
          if (hasSource && r < srcN && c < srcN) v = String(srcMatrix[r * srcN + c]);
          matrix.push(v);
        }
      }
      combined.flush_volumes_matrix = matrix;
      report.flush = { fromAuthor: hasSource };
    }

    // ---------------- identificacao do projeto
    combined.printer_settings_id = machineEntry.name;
    combined.print_settings_id = processEntry.name;
    combined.print_compatible_printers = processEntry.compatiblePrinters.slice();
    combined.name = 'project_settings';
    combined.from = 'project';
    combined.version = meta.projectVersion || combined.version;
    if (machineEntry.defaultBedType) combined.curr_bed_type = machineEntry.defaultBedType;
    // alguns filamentos de fabrica nao aceitam a mesa padrao do modelo (temperatura 0):
    // o fatiador recusa fatiar. Fica a primeira mesa que todos os filamentos aceitam.
    {
      const BED_KEYS = {
        'Cool Plate': 'cool_plate_temp', 'Textured PEI Plate': 'textured_plate_temp',
        'High Temp Plate': 'hot_plate_temp', 'Epoxy Resin Plate': 'epoxy_resin_plate_temp',
        'Engineering Plate': 'eng_plate_temp',
      };
      const accepts = bed => {
        const list = combined[BED_KEYS[bed]];
        return Array.isArray(list) && list.length > 0 && list.every(v => num(v) > 0);
      };
      const current = combined.curr_bed_type;
      if (BED_KEYS[current] && !accepts(current)) {
        const other = ['Textured PEI Plate', 'High Temp Plate', 'Cool Plate', 'Epoxy Resin Plate', 'Engineering Plate'].find(accepts);
        if (other) {
          combined.curr_bed_type = other;
          report.actions.push(`Um dos filamentos não aceita a mesa "${current}" (padrão da ${modelLabel}); o projeto ficou com a mesa "${other}". Confira no Creality Print qual mesa você usa.`);
        }
      }
    }

    // lista de ajustes alterados em relacao ao perfil de sistema: sem ela o
    // fatiador descarta os valores ao abrir o projeto na tela.
    const uniformKeys = new Set(index.keys.uniformPerFilament || []);
    const processChanged = Object.keys(combined).filter(k =>
      !machineKeys.has(k) && !filamentKeys.has(k) && !PROJECT_STATE_KEYS.has(k)
      && k in base && !sameValue(uniformKeys.has(k) ? first(combined[k]) : combined[k], uniformKeys.has(k) ? first(base[k]) : base[k]));
    const n = data.filaments.length;
    combined.different_settings_to_system = [processChanged.sort().join(';'), ...Array(n).fill(''), ''];
    delete combined.inherits_group;            // o Creality Print nao grava

    // ordem das chaves igual a do Creality Print
    const ordered = {};
    for (const k of index.keys.projectOrder) if (k in combined) ordered[k] = combined[k];
    for (const k of Object.keys(combined)) if (!(k in ordered)) ordered[k] = combined[k];

    report.target = {
      printer: machineEntry.name,
      process: processEntry.name,
      filaments: filamentPlan.map((f, i) => ({ slot: i + 1, preset: data.filaments[i].entry.name, color: f.color, from: f.source, padded: !!f.padded })),
      changedProcessKeys: processChanged,
    };

    // ---------------- arquivos do 3MF
    const modelFile = zip.file('3D/3dmodel.model');
    let modelXml = await modelFile.async('string');
    report.source.application = (modelXml.match(/<metadata name="Application">([^<]*)<\/metadata>/) || [])[1] || '';
    const modelSettingsFile = zip.file('Metadata/model_settings.config');
    let modelSettingsXml = modelSettingsFile ? await modelSettingsFile.async('string') : null;

    if (options.fixPlatePositions) {
      const moved = repositionPlates(modelXml, modelSettingsXml, sourceArea, targetArea, report);
      if (moved) {
        modelXml = moved;
        report.actions.push(`Placas reposicionadas da mesa de origem para a mesa da ${modelLabel} (${report.plates.movedPlates} placa(s)).`);
      }
      if (report.plates && report.plates.skippedPlates.length) {
        report.warnings.push(`Placas não reposicionadas (confira no Creality Print): ${report.plates.skippedPlates.join(', ')}`);
      }
    }
    if (sourceArea && targetArea && (sourceArea.width > targetArea.width + 0.5 || sourceArea.height > targetArea.height + 0.5)) {
      report.warnings.push(`A mesa de origem (${sourceArea.width}x${sourceArea.height} mm) é maior que a da ${modelLabel} (${targetArea.width}x${targetArea.height} mm); confira se as peças cabem.`);
    }
    // Impressao "objeto por objeto": a folga do cabecote muda de maquina para
    // maquina. Nao muda a escolha do autor, so avisa.
    {
      const byObjectPlates = modelSettingsXml
        ? parsePlateSequences(modelSettingsXml).filter(p => p.sequence === 'by object').map(p => p.id)
        : [];
      const projectByObject = String(combined.print_sequence) === 'by object';
      if (byObjectPlates.length || projectByObject) {
        const where = byObjectPlates.length ? `placa(s) ${byObjectPlates.join(', ')}` : 'o projeto';
        report.warnings.push(`${where[0].toUpperCase()}${where.slice(1)} usa impressão "objeto por objeto". Se o Creality Print acusar peças próximas demais, use "Organizar" nessa placa ou mude para "Por camada".`);
      }
    }
    modelXml = rewriteModelHeader(modelXml, meta);
    if (modelSettingsXml) modelSettingsXml = rewriteModelSettings(modelSettingsXml, n, null);
    // texto 3D do Bambu Studio -> texto editavel no fatiador de destino
    if (modelSettingsXml && TEXT && options.editableText !== false) {
      try {
        const texts = await TEXT.translateTexts(modelSettingsXml, modelXml, async rel => {
          const f = zip.file(rel);
          return f ? f.async('string') : null;
        }, { platform: options.platform });
        if (texts.converted) {
          modelSettingsXml = texts.xml;
          report.actions.push(`Texto 3D do autor convertido para edição no Creality Print (${texts.converted} texto(s)).`);
        }
        report.texts = { converted: texts.converted, skipped: texts.skipped };
      } catch (e) {
        report.texts = { converted: 0, skipped: 0, error: String(e && e.message || e) };
      }
    }

    const out = new JSZip();
    const removed = [];
    for (const name of Object.keys(zip.files)) {
      const entry = zip.files[name];
      const safe = name.replace(/\\/g, '/').replace(/^\/+/, '');
      if (safe.startsWith('..') || safe.includes('/../')) continue;
      if (entry.dir) { out.folder(name); continue; }
      if (/^Metadata\/plate_\d+\.gcode(\.md5)?$/i.test(name) || /\.gcode$/i.test(name)) { removed.push(name); continue; }
      if (name === 'Metadata/project_settings.config') continue;
      if (name === 'Metadata/slice_info.config') continue;
      if (name === 'Metadata/creality.config') continue;
      if (name === '3D/3dmodel.model') { out.file(name, modelXml); continue; }
      if (name === 'Metadata/model_settings.config' && modelSettingsXml) { out.file(name, modelSettingsXml); continue; }
      out.file(name, await entry.async('uint8array'));
    }
    out.file('Metadata/project_settings.config', JSON.stringify(ordered, null, 4));
    out.file('Metadata/slice_info.config', buildSliceInfo(meta));
    out.file('Metadata/creality.config', buildCrealityConfig(meta));
    if (removed.length) report.actions.push(`G-code fatiado para a impressora de origem removido (${removed.length} arquivo(s)).`);

    const bytes = await out.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    return { bytes, report, settings: ordered };
  }

  const api = { ENGINE_VERSION, DEFAULT_OPTIONS, convertProject, isBlockedKey, chooseFilamentName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CKEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
