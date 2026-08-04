const rawColorPattern = /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla|oklch)\()/i;
const literalDimensionPattern = /^-?(?:\d+|\d*\.\d+)(?:px|rem|em|ch|ex|vw|vh|vmin|vmax|%)$/i;
const dimensionProperties = new Set(['borderRadius', 'fontSize']);

function isStringLiteral(node) {
  return node?.type === 'Literal' && typeof node.value === 'string';
}

function isDimensionLiteral(node) {
  return (isStringLiteral(node) && literalDimensionPattern.test(node.value.trim()))
    || node?.type === 'Literal' && typeof node.value === 'number';
}

export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Keep color, radius, and font-size decisions in the design token source.',
    },
    schema: [],
  },
  create(context) {
    return {
      Literal(node) {
        if (isStringLiteral(node) && rawColorPattern.test(node.value.trim())) {
          context.report({ node, message: 'Raw color literals must live in apps/web/src/design/tokens.css.' });
        }
      },
      Property(node) {
        const key = node.key?.type === 'Identifier' ? node.key.name : node.key?.value;
        if (dimensionProperties.has(key) && isDimensionLiteral(node.value)) {
          context.report({ node: node.value, message: `${key} must use a design token.` });
        }
      },
    };
  },
};
