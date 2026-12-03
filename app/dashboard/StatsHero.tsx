"use client";

import AreaChart from "./AreaChart";
import SevriiLoader from "@/components/SevriiLoader";

// The numbers over the stars with a chart you can explore (the look of
// Estadísticas and Inicio), shared by Conversaciones and Clientes.
export type HeroMetric = { k: string; label: string; value: string; series: number[]; fmt: (v: number) => string };
export type HeroDays = 7 | 30 | 90;

export default function StatsHero({
  title,
  sub,
  lang,
  days,
  onDays,
  metrics,
  metric,
  onMetric,
  from,
  loading,
  note,
  right,
}: {
  title: string;
  sub: string;
  lang: "es" | "en";
  days: HeroDays;
  onDays: (d: HeroDays) => void;
  metrics: HeroMetric[];
  metric: string;
  onMetric: (k: string) => void;
  from: string;
  loading: boolean;
  note?: string;
  right?: React.ReactNode;
}) {
  const cur = metrics.find((m) => m.k === metric) ?? metrics[0];
  const label = (d: number) => (lang === "es" ? `${d} días` : `${d} days`);
  return (
    <section className="home-stars relative rounded-[24px] md:rounded-[28px] overflow-hidden px-4 md:px-8 pt-5 md:pt-7 pb-4 md:pb-6 -mx-1 md:mx-0 flex flex-col gap-5">
      <div className="relative z-[1] flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] md:text-[34px] font-semibold tracking-[-0.02em] text-white leading-tight">{title}</h1>
          <p className="text-[13.5px] mt-1" style={{ color: "rgba(255,255,255,.6)" }}>{sub}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {right}
          <div className="st-seg" role="tablist" aria-label={title}>
            {([7, 30, 90] as HeroDays[]).map((d) => (
              <button key={d} type="button" role="tab" aria-selected={days === d} onClick={() => onDays(d)} className={days === d ? "on" : ""}>
                {label(d)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {note && <p className="relative z-[1] -mt-2 text-[12.5px]" style={{ color: "rgba(255,255,255,.55)" }}>{note}</p>}
      {loading || !cur ? (
        <div className="relative z-[1] py-20 flex justify-center">
          <SevriiLoader label={lang === "es" ? "Cargando…" : "Loading…"} />
        </div>
      ) : (
        <>
          <div className="relative z-[1] -mx-4 md:mx-0 px-4 md:px-0 overflow-x-auto no-scrollbar">
            <div className={`flex gap-2 min-w-max md:min-w-0 md:grid ${metrics.length >= 5 ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
              {metrics.map((m) => (
                <button key={m.k} type="button" onClick={() => onMetric(m.k)} aria-pressed={cur.k === m.k} className={`st-metric ${cur.k === m.k ? "on" : ""}`}>
                  <span className="text-[12.5px] md:text-[13px]" style={{ color: "rgba(255,255,255,.66)" }}>{m.label}</span>
                  <span className="text-[19px] md:text-[22px] font-semibold text-white tabular-nums tracking-[-0.01em]">{m.value}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="relative z-[1]">
            <AreaChart key={`${cur.k}-${days}`} values={cur.series} from={from} lang={lang} fmt={cur.fmt} />
          </div>
        </>
      )}
    </section>
  );
}
