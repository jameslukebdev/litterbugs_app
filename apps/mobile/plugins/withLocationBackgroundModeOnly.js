const { withInfoPlist } = require('expo/config-plugins');

// expo-task-manager always adds the "fetch" background mode. Litterbugs only uses background
// location (recording a street sweep's route), and Apple rejects background modes an app
// doesn't use, so keep "location" and drop "fetch".
module.exports = function withLocationBackgroundModeOnly(config) {
  return withInfoPlist(config, (next) => {
    const modes = Array.isArray(next.modResults.UIBackgroundModes) ? next.modResults.UIBackgroundModes : [];
    next.modResults.UIBackgroundModes = modes.filter((mode) => mode !== 'fetch');
    if (!next.modResults.UIBackgroundModes.length) delete next.modResults.UIBackgroundModes;
    return next;
  });
};
