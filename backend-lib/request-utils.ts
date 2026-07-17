export function boundedInteger(input: string | undefined, fallback: number, min: number, max: number): number {
  if (input === undefined) return fallback;
  const value = Number(input);
  if (!Number.isInteger(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}
