const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es')

/** Busca todas las palabras, en cualquier orden y sin distinguir tildes ni mayúsculas. */
export function matches(query: string, ...fields: string[]): boolean {
  const haystack = fold(fields.join(' '))
  return fold(query).split(/\s+/).filter(Boolean).every((word) => haystack.includes(word))
}
