export const roundSeconds = 20;
export const basePoints = 600;
export const bonusWindow = roundSeconds * 1000;

export function speedBonus(elapsedMs, duration = bonusWindow) {
  return Math.round(400 * Math.max(0, 1 - Math.max(0, elapsedMs) / duration));
}

export function answerPoints(correct, elapsedMs, duration = bonusWindow) {
  return correct && elapsedMs < duration ? basePoints + speedBonus(elapsedMs, duration) : 0;
}
