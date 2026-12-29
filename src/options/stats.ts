import type { DayStats, Stats } from "../core/history";
import { dayKey } from "../core/text";

const GOALS = [60, 5 * 60, 10 * 60, 24 * 60, 50 * 60, 100 * 60, 250 * 60, 500 * 60, 1000 * 60];

export interface Overview {
  minutesSaved: number;
  week: number;
  summaries: number;
  average: number;
  best: number;
  /** Share of reading time removed, 0 to 1. */
  reduction: number;
  types: { name: string; count: number }[];
  goal: number;
  /** Oldest first, one item per day, including days without activity. */
  days: { date: Date; minutes: number; summaries: number }[];
}

export function overview(stats: Stats, today = new Date(), span = 30): Overview {
  const all = Object.values(stats);
  const total = (key: keyof DayStats) => all.reduce((sum, day) => sum + day[key], 0);
  const days = Array.from({ length: span }, (_, index) => {
    const date = new Date(today);
    date.setDate(date.getDate() - (span - 1 - index));
    const day = stats[dayKey(date)];
    return { date, minutes: day?.minutesSaved ?? 0, summaries: day?.summaries ?? 0 };
  });
  const minutesSaved = total("minutesSaved");
  const summaries = total("summaries");
  return {
    minutesSaved,
    summaries,
    days,
    week: days.slice(-7).reduce((sum, day) => sum + day.minutes, 0),
    average: summaries ? minutesSaved / summaries : 0,
    best: Math.max(0, ...all.map((day) => day.best)),
    reduction: minutesSaved / (total("minutesOriginal") || 1),
    types: [
      { name: "Articles", count: total("article") },
      { name: "Videos", count: total("youtube") },
      { name: "PDFs", count: total("pdf") },
    ],
    goal: GOALS.find((goal) => goal > minutesSaved) ?? GOALS[GOALS.length - 1],
  };
}
