/** Expo's Babel preset (TypeScript, JSX, React Native). Used by Metro and by Jest. */
module.exports = function (api) {
  api.cache(true);
  return { presets: ['babel-preset-expo'] };
};
