import { useEffect, useState } from "react";
import { getStats, type Stats } from "../core/history";
import { formatMinutes } from "../core/text";
import { overview, type Overview } from "./stats";

export function Activity() {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => void getStats().then(setStats), []);
  if (!stats) return null;

  const data = overview(stats);
  if (!data.summaries)
    return (
      <section>
        <h2>No summaries yet</h2>
        <p className="hint">
          Summarize a page to see how much reading time you save. Counted only on this device.
        </p>
      </section>
    );

  return (
    <>
      <section>
        <p className="figure">{formatMinutes(data.minutesSaved)}</p>
        <p className="hint">
          of reading and watching saved. Next milestone: {formatMinutes(data.goal)}.
        </p>
        <progress
          value={data.minutesSaved}
          max={data.goal}
          aria-label={`Progress to ${formatMinutes(data.goal)}`}
        />
      </section>
      <section>
        <h2>Minutes saved, last 30 days</h2>
        <Chart days={data.days} />
      </section>
      <dl className="facts">
        <Fact name="Last 7 days" value={formatMinutes(data.week)} />
        <Fact name="Summaries" value={data.summaries.toLocaleString()} />
        <Fact name="Average saved" value={formatMinutes(data.average)} />
        <Fact name="Most from one" value={formatMinutes(data.best)} />
        <Fact name="Reading time cut" value={`${Math.round(data.reduction * 100)}%`} />
        {data.types.map(({ name, count }) => (
          <Fact key={name} name={name} value={count.toLocaleString()} />
        ))}
      </dl>
    </>
  );
}

function Fact({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const shortDate = (date: Date) =>
  date.toLocaleDateString(undefined, { month: "short", day: "numeric" });

function Chart({ days }: { days: Overview["days"] }) {
  const peak = Math.max(1, ...days.map((day) => day.minutes));
  return (
    <figure className="chart">
      <p className="chart-peak">{formatMinutes(peak)}</p>
      <ol>
        {days.map((day) => {
          const label = `${shortDate(day.date)}: ${formatMinutes(day.minutes)} from ${day.summaries} ${day.summaries === 1 ? "summary" : "summaries"}`;
          return (
            <li key={day.date.toDateString()} data-tip={label} tabIndex={day.summaries ? 0 : -1}>
              <span className="sr-only">{label}</span>
              <i style={{ height: `${(day.minutes / peak) * 100}%` }} />
            </li>
          );
        })}
      </ol>
      <figcaption>
        <span>{shortDate(days[0].date)}</span>
        <span>Today</span>
      </figcaption>
    </figure>
  );
}
