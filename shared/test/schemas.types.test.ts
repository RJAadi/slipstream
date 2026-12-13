import { describe, test, expect } from 'vitest';
import ts from 'typescript';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_CONFIG = fileURLToPath(new URL('../../tsconfig.base.json', import.meta.url));

/** The type errors in `file`, compiled with the repo's compiler options. */
function typeErrors(file: string): string[] {
  const { config } = ts.readConfigFile(BASE_CONFIG, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, dirname(BASE_CONFIG));
  const program = ts.createProgram([file], { ...options, noEmit: true });
  return ts.getPreEmitDiagnostics(program).map((d) => {
    const where = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : '?';
    return `line ${where}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });
}

describe('shared types', () => {
  test('› AlarmDraft keeps the fields of each alarm kind', () => {
    expect(typeErrors(fileURLToPath(new URL('./types/alarm-draft.ts', import.meta.url)))).toEqual([]);
  }, 30_000);
});
