import { describe, expect, it } from "vitest";
import { generatePassword, MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH, passwordProblem } from "../password";

describe("passwordProblem", () => {
  it("verlangt Mindestlänge", () => {
    expect(passwordProblem("kurz")).toContain(String(MIN_PASSWORD_LENGTH));
    expect(passwordProblem("a".repeat(MIN_PASSWORD_LENGTH))).toBeNull();
  });
  it("lehnt Passwörter über 72 Bytes ab (bcrypt kürzt sonst still)", () => {
    expect(passwordProblem("a".repeat(MAX_PASSWORD_BYTES))).toBeNull();
    expect(passwordProblem("a".repeat(MAX_PASSWORD_BYTES + 1))).toContain("zu lang");
    expect(passwordProblem("ä".repeat(40))).toContain("zu lang"); // 80 Bytes
  });
  it("lehnt nur Leerzeichen ab", () => {
    expect(passwordProblem(" ".repeat(12))).toContain("Leerzeichen");
  });
  it("das neue Passwort muss sich vom bisherigen unterscheiden", () => {
    expect(passwordProblem("Start-Passwort-1", "Start-Passwort-1")).toContain("unterscheiden");
    expect(passwordProblem("Neues-Passwort-2", "Start-Passwort-1")).toBeNull();
  });
});

describe("generatePassword", () => {
  it("erzeugt ein gültiges Passwort mit Klein-, Großbuchstaben, Ziffer und Sonderzeichen", () => {
    for (let n = 0; n < 50; n++) {
      const pw = generatePassword(16);
      expect(pw).toHaveLength(16);
      expect(passwordProblem(pw)).toBeNull();
      expect(/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[2-9]/.test(pw) && /[-_.!?#]/.test(pw)).toBe(true);
      expect(/[01OIl]/.test(pw)).toBe(false);
    }
  });
  it("zwei Passwörter sind verschieden", () => {
    expect(generatePassword()).not.toBe(generatePassword());
  });
  it("mindestens 12 Zeichen, auch bei kleinem Wunsch", () => {
    expect(generatePassword(4)).toHaveLength(12);
  });
});
