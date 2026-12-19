import { describe, expect, it } from "bun:test";

import { appendChunks, transcriptContext } from "../server/voice-context";
import { keepVoiceFragment, type VoiceFragment, voiceTurns } from "../shared/voice";

describe("voice context and result boundaries", () => {
  it("keeps overlapping speech, late fragments, and corrections in context without treating fragments as turns", () => {
    const fragments: VoiceFragment[] = [
      { role: "user", text: "Schedule for ", startMs: 100, endMs: 300 },
      { role: "assistant", text: "Let me check.", startMs: 200, endMs: 700 },
      { role: "user", text: "Friday.", startMs: 400, endMs: 600 },
      { role: "user", text: "Actually, Thursday.", startMs: 4000, endMs: 4500 },
      { role: "user", text: "Unrelated future request.", startMs: 12000, endMs: 12500 },
    ];
    expect(voiceTurns(fragments)[0].text).toBe("Schedule for Friday.");
    const first = transcriptContext(fragments, 800)!;
    expect(first.display).toBe("Schedule for Friday.");
    expect(first.input).not.toContain("Thursday");
    const corrected = transcriptContext(fragments, 4700)!;
    expect(corrected.input).toContain("Friday.");
    expect(corrected.display).toBe("Actually, Thursday.");
    expect(corrected.input).not.toContain("Unrelated future request");
    expect(keepVoiceFragment(fragments, fragments[0])).toBe(fragments);
    expect(transcriptContext([fragments[1]], 800)).toBeNull();
    expect(
      transcriptContext(
        [{ role: "user", text: "Very old context", startMs: 0, endMs: 50 }],
        400_000,
      ),
    ).toBeNull();
  });

  it("keeps every UTF-8 chunk below the token ceiling without breaking Chinese or emoji", () => {
    const result = "已完成验证。新的记录日期为星期四。🙂".repeat(100);
    const chunks = appendChunks(result);
    expect(chunks.join("")).toBe(result);
    for (const chunk of chunks) {
      expect(new TextEncoder().encode(chunk).length).toBeLessThanOrEqual(480);
      expect(chunk).not.toContain("\uFFFD");
    }
    expect(appendChunks("   ")).toEqual([]);
  });
});
