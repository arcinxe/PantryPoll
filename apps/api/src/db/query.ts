export function resultRows<T>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []);
}
