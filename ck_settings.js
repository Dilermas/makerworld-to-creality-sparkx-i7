// Configuracoes da extensao (compartilhadas entre o MakerWorld e a pagina de opcoes).

const CK_SETTING_DEFAULTS = {
  // Impressora de destino
  printerModel: 'SPARKX i7',            // um dos modelos de CK_BRAND.models
  nozzle: 'auto',                       // 'auto' = mesmo bico do projeto (0.2 / 0.4 / 0.6 / 0.8), senao 0.4

  // Perfil de processo
  printProfileMode: 'preserve',         // 'preserve' = altura de camada do autor | 'force'
  forcedLayerHeight: '0.20',
  keepAuthorSettings: true,             // aplica paredes, preenchimento, suporte... do autor

  // Filamentos
  padFilaments: false,                  // completa ate 4 filamentos (4 entradas do CFS)

  // Ajustes
  fixPlatePositions: true,              // reposiciona placas quando a mesa de origem e diferente
  forceExcludeObject: false,

  // Download do arquivo convertido (herdado da extensao do U1)
  downloadMethod: null,
  forceDownloadFilename: false,

  // Diagnostico
  debugReport: true,
  u1TestFault: 'none',
};

// Marca e modelos. "family" e a pasta de perfis em assets/ck (cada familia foi
// gerada e conferida em separado no fatiador).
const CK_BRAND = {
  vendor: 'Creality',
  slicer: 'Creality Print',
  repo: 'makerworld-to-creality-sparkx-i7',
  defaultModel: 'SPARKX i7',
  models: [
    { id: 'SPARKX i7', label: 'SPARKX i7', bed: '260 × 260 mm', family: 'i7' },
    { id: 'Creality K2', label: 'K2', bed: '260 × 260 mm', family: 'k2' },
    { id: 'Creality K2 Pro', label: 'K2 Pro', bed: '300 × 300 mm', family: 'k2' },
    { id: 'Creality K2 Plus', label: 'K2 Plus', bed: '350 × 350 mm', family: 'k2' },
    { id: 'Creality K2 SE', label: 'K2 SE', bed: '220 × 215 mm', family: 'k2' },
  ],
};

function ckBrandModel(id) {
  return CK_BRAND.models.find(m => m.id === id) ||
    CK_BRAND.models.find(m => m.id === CK_BRAND.defaultModel);
}

if (typeof globalThis !== 'undefined') {
  globalThis.CK_BRAND = CK_BRAND;
  globalThis.ckBrandModel = ckBrandModel;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CK_SETTING_DEFAULTS, CK_BRAND, ckBrandModel };
}
