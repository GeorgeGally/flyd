import { describe, expect, it, vi } from "vitest";
import { listenNear } from "../view.js";

const busy = () => Object.assign(new Error("busy"), { code: "EADDRINUSE" });

describe("the desktop view's port", () => {
  it("never takes the phone's published port", async () => {
    const listen = vi.fn(async (port: number) => { if (port === 4818) throw busy(); return port; });
    expect(await listenNear({ listen }, 4818, false)).toBe(4821);
    await expect(listenNear({ listen }, 4819, true)).rejects.toThrow("kept for your phone");
    expect(listen).not.toHaveBeenCalledWith(4819);
    expect(listen).not.toHaveBeenCalledWith(4820);
  });
});
