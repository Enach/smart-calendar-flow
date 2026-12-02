import { describe, expect, it } from "vitest";

import { focusBlockKey, localISODate, mondayOf } from "./localDate";

describe("localISODate", () => {
  it("returns the local calendar day at local midnight", () => {
    // toISOString() would give the previous day here anywhere east of UTC.
    expect(localISODate(new Date(2026, 9, 10, 0, 0, 0))).toBe("2026-10-10");
    expect(localISODate(new Date(2026, 0, 1, 23, 59))).toBe("2026-01-01");
  });
});

// PAC-44 (`e2e/TESTIDS-REQUIRED.md` §4): the `focus-block-<date>-<HH:MM>` key.
describe("focusBlockKey", () => {
  it("writes the local date and the 24-hour clock, zero-padded", () => {
    expect(focusBlockKey(new Date(2026, 10, 24, 14, 15))).toBe("2026-11-24-14:15");
    expect(focusBlockKey(new Date(2026, 0, 5, 9, 5))).toBe("2026-01-05-09:05");
  });

  it("writes midnight as 00:00 and noon as 12:00, which 12-hour formatting would blur", () => {
    expect(focusBlockKey(new Date(2026, 0, 5, 0, 0))).toBe("2026-01-05-00:00");
    expect(focusBlockKey(new Date(2026, 0, 5, 12, 0))).toBe("2026-01-05-12:00");
  });
});

describe("mondayOf", () => {
  it("returns the Monday of the week, treating Sunday as the end of the week", () => {
    expect(mondayOf("2026-10-10")).toBe("2026-10-05"); // Saturday
    expect(mondayOf("2026-10-11")).toBe("2026-10-05"); // Sunday
    expect(mondayOf("2026-10-05")).toBe("2026-10-05"); // Monday
    expect(mondayOf("2026-11-01")).toBe("2026-10-26"); // across a month boundary
  });
});
