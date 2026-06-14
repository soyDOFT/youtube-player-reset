// web-ext config.
module.exports = {
  // Files excluded from the packaged .zip / .xpi.
  ignoreFiles: [
    "node_modules",
    "web-ext-artifacts",
    "package.json",
    "package-lock.json",
    "web-ext-config.cjs",
    "amo-metadata.json",
    ".gitignore",
    "README.md"
  ],

  // npm start (web-ext run)
  run: {
    startUrl: ["https://www.youtube.com"]
  },

  // npm run build (web-ext build)
  build: {
    overwriteDest: true
  }
};
