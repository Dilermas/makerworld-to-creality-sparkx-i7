// Orquestrador da conversao MakerWorld/Bambu 3MF → Creality (Creality Print).
//
// Keeps the high-level workflow in one place:
// O trabalho pesado fica em ck_engine.js; aqui ficam etapas, erros e diagnostico (herdado do MakerWorld to Snapmaker U1).

const TARGET_FILAMENTS = 4;

// -----------------------------------------------------------------------------
// Conversion error and diagnostics foundation
// -----------------------------------------------------------------------------
//
// Tracks each conversion stage, normalizes failures into stable error codes,
// creates copy-ready diagnostics and supports controlled developer fault tests.

const U1_ERROR_CODES = Object.freeze({
  UNKNOWN: 'U1-UNKNOWN-001',

  RUNTIME_UNAVAILABLE: 'U1-RUNTIME-001',
  STORAGE_UNAVAILABLE: 'U1-RUNTIME-002',

  DOWNLOAD_TRIGGER_FAILED: 'U1-DL-001',
  DOWNLOAD_INTERCEPT_FAILED: 'U1-DL-002',
  DOWNLOAD_HTTP_FAILED: 'U1-DL-003',
  DOWNLOAD_TIMEOUT: 'U1-DL-004',
  OUTPUT_DOWNLOAD_FAILED: 'U1-DL-005',

  INPUT_INVALID: 'U1-INPUT-001',
  ZIP_READ_FAILED: 'U1-ZIP-001',
  PROJECT_PARSE_FAILED: 'U1-PARSE-001',
  PROJECT_SETTINGS_MISSING: 'U1-PARSE-002',

  PROFILE_RESOLUTION_FAILED: 'U1-PROFILE-001',
  PROFILE_LOAD_FAILED: 'U1-PROFILE-002',

  PROCESS_MERGE_FAILED: 'U1-BUILD-001',
  ARRAY_NORMALIZATION_FAILED: 'U1-BUILD-002',
  FILAMENT_NORMALIZATION_FAILED: 'U1-BUILD-003',
  COMPATIBILITY_FAILED: 'U1-BUILD-004',
  PRINTER_PROFILE_FAILED: 'U1-BUILD-005',
  PROJECT_BUILD_FAILED: 'U1-BUILD-006',

  METADATA_REWRITE_FAILED: 'U1-META-001',
  ZIP_WRITE_FAILED: 'U1-ZIP-002',

  REPORT_FAILED: 'U1-REPORT-001',
});

const U1_DIAGNOSTIC_STAGE_STATUS = Object.freeze({
  RUNNING: 'running',
  OK: 'ok',
  FAILED: 'failed',
});

const U1_DIAGNOSTIC_STAGES = Object.freeze({
  CAPTURE_DOWNLOAD:
    'capture-makerworld-download',

  FETCH_CAPTURED_RESPONSE:
    'fetch-captured-response',

  FETCH_CDN_FILE:
    'fetch-makerworld-cdn-file',

  READ_SETTINGS:
    'read-extension-settings',

  LOAD_PRINTER_PROFILE:
    'load-printer-profile',

  START_OUTPUT_DOWNLOAD:
    'start-output-download',

  INITIALIZE:
    'initialize-conversion',

  COPY_INPUT:
    'copy-input',

  LOAD_SOURCE_ZIP:
    'load-source-zip',

  RESOLVE_OPTIONS:
    'resolve-converter-options',

  PARSE_PROJECT:
    'parse-source-project',

  BUILD_PROJECT:
    'build-u1-project',

  REWRITE_METADATA:
    'rewrite-project-metadata',

  COPY_ZIP_ENTRIES:
    'copy-output-zip-entries',

  GENERATE_OUTPUT_ZIP:
    'generate-output-zip',

  CREATE_PROJECT_REPORT:
    'create-project-report',

  FINISHED:
    'conversion-finished',
});

