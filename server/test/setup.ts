// Suppress ExperimentalWarning for node:sqlite
const originalEmitWarning = process.emitWarning;
process.emitWarning = function (warning, type, ...args) {
  if (
    type === 'ExperimentalWarning' &&
    typeof warning === 'string' &&
    warning.includes('node:sqlite')
  ) {
    return;
  }
  return originalEmitWarning.call(this, warning, type, ...args);
};
