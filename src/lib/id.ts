let counter = 0;

export function newId(prefix = 'el'): string {
  counter += 1;
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}${rand}`;
}
