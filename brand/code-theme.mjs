const SCOPES = {
  keyword: ['keyword', 'storage', 'constant.language', 'support.type.primitive'],
  name: ['entity.name', 'support', 'variable.other.property', 'meta.object-literal.key', 'entity.other.attribute-name'],
  string: ['string', 'constant.other.symbol', 'markup.inline.raw'],
  comment: ['comment', 'punctuation.definition.comment'],
  punctuation: ['punctuation', 'meta.brace', 'keyword.operator', 'meta.delimiter'],
};

export function codeTheme(tokens) {
  const { poster } = tokens.colors;
  const color = (role) => poster[tokens.syntax[role]];
  return {
    name: 'lawcheck',
    type: 'dark',
    fg: poster.white,
    bg: poster.file,
    colors: {
      'editor.foreground': poster.white,
      'editor.background': poster.file,
      'editorLineNumber.foreground': poster.number,
    },
    tokenColors: [
      { settings: { foreground: color('default'), background: poster.file } },
      ...Object.entries(SCOPES).map(([role, scope]) => ({ scope, settings: { foreground: color(role) } })),
    ],
  };
}