const U1_DIAGNOSTIC_STAGE_LABELS = Object.freeze({
  [U1_DIAGNOSTIC_STAGES.CAPTURE_DOWNLOAD]:
    'Capture MakerWorld download',

  [U1_DIAGNOSTIC_STAGES.FETCH_CAPTURED_RESPONSE]:
    'Read captured MakerWorld response',

  [U1_DIAGNOSTIC_STAGES.FETCH_CDN_FILE]:
    'Download source 3MF from MakerWorld CDN',

  [U1_DIAGNOSTIC_STAGES.READ_SETTINGS]:
    'Read extension settings',

  [U1_DIAGNOSTIC_STAGES.LOAD_PRINTER_PROFILE]:
    'Load selected printer profile',

  [U1_DIAGNOSTIC_STAGES.START_OUTPUT_DOWNLOAD]:
    'Start converted file download',

  [U1_DIAGNOSTIC_STAGES.INITIALIZE]:
    'Initialize conversion',

  [U1_DIAGNOSTIC_STAGES.COPY_INPUT]:
    'Copy source data',

  [U1_DIAGNOSTIC_STAGES.LOAD_SOURCE_ZIP]:
    'Read source 3MF archive',

  [U1_DIAGNOSTIC_STAGES.RESOLVE_OPTIONS]:
    'Resolve converter options',

  [U1_DIAGNOSTIC_STAGES.PARSE_PROJECT]:
    'Parse source project',

  [U1_DIAGNOSTIC_STAGES.BUILD_PROJECT]:
    'Build project',

  [U1_DIAGNOSTIC_STAGES.REWRITE_METADATA]:
    'Rewrite project metadata',

  [U1_DIAGNOSTIC_STAGES.COPY_ZIP_ENTRIES]:
    'Copy output archive files',

  [U1_DIAGNOSTIC_STAGES.GENERATE_OUTPUT_ZIP]:
    'Generate converted 3MF archive',

  [U1_DIAGNOSTIC_STAGES.CREATE_PROJECT_REPORT]:
    'Create conversion report',

  [U1_DIAGNOSTIC_STAGES.FINISHED]:
    'Conversion finished',
});

function getU1DiagnosticStageLabel(stageId) {
  return (
    U1_DIAGNOSTIC_STAGE_LABELS[stageId] ||
    String(stageId || 'Unknown stage')
  );
}

