/**
 * The first week's count, the beta's measure (electron/first-week.ts: 40% of testers make 5 songs in their
 * first week): a wrong count would only show as a wrong decision weeks later.
 */
import { expect, it } from "vitest";
import { checkInDue, firstWeekLine, startedWeek, withTake } from "../electron/first-week.ts";

const start = new Date("2026-11-17T09:00:00Z");
const day = (days: number) => new Date(start.getTime() + days * 24 * 60 * 60 * 1000);

it("counts each song once and every take within the week, and nothing after it", () => {
  let week = startedWeek(start);
  week = withTake(week, day(0.5), { songKey: "rain" });
  week = withTake(week, day(1), { songKey: "rain" }); // another take, a redo or a restyle: the same song
  week = withTake(week, day(6.9), { songKey: "road" });
  const over = withTake(week, day(7), { songKey: "sea" }); // the eighth day
  expect([week.songKeys, week.takes]).toEqual([["rain", "road"], 3]);
  expect(over).toBe(week); // unchanged, so nothing is saved again
});

it("asks once the week is over, until it has asked", () => {
  const week = startedWeek(start);
  expect(checkInDue(week, day(6.99))).toBe(false);
  expect(checkInDue(week, day(7))).toBe(true);
  expect(checkInDue({ ...week, askedAt: day(7).toISOString() }, day(30))).toBe(false);
});

it("says the count in a report, with the day while the week lasts", () => {
  const week = { ...startedWeek(start), songKeys: ["rain"], takes: 4 };
  expect(firstWeekLine(week, day(2.5))).toBe("First week so far (day 3 of 7): 1 song, 4 takes");
  expect(firstWeekLine({ ...week, songKeys: ["a", "b", "c", "d", "e", "f"], takes: 1 }, day(9))).toBe("First week: 6 songs, 1 take");
});
