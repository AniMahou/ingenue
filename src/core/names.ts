const NAMES = ['Eir', 'Mimir'];
const ROMAN = ['', ' II', ' III', ' IV'];

/** Every newcomer is a different person, so each gets a name: Eir, Mimir, Eir II, Mimir II… */
export function newcomerName(number: number): string {
  const turn = Math.floor((number - 1) / NAMES.length);
  return NAMES[(number - 1) % NAMES.length] + (ROMAN[turn] ?? ` ${turn + 1}`);
}