const U1_STAGE_ERROR_DEFAULTS = Object.freeze({
  [U1_DIAGNOSTIC_STAGES.CAPTURE_DOWNLOAD]: {
    code:
      U1_ERROR_CODES.DOWNLOAD_TRIGGER_FAILED,

    userMessage:
      'The MakerWorld download could not be started or captured.',

    userAction:
      'Reload the MakerWorld page, make sure you are signed in, and try again.',

    buttonText:
      'Failed — reload page',
  },

  [U1_DIAGNOSTIC_STAGES.FETCH_CAPTURED_RESPONSE]: {
    code:
      U1_ERROR_CODES.DOWNLOAD_INTERCEPT_FAILED,

    userMessage:
      'The captured MakerWorld download response could not be read.',

    userAction:
      'Try the conversion again. Reload the page if the problem persists.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.FETCH_CDN_FILE]: {
    code:
      U1_ERROR_CODES.DOWNLOAD_HTTP_FAILED,

    userMessage:
      'The source 3MF could not be downloaded from MakerWorld.',

    userAction:
      'Check your connection and try the conversion again.',

    buttonText:
      'Download failed',
  },

  [U1_DIAGNOSTIC_STAGES.READ_SETTINGS]: {
    code:
      U1_ERROR_CODES.STORAGE_UNAVAILABLE,

    userMessage:
      'The extension settings could not be read.',

    userAction:
      'Reload the page. If the problem persists, reload the extension.',

    buttonText:
      'Failed — reload page',
  },

  [U1_DIAGNOSTIC_STAGES.LOAD_PRINTER_PROFILE]: {
    code:
      U1_ERROR_CODES.PROFILE_LOAD_FAILED,

    userMessage:
      'The selected custom printer profile could not be loaded.',

    userAction:
      'Reload the extension and try again.',

    buttonText:
      'Profile load failed',
  },

  [U1_DIAGNOSTIC_STAGES.START_OUTPUT_DOWNLOAD]: {
    code:
      U1_ERROR_CODES.OUTPUT_DOWNLOAD_FAILED,

    userMessage:
      'The converted file was created, but its download could not be started.',

    userAction:
      'Copy the error report and include it when reporting the download problem.',

    buttonText:
      'Download failed',
  },

  [U1_DIAGNOSTIC_STAGES.INITIALIZE]: {
    code:
      U1_ERROR_CODES.UNKNOWN,

    userMessage:
      'The conversion could not be initialized.',

    userAction:
      'Reload the MakerWorld page and try again.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.COPY_INPUT]: {
    code:
      U1_ERROR_CODES.INPUT_INVALID,

    userMessage:
      'The downloaded 3MF data is empty or invalid.',

    userAction:
      'Try downloading and converting the model again.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.LOAD_SOURCE_ZIP]: {
    code:
      U1_ERROR_CODES.ZIP_READ_FAILED,

    userMessage:
      'The downloaded 3MF archive could not be opened.',

    userAction:
      'Try the conversion again. If the problem persists, the source file may be invalid.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.RESOLVE_OPTIONS]: {
    code:
      U1_ERROR_CODES.UNKNOWN,

    userMessage:
      'The converter settings could not be prepared.',

    userAction:
      'Reload the MakerWorld page and try again.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.PARSE_PROJECT]: {
    code:
      U1_ERROR_CODES.PROJECT_PARSE_FAILED,

    userMessage:
      'The MakerWorld project could not be read.',

    userAction:
      'Try the conversion again. The error report contains the exact parsing stage.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.BUILD_PROJECT]: {
    code:
      U1_ERROR_CODES.PROJECT_BUILD_FAILED,

    userMessage:
      'The Creality Print project could not be created.',

    userAction:
      'Copy the error report and include it when reporting the problem.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.REWRITE_METADATA]: {
    code:
      U1_ERROR_CODES.METADATA_REWRITE_FAILED,

    userMessage:
      'The converted project metadata could not be written.',

    userAction:
      'Copy the error report and include it when reporting the problem.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.COPY_ZIP_ENTRIES]: {
    code:
      U1_ERROR_CODES.ZIP_WRITE_FAILED,

    userMessage:
      'The files for the converted 3MF archive could not be assembled.',

    userAction:
      'Copy the error report and include it when reporting the problem.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.GENERATE_OUTPUT_ZIP]: {
    code:
      U1_ERROR_CODES.ZIP_WRITE_FAILED,

    userMessage:
      'The converted 3MF archive could not be generated.',

    userAction:
      'Try the conversion again. If it fails again, copy the error report.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.CREATE_PROJECT_REPORT]: {
    code:
      U1_ERROR_CODES.REPORT_FAILED,

    userMessage:
      'The conversion report could not be created.',

    userAction:
      'Disable the conversion report temporarily or reload the page and try again.',

    buttonText:
      'Conversion failed',
  },

  [U1_DIAGNOSTIC_STAGES.FINISHED]: {
    code:
      U1_ERROR_CODES.UNKNOWN,

    userMessage:
      'The conversion could not be completed.',

    userAction:
      'Reload the MakerWorld page and try again.',

    buttonText:
      'Conversion failed',
  },
});

function getU1StageErrorDefaults(stageId) {
  const defaults =
    U1_STAGE_ERROR_DEFAULTS[stageId];

  if (defaults) {
    return {
      ...defaults,
    };
  }

  return {
    code:
      U1_ERROR_CODES.UNKNOWN,

    userMessage:
      'The conversion failed because of an unexpected error.',

    userAction:
      'Copy the error report and include it when reporting the problem.',

    buttonText:
      'Conversion failed',
  };
}

