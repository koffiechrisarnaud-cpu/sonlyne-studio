export const fr = navigator.language.toLowerCase().startsWith("fr");

export const t = (a: string, b: string) => (fr ? a : b);
