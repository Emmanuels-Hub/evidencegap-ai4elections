/** Nigeria's 36 states and the Federal Capital Territory, with a position on a tile-map grid (equal tiles: no size or geography is implied). */
export interface NigerianState { code: string; name: string; col: number; row: number }

export const NIGERIAN_STATES: readonly NigerianState[] = [
  { code: "SOK", name: "Sokoto", col: 1, row: 0 }, { code: "KAT", name: "Katsina", col: 3, row: 0 }, { code: "JIG", name: "Jigawa", col: 5, row: 0 }, { code: "YOB", name: "Yobe", col: 7, row: 0 }, { code: "BOR", name: "Borno", col: 8, row: 0 },
  { code: "KEB", name: "Kebbi", col: 0, row: 1 }, { code: "ZAM", name: "Zamfara", col: 2, row: 1 }, { code: "KAN", name: "Kano", col: 4, row: 1 }, { code: "BAU", name: "Bauchi", col: 6, row: 1 }, { code: "GOM", name: "Gombe", col: 7, row: 1 }, { code: "ADA", name: "Adamawa", col: 8, row: 1 },
  { code: "NIG", name: "Niger", col: 1, row: 2 }, { code: "KAD", name: "Kaduna", col: 3, row: 2 }, { code: "PLA", name: "Plateau", col: 5, row: 2 }, { code: "TAR", name: "Taraba", col: 7, row: 2 },
  { code: "KWA", name: "Kwara", col: 1, row: 3 }, { code: "FCT", name: "Federal Capital Territory", col: 3, row: 3 }, { code: "NAS", name: "Nasarawa", col: 4, row: 3 }, { code: "BEN", name: "Benue", col: 6, row: 3 },
  { code: "OYO", name: "Oyo", col: 0, row: 4 }, { code: "KOG", name: "Kogi", col: 2, row: 4 }, { code: "ENU", name: "Enugu", col: 5, row: 4 }, { code: "EBO", name: "Ebonyi", col: 6, row: 4 }, { code: "CRO", name: "Cross River", col: 7, row: 4 },
  { code: "OGU", name: "Ogun", col: 0, row: 5 }, { code: "OSU", name: "Osun", col: 1, row: 5 }, { code: "EKI", name: "Ekiti", col: 2, row: 5 }, { code: "EDO", name: "Edo", col: 3, row: 5 }, { code: "ANA", name: "Anambra", col: 4, row: 5 }, { code: "ABI", name: "Abia", col: 5, row: 5 }, { code: "AKW", name: "Akwa Ibom", col: 6, row: 5 },
  { code: "LAG", name: "Lagos", col: 0, row: 6 }, { code: "OND", name: "Ondo", col: 2, row: 6 }, { code: "DEL", name: "Delta", col: 3, row: 6 }, { code: "IMO", name: "Imo", col: 4, row: 6 }, { code: "RIV", name: "Rivers", col: 5, row: 6 },
  { code: "BAY", name: "Bayelsa", col: 4, row: 7 },
];

const ALIASES: Record<string, string> = { fct: "Federal Capital Territory", abuja: "Federal Capital Territory", "fct abuja": "Federal Capital Territory", "federal capital territory": "Federal Capital Territory" };
const BY_KEY = new Map(NIGERIAN_STATES.map((s) => [s.name.toLowerCase(), s.name]));

/** Returns the canonical state name for a spelling such as "akwa-ibom", "Cross River State" or "FCT", or null if it is not one of the 37. */
export function normaliseState(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const k = input.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+state$/, "").replace(/\s+/g, " ");
  if (!k) return null;
  return ALIASES[k] ?? BY_KEY.get(k) ?? null;
}
