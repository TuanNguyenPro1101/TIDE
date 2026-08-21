const displayAttributes = new Set(['alt', 'aria-label', 'placeholder', 'title']);

function isNonEmptyStringLiteral(node) {
  return node?.type === 'Literal' && typeof node.value === 'string' && node.value.trim().length > 0;
}

function isExportGeneratorFile(filename) {
  const normalized = filename.replaceAll('\\', '/');
  return /\/apps\/api\/src\/export\/.*generator\.ts$/.test(normalized)
    || normalized.endsWith('/tools/eslint-fixtures/export-generator.ts');
}

export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require visible UI copy to come from the i18n layer.',
    },
    schema: [],
  },
  create(context) {
    return {
      JSXText(node) {
        if (node.value.trim().length > 0) {
          context.report({ node, message: 'Visible JSX text must use an i18n key.' });
        }
      },
      JSXAttribute(node) {
        const name = node.name?.type === 'JSXIdentifier' ? node.name.name : undefined;
        if (displayAttributes.has(name) && isNonEmptyStringLiteral(node.value)) {
          context.report({ node, message: 'Displayed JSX attributes must use an i18n key.' });
        }
      },
      JSXExpressionContainer(node) {
        if (isNonEmptyStringLiteral(node.expression)) {
          context.report({ node, message: 'Visible JSX strings must use an i18n key.' });
        }
      },
      Property(node) {
        if (!isExportGeneratorFile(context.getFilename()) || node.computed) return;
        const name = node.key?.type === 'Identifier'
          ? node.key.name
          : node.key?.type === 'Literal' && typeof node.key.value === 'string'
            ? node.key.value
            : undefined;
        if (name === 'label' && isNonEmptyStringLiteral(node.value)) {
          context.report({ node: node.value, message: 'Export generator labels must use the locale table.' });
        }
      },
    };
  },
};
