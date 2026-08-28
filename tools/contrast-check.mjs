import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tokenFile = path.join(repositoryRoot, 'apps/web/src/design/tokens.css');

export const DEFAULT_CONTRAST_PAIRS = [
  ['text-primary', 'surface-canvas', 4.5],
  ['text-primary', 'surface-panel', 4.5],
  ['text-secondary', 'surface-canvas', 4.5],
  ['text-secondary', 'surface-panel', 4.5],
  ['text-muted', 'surface-canvas', 4.5],
  ['text-muted', 'surface-panel', 4.5],
  ['accent-dark', 'surface-panel', 4.5],
  ['neutral-0', 'accent', 4.5],
  ['neutral-0', 'accent-dark', 4.5],
  ['nav-text', 'nav-surface', 4.5],
  ['nav-text-muted', 'nav-surface', 4.5],
  ['status-danger-fg', 'status-danger-bg', 4.5],
  ['status-warning-fg', 'status-warning-bg', 4.5],
  ['status-success-fg', 'status-success-bg', 4.5],
  ['status-info-fg', 'status-info-bg', 4.5],
  ['border-strong', 'surface-canvas', 3],
  ['focus', 'surface-panel', 3],
  // Nav states are three surfaces, not one: resting, hover and selected. A
  // selected item that only differs by font weight is not a selected item, so
  // the extra surface is real and its label has to survive on it.
  ['nav-text', 'nav-surface-active', 4.5],
  ['nav-text', 'nav-surface-selected', 4.5],
  ['nav-text-muted', 'nav-surface-active', 4.5],
];

function parseTokens(source) {
  const tokens = new Map();
  for (const match of source.matchAll(/--color-([\w-]+)\s*:\s*([^;]+);/g)) {
    tokens.set(match[1], match[2].trim());
  }
  return tokens;
}

function parseColor(value) {
  const hex = value.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    const digits = hex[1];
    if (digits.length === 3 || digits.length === 4) {
      return [0, 1, 2].map((index) => Number.parseInt(`${digits[index]}${digits[index]}`, 16) / 255);
    }
    if (digits.length === 6 || digits.length === 8) {
      return [0, 2, 4].map((index) => Number.parseInt(digits.slice(index, index + 2), 16) / 255);
    }
  }

  const rgb = value.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/[^)]*\)$/i);
  if (rgb) return rgb.slice(1, 4).map((channel) => Number(channel) / 255);
  throw new Error(`Unsupported color token: ${value}`);
}

function luminance(value) {
  return parseColor(value).reduce((total, channel, index) => {
    const linear = channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return total + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
}

export function contrastRatio(foreground, background) {
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  const light = Math.max(foregroundLuminance, backgroundLuminance);
  const dark = Math.min(foregroundLuminance, backgroundLuminance);
  return (light + 0.05) / (dark + 0.05);
}

export function validateContrast(source, pairs = DEFAULT_CONTRAST_PAIRS) {
  const tokens = parseTokens(source);
  return pairs.flatMap(([foregroundName, backgroundName, minimum]) => {
    const foreground = tokens.get(foregroundName);
    const background = tokens.get(backgroundName);
    if (!foreground || !background) {
      return [{ foregroundName, backgroundName, minimum, reason: 'missing token' }];
    }
    try {
      const ratio = contrastRatio(foreground, background);
      return ratio >= minimum
        ? []
        : [{ foregroundName, backgroundName, minimum, ratio }];
    } catch (error) {
      return [{ foregroundName, backgroundName, minimum, reason: error.message }];
    }
  });
}

function formatRatio(value) {
  return value.toFixed(2);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const source = fs.readFileSync(tokenFile, 'utf8');
  const failures = validateContrast(source);
  if (failures.length > 0) {
    console.error('Contrast check failed:');
    for (const failure of failures) {
      console.error(`- ${failure.foregroundName} on ${failure.backgroundName}: ${failure.ratio ? `${formatRatio(failure.ratio)}:1` : failure.reason}; minimum ${failure.minimum}:1`);
    }
    process.exit(1);
  }

  console.log(`Contrast check passed: ${DEFAULT_CONTRAST_PAIRS.length} foreground/background pairs.`);
  for (const [foregroundName, backgroundName, minimum] of DEFAULT_CONTRAST_PAIRS) {
    const ratio = contrastRatio(parseTokens(source).get(foregroundName), parseTokens(source).get(backgroundName));
    console.log(`- ${foregroundName} on ${backgroundName}: ${formatRatio(ratio)}:1 (minimum ${minimum}:1)`);
  }
}
