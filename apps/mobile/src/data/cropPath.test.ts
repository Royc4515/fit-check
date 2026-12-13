import { describe, expect, it } from "vitest";
import { sourceCropPath } from "./cropPath";

describe("sourceCropPath", () => {
  it("finds the original photo of an intake cutout", () => {
    expect(sourceCropPath("u/intake/17/3-cutout.png")).toBe("u/intake/17/3.jpg");
  });

  it("finds none for a colour variant's picture, so no recut or paid redraw is offered on it", () => {
    expect(sourceCropPath("u/variants/v1795182344321-cutout.png")).toBeNull();
    expect(sourceCropPath("u/variants/v1795182344321-thumb.png")).toBeNull();
  });
});
