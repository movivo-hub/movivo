const SHORTEST_WORKOUT_SECONDS = 5 * 60;
const LONGEST_WORKOUT_SECONDS = 10 * 60 * 60;

export function maskClock(raw: string, maxDigits: number): string {
  return raw
    .replace(/\D/g, '')
    .slice(0, maxDigits)
    .replace(/\B(?=(\d{2})+$)/g, ':');
}

export function clockSeconds(text: string): number | null {
  const parts = text.split(':');
  if (parts.length > 3 || parts.some((part) => !/^\d{1,2}$/.test(part))) return null;
  const [first = 0, ...rest] = parts.map(Number);
  if (rest.some((part) => part >= 60)) return null;
  return rest.length === 0 ? first * 60 : rest.reduce((total, part) => total * 60 + part, first);
}

export function workoutSeconds(text: string): number | null {
  const seconds = clockSeconds(text);
  if (seconds === null || seconds > LONGEST_WORKOUT_SECONDS) return null;
  if (text.split(':').length !== 2) return seconds;
  return seconds < SHORTEST_WORKOUT_SECONDS ? seconds * 60 : seconds;
}
