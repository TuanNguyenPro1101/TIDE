/**
 * The calc-engine package deliberately has no runtime dependency on Node's
 * type package. These are the small Node APIs used by the report writer and
 * CLI; the actual implementations are supplied by the Node runtime.
 */
declare module 'node:fs' {
  export function mkdirSync(path: string, options?: { readonly recursive?: boolean }): void;
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function writeFileSync(path: string, data: string, encoding: 'utf8'): void;
}

declare module 'node:path' {
  export function dirname(path: string): string;
  export function resolve(...paths: string[]): string;
}

declare module 'node:module' {
  export function createRequire(filename: string): (id: string) => unknown;
}

declare const module: unknown;
declare const __filename: string;
declare const process: {
  readonly argv: readonly string[];
  exitCode: number | undefined;
};
declare const require: {
  readonly main: unknown;
};
