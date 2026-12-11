// Configuracoes da extensao (compartilhadas entre o MakerWorld e a pagina de opcoes).

const CX_SETTING_DEFAULTS = {
  // Impressora de destino
  printerModel: 'SPARKX i7',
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
