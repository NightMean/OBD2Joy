export const vehicles = {
  syncResult: (changed: number, retained: number) =>
    (changed ? `Updated ${changed} vehicle profiles.` : "No new vehicle profiles.") +
    (retained ? ` Kept ${retained} no longer listed on GitHub.` : ""),
  retained: "This profile is no longer listed on GitHub. Your saved copy is still available.",
  exportFile: "Export JSON",
  exported: (path: string) => `Saved a portable profile to ${path}`,
  tooLarge: "Choose a vehicle JSON file of 2 MiB or less.",
  invalidFile: "Choose a vehicle JSON file downloaded from the raw profile, not a GitHub page.",
  replace: "Replace local copy",
  override: "Use local copy",
  cancel: "Cancel",
  existing: (id: string, local: boolean) => local
    ? `Replace your saved ${id} profile? Export it first if you want to keep a backup.`
    : `A profile for ${id} already exists. This local copy will take priority over catalog updates.`,
  imported: "Profile imported. Select Use This Vehicle and check the inputs in preview.",
  unsupported: "Select a vehicle manually or import a community profile in Vehicles.",
  search: "Search make, model, platform or transmission",
  searchHint: "Model or transmission",
  position: "Position",
  holdPosition: "Hold while selected",
  positionHint: "Add a binding for each position. Leave neutral unmapped to release the previous gear.",
  mappedPositions: (count: number, total: number) => `${count} of ${total} positions mapped`,
  clutch: "Clutch",
  additional: "Additional inputs",
  mapInputs: "Map in Controls → Add Binding",
  on: "On",
  off: "Off",
  unavailable: "No reading",
  untested: "Not tested",
  responded: "Responded",
  testedTransmission: "Tested transmission",
  testedTransmissions: "Tested transmissions",
};