function createU1ConversionId() {
  const timestamp = Date.now().toString(36);

  let randomPart = '';

  try {
    const randomValues = new Uint32Array(2);

    globalThis.crypto?.getRandomValues?.(
      randomValues
    );

    randomPart = Array.from(randomValues)
      .map(value => value.toString(36))
      .join('');
  } catch {
    randomPart = Math.random()
      .toString(36)
      .slice(2, 12);
  }

  if (!randomPart) {
    randomPart = Math.random()
      .toString(36)
      .slice(2, 12);
  }

  return `u1-${timestamp}-${randomPart}`;
}

function getU1DiagnosticTime() {
  try {
    return performance.now();
  } catch {
    return Date.now();
  }
}

function cloneU1DiagnosticValue(value) {
  if (
    value === undefined ||
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }

  if (value instanceof Error) {
    return {
      name: value.name || 'Error',
      message: value.message || String(value),
      stack: value.stack || '',
    };
  }

  if (Array.isArray(value)) {
    return value.map(cloneU1DiagnosticValue);
  }

  if (typeof value === 'object') {
    const clone = {};

    for (const [key, item] of Object.entries(value)) {
      clone[key] = cloneU1DiagnosticValue(item);
    }

    return clone;
  }

  return String(value);
}

function sanitizeU1DiagnosticContext(context = {}) {
  if (
    !context ||
    typeof context !== 'object' ||
    Array.isArray(context)
  ) {
    return {};
  }

  const sanitized = {};

  for (const [key, value] of Object.entries(context)) {
    if (value === undefined) continue;

    sanitized[key] = cloneU1DiagnosticValue(value);
  }

  return sanitized;
}

class U1ConversionError extends Error {
  constructor({
    code = U1_ERROR_CODES.UNKNOWN,
    stage = '',
    message = 'Unexpected conversion error.',
    userMessage = 'The conversion failed because of an unexpected error.',
    userAction = '',
    buttonText = 'Conversion failed',
    cause = null,
    context = {},
    simulated = false,
  } = {}) {
    super(String(message || 'Unexpected conversion error.'));

    this.name = 'U1ConversionError';

    this.code =
      String(code || U1_ERROR_CODES.UNKNOWN);

    this.stage =
      String(stage || '');

    this.userMessage =
      String(
        userMessage ||
        'The conversion failed because of an unexpected error.'
      );

    this.userAction =
      String(userAction || '');

    this.buttonText =
      String(buttonText || 'Conversion failed');

    this.cause =
      cause || null;

    this.context =
      sanitizeU1DiagnosticContext(context);

    this.simulated =
      simulated === true;

    if (
      cause?.stack &&
      cause.stack !== this.stack
    ) {
      this.originalStack = String(cause.stack);
    }

    if (
      cause?.name ||
      cause?.message
    ) {
      this.originalError = {
        name:
          String(cause.name || 'Error'),

        message:
          String(cause.message || cause),
      };
    }
  }
}

function isU1ConversionError(value) {
  return (
    value instanceof U1ConversionError ||
    (
      value &&
      typeof value === 'object' &&
      value.name === 'U1ConversionError' &&
      typeof value.code === 'string'
    )
  );
}

