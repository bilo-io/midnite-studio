export type ConstantCategory = 'universal' | 'electromagnetic' | 'atomic' | 'thermodynamic' | 'gravitation';

export type PhysicalConstant = {
  id: string;
  symbol: string;
  asciiSymbol: string;
  name: string;
  value: string;
  unit: string;
  category: ConstantCategory;
  /** Ready-to-run mathjs assignment expression. */
  expression: string;
};

/** Physical constants catalog with CODATA SI values (Phase 158 Theme B). */
export const PHYSICAL_CONSTANTS: readonly PhysicalConstant[] = [
  {
    id: 'c',
    symbol: 'c',
    asciiSymbol: 'c',
    name: 'Speed of light in vacuum',
    value: '299792458',
    unit: 'm / s',
    category: 'universal',
    expression: 'c = 299792458 m / s',
  },
  {
    id: 'h',
    symbol: 'h',
    asciiSymbol: 'h',
    name: 'Planck constant',
    value: '6.62607015e-34',
    unit: 'J * s',
    category: 'universal',
    expression: 'h = 6.62607015e-34 J * s',
  },
  {
    id: 'hbar',
    symbol: 'ℏ',
    asciiSymbol: 'hbar',
    name: 'Reduced Planck constant',
    value: '1.054571817e-34',
    unit: 'J * s',
    category: 'universal',
    expression: 'hbar = 1.054571817e-34 J * s',
  },
  {
    id: 'G',
    symbol: 'G',
    asciiSymbol: 'G',
    name: 'Gravitational constant',
    value: '6.67430e-11',
    unit: 'm^3 / (kg * s^2)',
    category: 'gravitation',
    expression: 'G = 6.67430e-11 m^3 / (kg * s^2)',
  },
  {
    id: 'g0',
    symbol: 'g₀',
    asciiSymbol: 'g_0',
    name: 'Standard gravity',
    value: '9.80665',
    unit: 'm / s^2',
    category: 'gravitation',
    expression: 'g_0 = 9.80665 m / s^2',
  },
  {
    id: 'kB',
    symbol: 'k_B',
    asciiSymbol: 'k_B',
    name: 'Boltzmann constant',
    value: '1.380649e-23',
    unit: 'J / K',
    category: 'thermodynamic',
    expression: 'k_B = 1.380649e-23 J / K',
  },
  {
    id: 'NA',
    symbol: 'N_A',
    asciiSymbol: 'N_A',
    name: 'Avogadro constant',
    value: '6.02214076e23',
    unit: 'mol^-1',
    category: 'thermodynamic',
    expression: 'N_A = 6.02214076e23 / mol',
  },
  {
    id: 'R',
    symbol: 'R',
    asciiSymbol: 'R',
    name: 'Molar gas constant',
    value: '8.314462618',
    unit: 'J / (mol * K)',
    category: 'thermodynamic',
    expression: 'R = 8.314462618 J / (mol * K)',
  },
  {
    id: 'sigma',
    symbol: 'σ',
    asciiSymbol: 'sigma',
    name: 'Stefan-Boltzmann constant',
    value: '5.670374419e-8',
    unit: 'W / (m^2 * K^4)',
    category: 'thermodynamic',
    expression: 'sigma = 5.670374419e-8 W / (m^2 * K^4)',
  },
  {
    id: 'b',
    symbol: 'b',
    asciiSymbol: 'b',
    name: 'Wien displacement constant',
    value: '2.897771955e-3',
    unit: 'm * K',
    category: 'thermodynamic',
    expression: 'b = 2.897771955e-3 m * K',
  },
  {
    id: 'e',
    symbol: 'e',
    asciiSymbol: 'e_q',
    name: 'Elementary charge',
    value: '1.602176634e-19',
    unit: 'C',
    category: 'electromagnetic',
    expression: 'e_q = 1.602176634e-19 C',
  },
  {
    id: 'epsilon0',
    symbol: 'ε₀',
    asciiSymbol: 'epsilon_0',
    name: 'Vacuum electric permittivity',
    value: '8.8541878128e-12',
    unit: 'F / m',
    category: 'electromagnetic',
    expression: 'epsilon_0 = 8.8541878128e-12 F / m',
  },
  {
    id: 'mu0',
    symbol: 'μ₀',
    asciiSymbol: 'mu_0',
    name: 'Vacuum magnetic permeability',
    value: '1.25663706212e-6',
    unit: 'H / m',
    category: 'electromagnetic',
    expression: 'mu_0 = 1.25663706212e-6 H / m',
  },
  {
    id: 'F',
    symbol: 'F',
    asciiSymbol: 'F',
    name: 'Faraday constant',
    value: '96485.33212',
    unit: 'C / mol',
    category: 'electromagnetic',
    expression: 'F = 96485.33212 C / mol',
  },
  {
    id: 'me',
    symbol: 'm_e',
    asciiSymbol: 'm_e',
    name: 'Electron mass',
    value: '9.1093837015e-31',
    unit: 'kg',
    category: 'atomic',
    expression: 'm_e = 9.1093837015e-31 kg',
  },
  {
    id: 'mp',
    symbol: 'm_p',
    asciiSymbol: 'm_p',
    name: 'Proton mass',
    value: '1.67262192369e-27',
    unit: 'kg',
    category: 'atomic',
    expression: 'm_p = 1.67262192369e-27 kg',
  },
  {
    id: 'mn',
    symbol: 'm_n',
    asciiSymbol: 'm_n',
    name: 'Neutron mass',
    value: '1.67492749804e-27',
    unit: 'kg',
    category: 'atomic',
    expression: 'm_n = 1.67492749804e-27 kg',
  },
  {
    id: 'u',
    symbol: 'u',
    asciiSymbol: 'u_am',
    name: 'Atomic mass constant',
    value: '1.66053906660e-27',
    unit: 'kg',
    category: 'atomic',
    expression: 'u_am = 1.66053906660e-27 kg',
  },
  {
    id: 'a0',
    symbol: 'a₀',
    asciiSymbol: 'a_0',
    name: 'Bohr radius',
    value: '5.29177210903e-11',
    unit: 'm',
    category: 'atomic',
    expression: 'a_0 = 5.29177210903e-11 m',
  },
  {
    id: 'alpha',
    symbol: 'α',
    asciiSymbol: 'alpha',
    name: 'Fine-structure constant',
    value: '7.2973525693e-3',
    unit: '1',
    category: 'atomic',
    expression: 'alpha = 7.2973525693e-3',
  },
];

