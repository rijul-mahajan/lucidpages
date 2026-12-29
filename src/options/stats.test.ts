import { expect, test } from "vitest";
import { addToStats } from "../core/history";
import { overview } from "./stats";

test("activity covers every day and separates the week from the total", () => {
  let stats = addToStats({}, "2026-03-31", "article", 10, 8);
  stats = addToStats(stats, "2026-03-01", "pdf", 100, 60);
  const result = overview(stats, new Date(2026, 2, 31, 12));
  expect(result.days).toHaveLength(30);
  expect(result.days.at(-1)).toMatchObject({ minutes: 8, summaries: 1 });
  expect(result).toMatchObject({ minutesSaved: 68, week: 8, average: 34, best: 60, goal: 300 });
});

test("no activity yet gives zeros, not NaN", () => {
  expect(overview({})).toMatchObject({ average: 0, best: 0, reduction: 0, goal: 60 });
});
