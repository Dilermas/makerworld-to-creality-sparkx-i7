// Pagina de opcoes: configuracoes da conversao + conversao de 3MF local.

(() => {
  'use strict';

  const PT = /^pt/i.test(navigator.language || '');

  const EN = {
    subtitle: 'Converts MakerWorld profiles and Bambu Studio projects into Creality Print projects for your Creality printer. Pick the model below.',
    printerTitle: 'Printer', model: 'Model', nozzle: 'Nozzle', nozzleAuto: 'Same as the project (default 0.4)',
    processTitle: 'Print profile', recommended: 'recommended',
    preserveTitle: "Keep the author's profile", preserveHelp: 'Uses the printer Standard profile with the same layer height as the project and applies everything the author changed on top.',
    forceTitle: 'Always use this profile:',
    keepAuthorTitle: "Apply the author's settings",
    keepAuthorHelp: 'Quality, strength (walls, infill, top/bottom), supports, speeds, seam and the other settings changed by the author. Temperatures, fans, retraction, prime tower and accelerations always stay at the printer factory values.',
    filamentTitle: 'Filaments',
    filamentHelp: "The author's project references Bambu filament profiles, which Creality Print does not have. Each filament keeps the author's color and gets the Creality profile for the same material (PLA, PLA Silk, PLA Matte, PETG, TPU…). Swap in your own filament in the slicer.",
    padTitle: 'Fill up to 4 filaments', padHelp: "One per CFS slot. When off, the project keeps only the author's colors.",
    adjustTitle: 'Automatic adjustments', platesTitle: 'Reposition plates',
    platesHelp: 'When the project was made for a different bed size (A1 mini, H2D, H2S…), moves each plate to the bed of the chosen model.',
    excludeTitle: 'Enable “Exclude object”', excludeHelp: 'Lets you cancel a single part mid-print from the printer screen.',
    downloadTitle: 'Converted file download', downloadMethod: 'Method', dlStandard: 'Standard',
    dlForce: 'Force filename (Chrome API)', dlNative: 'Native HTML download',
    downloadHelp: 'Use Standard. If the file gets a random name or loses “.3mf”, try “Force filename”. If a download manager complains, try “Native HTML”.',
    localTitle: 'Convert a 3MF already on your computer', dropText: 'Drop a MakerWorld / Bambu Studio .3mf file here',
    pickButton: 'Choose 3MF file',
    footer1: 'Everything runs in your browser: no file is uploaded anywhere.', footer2: 'Based on the extension',
    footer3: 'Always review the project in Creality Print before printing.',
  };

  const MSG = PT ? {
    saved: 'Configurações salvas',
    converting: 'Convertendo…',
    done: 'Pronto! Arquivo salvo em Downloads:',
    failed: 'A conversão falhou',
    notThreeMf: 'Escolha um arquivo .3mf',
    source: 'Origem', target: 'Destino', printer: 'Impressora', process: 'Perfil de processo',
    filaments: 'Filamentos', slot: 'Filamento', preset: 'Perfil', color: 'Cor', from: 'No projeto original',
    padded: '(completado)', authorSettings: 'Ajustes do autor aplicados', none: 'nenhum',
    kept: 'Mantidos da impressora (dependem da máquina)', actions: 'Ajustes automáticos', open: 'Abra o arquivo no Creality Print, confira e fatie.',
    layer: 'camada',
  } : {
    saved: 'Settings saved',
    converting: 'Converting…',
    done: 'Done! File saved to Downloads:',
    failed: 'Conversion failed',
    notThreeMf: 'Choose a .3mf file',
    source: 'Source', target: 'Target', printer: 'Printer', process: 'Process profile',
    filaments: 'Filaments', slot: 'Filament', preset: 'Profile', color: 'Color', from: 'In the original project',
    padded: '(filled)', authorSettings: "Author's settings applied", none: 'none',
    kept: 'Kept from the printer (machine dependent)', actions: 'Automatic adjustments', open: 'Open the file in Creality Print, review and slice.',
    layer: 'layer',
  };

  if (!PT) {
    document.documentElement.lang = 'en';
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const text = EN[el.dataset.i18n];
      if (text) el.textContent = text;
    });
  }

  const $ = id => document.getElementById(id);
  const storage = chrome.storage.sync;
  let settings = { ...CK_SETTING_DEFAULTS };
  let index = null;

  $('version').textContent = 'v' + chrome.runtime.getManifest().version;

  async function loadJson(rel) {
    const r = await fetch(chrome.runtime.getURL(rel));
    if (!r.ok) throw new Error(`${rel}: HTTP ${r.status}`);
    return r.json();
  }

  // cada familia de modelos tem a sua pasta de perfis
  async function loadIndex() {
    try {
      index = await loadJson('assets/ck/' + ckBrandModel(settings.printerModel).family + '/index.json');
    } catch (e) {
      console.error(e);
      index = null;
    }
  }

  function machineNameFor(model, nozzle) {
    const n = nozzle === 'auto' ? '0.4' : nozzle;
    return `${model} ${n} nozzle`;
  }

  function fillLayerOptions() {
    const select = $('forcedLayerHeight');
    const machine = machineNameFor(settings.printerModel, settings.nozzle);
    const processes = (index?.processes || [])
      .filter(p => p.compatiblePrinters.includes(machine) && p.standard !== false)
      .sort((a, b) => Number(a.layerHeight) - Number(b.layerHeight));
    select.replaceChildren(...processes.map(p => {
      const o = document.createElement('option');
      o.value = Number(p.layerHeight).toFixed(2);
      o.textContent = p.name;
      return o;
    }));
    const wanted = Number(settings.forcedLayerHeight).toFixed(2);
    if ([...select.options].some(o => o.value === wanted)) select.value = wanted;
  }

  // so os bicos que o modelo escolhido tem
  function fillNozzleOptions() {
    const select = $('nozzle');
    const have = [...new Set((index?.machines || []).filter(m => m.model === settings.printerModel).map(m => m.nozzle))]
      .sort((a, b) => Number(a) - Number(b));
    [...select.options].forEach(o => { if (o.value !== 'auto') o.remove(); });
    for (const n of have) {
      const o = document.createElement('option');
      o.value = n;
      o.textContent = n + ' mm';
      select.append(o);
    }
    if (settings.nozzle !== 'auto' && !have.includes(settings.nozzle)) settings.nozzle = 'auto';
  }

  function render() {
    $('printerModel').value = settings.printerModel;
    fillNozzleOptions();
    $('nozzle').value = settings.nozzle;
    document.querySelectorAll('input[name=printProfileMode]').forEach(r => { r.checked = r.value === settings.printProfileMode; });
    document.querySelectorAll('input[name=filamentPresetMode]').forEach(r => { r.checked = r.value === settings.filamentPresetMode; });
    $('keepAuthorSettings').checked = settings.keepAuthorSettings !== false;
    $('padFilaments').checked = settings.padFilaments === true;
    $('fixPlatePositions').checked = settings.fixPlatePositions !== false;
    $('forceExcludeObject').checked = settings.forceExcludeObject === true;
    $('downloadMethod').value = resolveU1DownloadMethod(settings);
    fillLayerOptions();
  }

  let savedTimer = null;
  async function save(patch) {
    settings = { ...settings, ...patch };
    if ('downloadMethod' in patch) {
      settings.forceDownloadFilename = settings.downloadMethod === 'chrome-api-force';
    }
    await storage.set(settings);
    $('saved').textContent = MSG.saved;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { $('saved').textContent = ''; }, 1600);
  }

  function bind() {
    $('printerModel').addEventListener('change', async e => {
      settings.printerModel = e.target.value;
      await loadIndex();
      fillNozzleOptions();
      save({ printerModel: e.target.value, nozzle: settings.nozzle }).then(render);
    });
    $('nozzle').addEventListener('change', e => { save({ nozzle: e.target.value }).then(fillLayerOptions); });
    document.querySelectorAll('input[name=filamentPresetMode]').forEach(r => r.addEventListener('change', () => save({ filamentPresetMode: r.value })));
    $('forcedLayerHeight').addEventListener('change', e => save({ forcedLayerHeight: e.target.value, printProfileMode: 'force' }).then(render));
    document.querySelectorAll('input[name=printProfileMode]').forEach(r => r.addEventListener('change', () => save({ printProfileMode: r.value })));
    for (const id of ['keepAuthorSettings', 'padFilaments', 'fixPlatePositions', 'forceExcludeObject']) {
      $(id).addEventListener('change', e => save({ [id]: e.target.checked }));
    }
    $('downloadMethod').addEventListener('change', e => save({ downloadMethod: e.target.value }));

    const drop = $('drop');
    $('pick').addEventListener('click', () => $('file').click());
    $('file').addEventListener('change', e => { if (e.target.files[0]) convertLocal(e.target.files[0]); e.target.value = ''; });
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => {
      e.preventDefault();
      drop.classList.remove('over');
      const f = e.dataTransfer.files[0];
      if (f) convertLocal(f);
    });
  }

  // ---------------------------------------------------------------- conversao local

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'style') node.style.cssText = v;
      else node.setAttribute(k, v);
    }
    for (const c of children.flat()) {
      if (c == null) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function showResult(kind, nodes) {
    const box = $('result');
    box.hidden = false;
    box.className = 'result ' + kind;
    box.replaceChildren(...nodes.filter(n => n != null));
  }

  function reportNodes(report, fileName) {
    const t = report.target;
    const rows = t.filaments.map(f => el('tr', {},
      el('td', {}, f.slot),
      el('td', {}, el('span', { class: 'swatch', style: `background:${f.color}` }), f.color),
      el('td', {}, f.preset),
      el('td', {}, f.padded ? MSG.padded : (f.from || '—'))));
    const merged = report.mergedKeys.map(m => el('li', {}, el('code', {}, m.key), ` ${JSON.stringify(m.from)} → ${JSON.stringify(m.to)}`));
    const kept = report.blockedKeys.map(m => el('li', {}, el('code', {}, m.key)));
    return [
      el('h3', {}, MSG.done),
      el('p', {}, el('b', {}, fileName), el('br'), MSG.open),
      ...report.warnings.map(w => el('div', { class: 'warn' }, '⚠ ', w)),
      el('p', {}, el('b', {}, MSG.source + ': '), `${report.source.printer || '?'} · ${report.source.printProfile || '?'}`,
        el('br'), el('b', {}, MSG.target + ': '), `${t.printer} · ${t.process}`),
      el('table', {}, el('tr', {}, el('th', {}, MSG.slot), el('th', {}, MSG.color), el('th', {}, MSG.preset), el('th', {}, MSG.from)), rows),
      el('details', {}, el('summary', {}, `${MSG.authorSettings} (${report.mergedKeys.length})`),
        merged.length ? el('ul', {}, merged) : el('p', {}, MSG.none)),
      kept.length ? el('details', {}, el('summary', {}, `${MSG.kept} (${kept.length})`), el('ul', {}, kept)) : null,
      report.actions.length ? el('details', { open: '' }, el('summary', {}, MSG.actions), el('ul', {}, report.actions.map(a => el('li', {}, a)))) : null,
    ];
  }

  function downloadBytes(bytes, filename) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const method = resolveU1DownloadMethod(settings);
    if (method === 'native-html') {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false }, id => {
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(id);
      });
    });
  }

  async function convertLocal(file) {
    if (!/\.3mf$/i.test(file.name)) {
      showResult('err', [el('h3', {}, MSG.failed), el('p', {}, MSG.notThreeMf)]);
      return;
    }
    $('pick').disabled = true;
    showResult('', [el('p', {}, MSG.converting, ' ', file.name)]);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { bytes: out, report } = await CKEngine.convertProject(bytes, settings, { JSZip, loadJson });
      const suffix = '-' + ckBrandModel(settings.printerModel).label.replace(/\s+/g, '') + '.3mf';
      const outName = file.name.replace(/\.3mf$/i, '').replace(/[\\/:*?"<>|]+/g, '_') + suffix;
      await downloadBytes(out, outName);
      showResult('ok', reportNodes(report, outName));
      console.log('[CK Converter] report', report);
    } catch (err) {
      console.error(err);
      showResult('err', [el('h3', {}, MSG.failed), el('p', {}, String(err?.message || err))]);
    } finally {
      $('pick').disabled = false;
    }
  }

  // ---------------------------------------------------------------- inicio

  (async () => {
    settings = await storage.get(CK_SETTING_DEFAULTS);
    $('printerModel').replaceChildren(...CK_BRAND.models.map(m => {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = `${m.label} (${m.bed})`;
      return o;
    }));
    await loadIndex();
    render();
    bind();
  })();
})();
