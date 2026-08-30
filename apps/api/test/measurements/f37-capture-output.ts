import path from 'node:path';

export function resolveF37CaptureResultsDirectory(
  defaultDirectory: string,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const configuredDirectory = environment.F37_R2_CAPTURE_RESULTS_DIRECTORY;
  return configuredDirectory === undefined || configuredDirectory.trim() === ''
    ? defaultDirectory
    : path.resolve(configuredDirectory);
}