function normalizeU1ConversionError(
  rawError,
  {
    code = U1_ERROR_CODES.UNKNOWN,
    stage = '',
    message = '',
    userMessage = '',
    userAction = '',
    buttonText = 'Conversion failed',
    context = {},
  } = {}
) {
  if (isU1ConversionError(rawError)) {
    if (!rawError.stage && stage) {
      rawError.stage = String(stage);
    }

    rawError.context = {
      ...sanitizeU1DiagnosticContext(context),
      ...sanitizeU1DiagnosticContext(
        rawError.context
      ),
    };

    return rawError;
  }

  const technicalMessage =
    message ||
    (
      rawError instanceof Error
        ? rawError.message
        : String(
            rawError ||
            'Unexpected conversion error.'
          )
    );

  return new U1ConversionError({
    code,
    stage,

    message:
      technicalMessage,

    userMessage:
      userMessage ||
      'The conversion failed because of an unexpected error.',

    userAction,
    buttonText,

    cause:
      rawError instanceof Error
        ? rawError
        : null,

    context: {
      ...sanitizeU1DiagnosticContext(
        rawError?.u1DiagnosticContext
      ),

      ...sanitizeU1DiagnosticContext(
        context
      ),

      simulatedFault:
        rawError?.u1SimulatedFault,
    },

    simulated:
      rawError?.u1Simulated === true,
  });
}

class U1ConversionDiagnostics {
  constructor(initialMetadata = {}) {
    this.id =
      createU1ConversionId();

    this.startedAt =
      new Date().toISOString();

    this.startedAtPerformance =
      getU1DiagnosticTime();

    this.finishedAt =
      null;

    this.durationMs =
      null;

    this.currentStage =
      '';

    this.currentOperation =
      {};

    this.metadata =
      sanitizeU1DiagnosticContext(
        initialMetadata
      );

    this.stages = [];
    this.error = null;
  }

  setMetadata(values = {}) {
    this.metadata = {
      ...this.metadata,
      ...sanitizeU1DiagnosticContext(values),
    };

    return this;
  }

  setOperation(values = {}) {
    this.currentOperation =
      sanitizeU1DiagnosticContext(values);

    return this;
  }

  clearOperation() {
    this.currentOperation = {};
    return this;
  }

  startStage(id, label = '', context = {}) {
    const stageId =
      String(id || '').trim();

    if (!stageId) {
      throw new TypeError(
        'Diagnostic stage requires an id.'
      );
    }

    const existingRunningStage =
      this.stages.find(
        stage =>
          stage.status ===
          U1_DIAGNOSTIC_STAGE_STATUS.RUNNING
      );

    if (existingRunningStage) {
      this.completeStage(
        existingRunningStage.id
      );
    }

    const stage = {
      id: stageId,

      label:
        String(label || stageId),

      status:
        U1_DIAGNOSTIC_STAGE_STATUS.RUNNING,

      startedAt:
        getU1DiagnosticTime(),

      durationMs:
        null,

      context:
        sanitizeU1DiagnosticContext(context),
    };

    this.currentStage =
      stageId;

    this.currentOperation = {};

    this.stages.push(stage);

    return stage;
  }

  findLatestStage(id = '') {
    const stageId =
      String(id || this.currentStage || '');

    for (
      let index = this.stages.length - 1;
      index >= 0;
      index--
    ) {
      if (
        this.stages[index].id === stageId
      ) {
        return this.stages[index];
      }
    }

    return null;
  }

  completeStage(id = '') {
    const stage =
      this.findLatestStage(id);

    if (!stage) return null;

    if (
      stage.status ===
      U1_DIAGNOSTIC_STAGE_STATUS.RUNNING
    ) {
      stage.status =
        U1_DIAGNOSTIC_STAGE_STATUS.OK;

      stage.durationMs =
        Math.max(
          0,
          getU1DiagnosticTime() -
          stage.startedAt
        );
    }

    this.currentOperation = {};

    return stage;
  }

