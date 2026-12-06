import { describe, expect, it } from "vitest";
import { isAuthorizedCron } from "@/lib/server/cron-auth";

describe("isAuthorizedCron", () => {
  it("richtiges Geheimnis → erlaubt", () => {
    expect(isAuthorizedCron("s3cret-wert", "s3cret-wert")).toBe(true);
  });
  it("falsches Geheimnis → abgelehnt", () => {
    expect(isAuthorizedCron("falsch", "s3cret-wert")).toBe(false);
  });
  it("fehlender Header → abgelehnt", () => {
    expect(isAuthorizedCron(null, "s3cret-wert")).toBe(false);
  });
  it("nicht gesetztes Geheimnis → immer abgelehnt (Endpunkt bleibt zu)", () => {
    expect(isAuthorizedCron("", undefined)).toBe(false);
    expect(isAuthorizedCron("x", "")).toBe(false);
  });
  it("anderer Länge → abgelehnt", () => {
    expect(isAuthorizedCron("s3cret", "s3cret-wert")).toBe(false);
  });
});
