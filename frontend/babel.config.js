const path = require('path');

module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    plugins: [
      // Fallback plugin to guarantee process.env.EXPO_ROUTER_APP_ROOT is always inlined
      // even when Metro runs without a rootModuleId caller or from subdirectories
      function ({ types: t }) {
        return {
          visitor: {
            MemberExpression(p, state) {
              if (
                p.matchesPattern('process.env.EXPO_ROUTER_APP_ROOT') &&
                !t.isAssignmentExpression(p.parent)
              ) {
                const filename = state.filename || state.file?.opts?.filename;
                const appFolder = path.resolve(__dirname, 'app');
                const rel = filename
                  ? path.relative(path.dirname(filename), appFolder)
                  : '../../app';
                p.replaceWith(t.stringLiteral(rel));
              }
            },
          },
        };
      },
    ],
  };
};
