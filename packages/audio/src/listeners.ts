export function listeners<T>() {
  const all = new Set<(value: T) => void>();
  return {
    add(listener: (value: T) => void) {
      all.add(listener);
      return () => void all.delete(listener);
    },
    send(value: T) {
      for (const listener of all) listener(value);
    },
  };
}
