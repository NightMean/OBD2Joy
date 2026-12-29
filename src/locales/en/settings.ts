export const settings = {
  developer: "Show Developer Tools",
  developerInfo: "Add a sidebar shortcut to inspect live readings and create vehicle profiles.",
  unsupportedKey: (key: string) => `This system cannot send ${key || "that key"}. Choose a different key in Controls.`,
  check: "Check for Updates",
  checking: "Checking for updates…",
  latest: "You have the latest version.",
  checkFailed: "Could not check for a public release. Check your connection and try again later.",
  available: (version: string) => `Version ${version} is available. Save your changes before installing.`,
  install: "Install and restart",
  installing: "Installing the update…",
  installFailed: "Could not finish the update. Restart the app and check the version before trying again.",
};