  failStage(
    rawError,
    {
      code = U1_ERROR_CODES.UNKNOWN,
      stage = '',
      message = '',
      userMessage = '',
      userAction = '',
      buttonText = 'Conversion failed',
      context = {},
    } = {}
  ) {
    const failedStageId =
      String(
        stage ||
        this.currentStage ||
        'unknown'
      );

    let stageRecord =
      this.findLatestStage(
        failedStageId
      );

    if (!stageRecord) {
      stageRecord =
        this.startStage(
          failedStageId,
          failedStageId
        );
    }

    stageRecord.status =
      U1_DIAGNOSTIC_STAGE_STATUS.FAILED;

    stageRecord.durationMs =
      Math.max(
        0,
        getU1DiagnosticTime() -
        stageRecord.startedAt
      );

    const error =
      normalizeU1ConversionError(
        rawError,
        {
          code,
          stage:
            failedStageId,

          message,
          userMessage,
          userAction,
          buttonText,

          context: {
            ...stageRecord.context,
            ...this.currentOperation,
            ...sanitizeU1DiagnosticContext(
              context
            ),
          },
        }
      );

    this.error = error;
    this.currentStage = failedStageId;

    this.finish();

    return error;
  }

  finish() {
    if (!this.finishedAt) {
      this.finishedAt =
        new Date().toISOString();

      this.durationMs =
        Math.max(
          0,
          getU1DiagnosticTime() -
          this.startedAtPerformance
        );
    }

    return this;
  }

  snapshot() {
    return {
      id:
        this.id,

      startedAt:
        this.startedAt,

      finishedAt:
        this.finishedAt,

      durationMs:
        this.durationMs,

      currentStage:
        this.currentStage,

      currentOperation:
        sanitizeU1DiagnosticContext(
          this.currentOperation
        ),

      metadata:
        sanitizeU1DiagnosticContext(
          this.metadata
        ),

      stages:
        this.stages.map(stage => ({
          id:
            stage.id,

          label:
            stage.label,

          status:
            stage.status,

          durationMs:
            stage.durationMs,

          context:
            sanitizeU1DiagnosticContext(
              stage.context
            ),
        })),

      error:
        this.error
          ? {
              name:
                this.error.name,

              code:
                this.error.code,

              stage:
                this.error.stage,

              message:
                this.error.message,

              userMessage:
                this.error.userMessage,

              userAction:
                this.error.userAction,

              buttonText:
                this.error.buttonText,

              context:
                sanitizeU1DiagnosticContext(
                  this.error.context
                ),

              simulated:
                this.error.simulated === true,

              originalError:
                cloneU1DiagnosticValue(
                  this.error.originalError
                ),

              stack:
                this.error.stack || '',

              originalStack:
                this.error.originalStack || '',
            }
          : null,
    };
  }
}

function createU1ConversionDiagnostics(
  initialMetadata = {}
) {
  return new U1ConversionDiagnostics(
    initialMetadata
  );
}

// -----------------------------------------------------------------------------
// Developer fault simulation
// -----------------------------------------------------------------------------

function throwU1SimulatedFault(
  activeFault,
  expectedFault,
  message = 'Simulated conversion failure.',
  context = {}
) {
  const selectedFault =
    String(activeFault || 'none');

  const targetFault =
    String(expectedFault || '');

  if (
    selectedFault === 'none' ||
    !targetFault ||
    selectedFault !== targetFault
  ) {
    return;
  }

  const error =
    new Error(
      String(
        message ||
        'Simulated conversion failure.'
      )
    );

  error.name =
    'U1SimulatedFaultError';

  error.u1Simulated =
    true;

  error.u1SimulatedFault =
    targetFault;

  error.u1DiagnosticContext =
    sanitizeU1DiagnosticContext(
      context
    );

  throw error;
}

// -----------------------------------------------------------------------------
// Conversion error preparation
// -----------------------------------------------------------------------------

function getU1ErrorDiagnostics(
  error,
  fallbackDiagnostics = null
) {
  if (
    error?.diagnostics &&
    typeof error.diagnostics === 'object'
  ) {
    return cloneU1DiagnosticValue(
      error.diagnostics
    );
  }

  if (
    fallbackDiagnostics instanceof
    U1ConversionDiagnostics
  ) {
    return fallbackDiagnostics.snapshot();
  }

  if (
    fallbackDiagnostics &&
    typeof fallbackDiagnostics === 'object'
  ) {
    return cloneU1DiagnosticValue(
      fallbackDiagnostics
    );
  }

  return null;
}

