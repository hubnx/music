import { expect, it } from "vitest";
import { diskSize } from "../src/format.ts";

it("a size on disk reads in MB below a gigabyte, rounded up, so a little never reads as nothing", () => {
  expect(diskSize(50)).toBe("1 MB");
  expect(diskSize(500 * 1024 ** 2)).toBe("500 MB");
  expect(diskSize(14.2 * 1024 ** 3)).toBe("14.2 GB");
});
