// User-Agent: wie normales Chrome, sonst blockiert Google die Anmeldung.
// Nach der Anmeldung über Edge gibt sich Postfach als genau dieser Browser aus.
const { IS_WIN } = require('./config');
const { settings } = require('./settings');

function chromeUserAgent() {
  const platform = IS_WIN
    ? 'Windows NT 10.0; Win64; x64'
    : process.platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
}

function currentUserAgent() {
  return settings.userAgent || chromeUserAgent();
}

module.exports = { chromeUserAgent, currentUserAgent };
