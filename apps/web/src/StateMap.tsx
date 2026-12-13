import { EyeOff } from "lucide-react";
import { NIGERIAN_STATES, type StateCoverageValue } from "@evidencegap/contracts";
import { useI18n } from "./i18n";

type Tone = "all" | "some" | "none" | "hidden" | "notplan";
const toneOf = (r: StateCoverageValue): Tone => {
  if (!r.inPlan) return "notplan";
  if (r.hidden || r.applicable === null || r.received === null) return "hidden";
  if (r.received >= r.applicable) return "all";
  return r.received > 0 ? "some" : "none";
};

/**
 * A tile map of Nigeria's 36 states and the FCT: one equal tile per state, so no size or importance is implied. Colour is never the
 * only signal: every tile has its code and numbers (or a hidden marker) and a full sentence for screen readers. States with fewer
 * expected slots than the minimum show no numbers. A real table with the same figures sits below, closed by default.
 */
export function StateMap({ rows, minGroup, unassigned }: { rows: StateCoverageValue[]; minGroup: number; unassigned: number }) {
  const { t } = useI18n();
  const by = new Map(rows.map((r) => [r.state, r]));
  const anyInPlan = rows.some((r) => r.inPlan);
  const describe = (r: StateCoverageValue): string => {
    const tone = toneOf(r);
    if (tone === "notplan") return t("map.tile.notplan", { state: r.state });
    if (tone === "hidden") return t("map.tile.hidden", { state: r.state, n: minGroup });
    return t("map.tile.shown", { state: r.state, received: r.received ?? 0, applicable: r.applicable ?? 0 });
  };
  return (
    <section aria-label="Coverage by state" className="statemap-box">
      <h3>{t("map.title")}</h3>
      {!anyInPlan ? <p className="small muted">{t("map.empty")}</p> : (
        <>
          <p className="small muted">{t("map.intro", { n: minGroup })}</p>
          <ul className="statemap">
            {NIGERIAN_STATES.map((s) => {
              const r = by.get(s.name) ?? { state: s.name, code: s.code, inPlan: false, hidden: false, applicable: null, received: null };
              const tone = toneOf(r);
              return (
                <li key={s.code} className={`tile ${tone === "hidden" ? "masked" : tone}`} style={{ gridColumn: s.col + 1, gridRow: s.row + 1 }}>
                  <span className="sr-only">{describe(r)}</span>
                  <span aria-hidden="true" className="tile-code">{s.code}</span>
                  <span aria-hidden="true" className="tile-num">
                    {tone === "hidden" ? <EyeOff size={12} /> : tone === "notplan" ? "" : `${r.received}/${r.applicable}`}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="legend" aria-hidden="true">
            <span><i className="lg all" />{t("map.legend.all")}</span>
            <span><i className="lg some" />{t("map.legend.some")}</span>
            <span><i className="lg none" />{t("map.legend.none")}</span>
            <span><i className="lg masked" />{t("map.legend.hidden", { n: minGroup })}</span>
            <span><i className="lg notplan" />{t("map.legend.notplan")}</span>
          </div>
          {unassigned > 0 && <p className="small muted">{t("map.unassigned", { count: unassigned })}</p>}
          <details>
            <summary>{t("map.tableToggle")}</summary>
            <div className="scroll" role="region" aria-label={t("map.title")} tabIndex={0}>
              <table>
                <thead><tr><th scope="col">{t("map.col.state")}</th><th scope="col">{t("map.col.expected")}</th><th scope="col">{t("map.col.confirmed")}</th></tr></thead>
                <tbody>
                  {rows.filter((r) => r.inPlan).map((r) => (
                    <tr key={r.code}>
                      <th scope="row">{r.state}</th>
                      <td>{r.hidden ? t("map.hiddenCell") : r.applicable}</td>
                      <td>{r.hidden ? t("map.hiddenCell") : r.received}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