function prepareU1ErrorForReport(
  rawError,
  {
    diagnostics = null,
    code = U1_ERROR_CODES.UNKNOWN,
    stage = '',
    userMessage = '',
    userAction = '',
    buttonText = 'Conversion failed',
    context = {},
  } = {}
) {
  const activeStage =
    stage ||
    diagnostics?.currentStage ||
    rawError?.stage ||
    'unknown';

  let error;

  if (
    diagnostics instanceof
    U1ConversionDiagnostics &&
    !diagnostics.error
  ) {
    error = diagnostics.failStage(
      rawError,
      {
        code,
        stage:
          activeStage,

        userMessage:
          userMessage ||
          'The conversion failed because of an unexpected error.',

        userAction:
          userAction ||
          'Copy the error report and include it when reporting the problem.',

        buttonText,

        context,
      }
    );
  } else {
    error = normalizeU1ConversionError(
      rawError,
      {
        code,
        stage:
          activeStage,

        userMessage:
          userMessage ||
          'The conversion failed because of an unexpected error.',

        userAction:
          userAction ||
          'Copy the error report and include it when reporting the problem.',

        buttonText,

        context,
      }
    );
  }

  const reportDiagnostics =
    getU1ErrorDiagnostics(
      error,
      diagnostics
    );

  if (reportDiagnostics) {
    error.diagnostics =
      reportDiagnostics;
  }

  return error;
}

function getConverterVersion() {
  try {
    return chrome.runtime.getManifest().version || 'unknown';
  } catch (error) {
    console.warn(
      '[CK Converter] Could not read extension version from manifest:',
      error
    );
    return 'unknown';
  }
}

function parseXml(str) {
  return new DOMParser().parseFromString(str, 'application/xml');
}

function serializeXml(doc) {
  return new XMLSerializer().serializeToString(doc);
}

function padArray(arr, length, fillValue) {
  const out = arr.slice(0, length);
  while (out.length < length) out.push(fillValue ?? arr[arr.length - 1]);
  return out;
}

// Copy binary input into this script's own JavaScript realm.
//
// Firefox content scripts can expose fetched TypedArrays through an isolated
// cross-compartment wrapper. JSZip then fails while detecting the input type.
// A byte-by-byte copy avoids constructor, iterator and TypedArray species access
// on the wrapped source object.
function copyBinaryInputToLocalUint8Array(input) {
  const length = Number(input?.byteLength);

  if (!Number.isSafeInteger(length) || length <= 0) {
    throw new TypeError('Invalid or empty 3MF input');
  }

  const localBytes = new Uint8Array(length);

  for (let i = 0; i < length; i++) {
    localBytes[i] = input[i];
  }

  return localBytes;
}

// Le um JSON empacotado na extensao (assets/ck/...).
async function loadFFAssetJson(relativePath) {
  const response = await fetch(chrome.runtime.getURL(relativePath));
  if (!response.ok) {
    throw new Error(`Could not load ${relativePath}: HTTP ${response.status}`);
  }
  return response.json();
}

