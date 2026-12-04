// Fenster-Symbol (Windows braucht .ico für die Taskleiste)
const { nativeImage } = require('electron');
const path = require('path');
const { IS_WIN, paths } = require('../config');

function windowIcon() {
  return nativeImage.createFromPath(path.join(paths.assets, IS_WIN ? 'icon.ico' : 'icon.png'));
}

module.exports = { windowIcon };
