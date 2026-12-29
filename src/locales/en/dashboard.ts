export const dashboard = {
  degrees: (angle: number) => {
    const degrees = Math.round(angle);
    return `${Math.abs(degrees)}°${degrees < 0 ? " left" : degrees > 0 ? " right" : ""}`;
  },
  fullAt: (limit: number) => `full at ${Math.round(limit)}°`,
  pressA: "Press A in the game",
  pressAHint: "If it sees no controller",
  goToGame: (seconds: number) => `Go to the game: ${seconds}`,
  pressedA: "A was pressed",
};