// Converte os bytes de um 3MF do MakerWorld/Bambu em um projeto do fatiador.
// Mantem a mesma assinatura usada pela extensao original (content.js e a
// pagina de opcoes chamam convertToU1).
async function convertBrandProject(inputBuffer, opts = {}) {
  const ownsDiagnostics = !(opts?.u1Diagnostics instanceof U1ConversionDiagnostics);
  const diagnostics = ownsDiagnostics ? createU1ConversionDiagnostics() : opts.u1Diagnostics;
  const S = U1_DIAGNOSTIC_STAGES;

  try {
    diagnostics.startStage(S.INITIALIZE, getU1DiagnosticStageLabel(S.INITIALIZE));
    diagnostics.setMetadata({
      converterVersion: getConverterVersion(),
      engineVersion: globalThis.CKEngine?.ENGINE_VERSION || 'missing',
      inputBytes: Number(inputBuffer?.byteLength) || null,
    });
    if (!globalThis.CKEngine) throw new Error('ck_engine.js was not loaded');
    diagnostics.completeStage(S.INITIALIZE);

    diagnostics.startStage(S.COPY_INPUT, getU1DiagnosticStageLabel(S.COPY_INPUT));
    const localInput = copyBinaryInputToLocalUint8Array(inputBuffer);
    diagnostics.completeStage(S.COPY_INPUT);

    diagnostics.startStage(S.RESOLVE_OPTIONS, getU1DiagnosticStageLabel(S.RESOLVE_OPTIONS));
    const engineOptions = {
      printerModel: opts.printerModel,
      nozzle: opts.nozzle,
      printProfileMode: opts.printProfileMode,
      forcedLayerHeight: opts.forcedLayerHeight,
      keepAuthorSettings: opts.keepAuthorSettings,
      padFilaments: opts.padFilaments,
      filamentPresetMode: opts.filamentPresetMode,
      fixPlatePositions: opts.fixPlatePositions,
      forceExcludeObject: opts.forceExcludeObject,
    };
    for (const key of Object.keys(engineOptions)) {
      if (engineOptions[key] === undefined) delete engineOptions[key];
    }
    diagnostics.setMetadata({ converterOptions: engineOptions });
    diagnostics.completeStage(S.RESOLVE_OPTIONS);

    throwU1SimulatedFault(opts?.u1TestFault, 'project-build-failure', 'Simulated project build failure.');

    diagnostics.startStage(S.BUILD_PROJECT, getU1DiagnosticStageLabel(S.BUILD_PROJECT));
    const result = await globalThis.CKEngine.convertProject(localInput, engineOptions, {
      JSZip,
      loadJson: loadFFAssetJson,
    });
    diagnostics.setMetadata({
      sourcePrinter: result.report.source?.printer || null,
      sourceApplication: result.report.source?.application || null,
      finalPrinterProfile: result.report.target?.printer || null,
      finalPrintProfile: result.report.target?.process || null,
      finalFilamentCount: result.report.target?.filaments?.length ?? null,
      mergedAuthorSettings: result.report.mergedKeys?.length ?? 0,
      outputBytes: result.bytes.byteLength,
    });
    diagnostics.completeStage(S.BUILD_PROJECT);

    if (opts.debugReport !== false) {
      console.groupCollapsed(
        `[CK Converter] ${result.report.source?.printer || '?'} → ${result.report.target?.printer} · ${result.report.target?.process}`
      );
      console.log('Report:', result.report);
      // info (e nao warn): avisos de conversao nao sao erros da extensao
      if (result.report.warnings.length) console.info('Warnings:', result.report.warnings);
      console.groupEnd();
    }

    if (ownsDiagnostics) {
      diagnostics.startStage(S.FINISHED, getU1DiagnosticStageLabel(S.FINISHED));
      diagnostics.completeStage(S.FINISHED);
      diagnostics.finish();
    }

    if (typeof opts.onProjectReport === 'function') {
      try {
        opts.onProjectReport(result.report);
      } catch (reportError) {
        console.warn('[CK Converter] Project report callback failed:', reportError);
      }
    }

    return result.bytes;
  } catch (rawError) {
    const failedStage = diagnostics.currentStage || S.INITIALIZE;
    const normalizedError = diagnostics.failStage(rawError, {
      ...getU1StageErrorDefaults(failedStage),
      stage: failedStage,
      context: {
        converterVersion: getConverterVersion(),
        stageLabel: getU1DiagnosticStageLabel(failedStage),
      },
    });
    normalizedError.diagnostics = diagnostics.snapshot();
    throw normalizedError;
  }
}

const convertToU1 = convertBrandProject;