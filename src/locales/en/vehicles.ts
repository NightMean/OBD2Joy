export const vehicles = {
  syncResult: (changed: number, retained: number) =>
    (changed ? `Updated ${changed} vehicle profiles.` : "No new vehicle profiles.") +
    (retained ? ` Kept ${retained} no longer listed on GitHub.` : ""),
  retained: "This profile is no longer listed on GitHub. Your saved copy is still available.",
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
