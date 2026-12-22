const NAMES = ['Eir', 'Mimir'];
/** Which of the two drawings a newcomer gets. */
export const newcomerLook = (number: number) => (number % 2 ? 'eir' : 'mimir');

const ROMAN = ['', ' II', ' III', ' IV'];

/** Every newcomer is a different person, so each gets a name: Eir, Mimir, Eir II, Mimir II… */
export function newcomerName(number: number): string {
  const turn = Math.floor((number - 1) / NAMES.length);
  return NAMES[(number - 1) % NAMES.length] + (ROMAN[turn] ?? ` ${turn + 1}`);
}