export type UnitCategoryId =
  | 'length'
  | 'mass'
  | 'time'
  | 'energy'
  | 'pressure'
  | 'temperature'
  | 'velocity'
  | 'force'
  | 'power'
  | 'angle';

export type UnitCategory = {
  id: UnitCategoryId;
  label: string;
  units: readonly string[];
  defaultFrom: string;
  defaultTo: string;
};

/** Unit categories exposed in the Reference view's Unit Converter. */
export const UNIT_CATEGORIES: readonly UnitCategory[] = [
  { id: 'length', label: 'Length', units: ['m', 'km', 'cm', 'mm', 'um', 'nm', 'mi', 'ft', 'in'], defaultFrom: 'km', defaultTo: 'm' },
  { id: 'mass', label: 'Mass', units: ['kg', 'g', 'mg', 'ug', 'lb', 'oz', 'tonne'], defaultFrom: 'kg', defaultTo: 'lb' },
  { id: 'time', label: 'Time', units: ['s', 'ms', 'us', 'ns', 'min', 'h', 'day'], defaultFrom: 'h', defaultTo: 's' },
  { id: 'energy', label: 'Energy', units: ['J', 'kJ', 'MJ', 'cal', 'kcal', 'eV', 'keV', 'kWh'], defaultFrom: 'kJ', defaultTo: 'kcal' },
  { id: 'pressure', label: 'Pressure', units: ['Pa', 'kPa', 'MPa', 'bar', 'atm', 'psi', 'mmHg'], defaultFrom: 'atm', defaultTo: 'kPa' },
  { id: 'temperature', label: 'Temperature', units: ['degC', 'degF', 'K'], defaultFrom: 'degC', defaultTo: 'K' },
  { id: 'velocity', label: 'Velocity', units: ['m/s', 'km/h', 'mi/h', 'ft/s', 'knot'], defaultFrom: 'km/h', defaultTo: 'm/s' },
  { id: 'force', label: 'Force', units: ['N', 'kN', 'lbf', 'dyn'], defaultFrom: 'N', defaultTo: 'lbf' },
  { id: 'power', label: 'Power', units: ['W', 'kW', 'MW', 'hp'], defaultFrom: 'kW', defaultTo: 'hp' },
  { id: 'angle', label: 'Angle', units: ['rad', 'deg', 'grad', 'arcmin', 'arcsec'], defaultFrom: 'deg', defaultTo: 'rad' },
];
