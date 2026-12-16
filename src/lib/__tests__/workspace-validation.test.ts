import { describe, expect, it } from "vitest";
import { validateCategory, validateCategoryIds } from "../categories";
import { validateCustomer, validateCustomerMessage } from "../customers";
import { DASHBOARD_WIDGETS, defaultLayout, moveWidget, normalizeLayout, validateLayout } from "../dashboard-layout";
import { validateEstimatedHours, validateWorkspaceSettings } from "../settings";

const ID = "11111111-1111-4111-8111-111111111111";

describe("Dashboard-Layout", () => {
  it("leer oder kaputt = Standard", () => {
    expect(normalizeLayout(undefined)).toEqual(defaultLayout());
    expect(normalizeLayout([])).toEqual(defaultLayout());
    expect(normalizeLayout("x")).toEqual(defaultLayout());
  });
  it("behält Reihenfolge und Sichtbarkeit, entfernt Unbekanntes und Doppeltes, ergänzt Neues am Ende", () => {
    const out = normalizeLayout([
      { id: "finance", visible: false },
      { id: "nope", visible: true },
      { id: "finance", visible: true },
      { id: "inquiries", visible: true },
    ]);
    expect(out.slice(0, 2)).toEqual([
      { id: "finance", visible: false },
      { id: "inquiries", visible: true },
    ]);
    expect(out).toHaveLength(DASHBOARD_WIDGETS.length);
    expect(out.slice(2).every((w) => w.visible)).toBe(true);
  });
  it("validateLayout verlangt echte Bausteine", () => {
    expect(validateLayout({ widgets: [{ id: "finance", visible: true }] })).toMatchObject({ ok: true });
    expect(validateLayout({ widgets: [{ id: "finance", visible: "ja" }] })).toMatchObject({ ok: false });
    expect(validateLayout({ widgets: [{ id: "hack", visible: true }] })).toMatchObject({ ok: false });
    expect(validateLayout({ widgets: [{ id: "finance", visible: true }, { id: "finance", visible: true }] })).toMatchObject({ ok: false });
    expect(validateLayout(null)).toMatchObject({ ok: false });
  });
  it("moveWidget", () => {
    const l = defaultLayout();
    expect(moveWidget(l, "appointments", -1).map((w) => w.id).slice(0, 2)).toEqual(["appointments", "inquiries"]);
    expect(moveWidget(l, "inquiries", -1)).toBe(l);
    expect(moveWidget(l, "weekly_chart", 1)).toBe(l);
  });
});

describe("Kategorien", () => {
  it("validateCategory", () => {
    expect(validateCategory({ name: " Stammkunden ", color: "blue" })).toEqual({ ok: true, value: { name: "Stammkunden", color: "blue" } });
    expect(validateCategory({ name: "X", color: "pink" })).toMatchObject({ ok: true, value: { color: "green" } });
    expect(validateCategory({ name: "" })).toMatchObject({ ok: false });
    expect(validateCategory({ name: "x".repeat(61) })).toMatchObject({ ok: false });
  });
  it("validateCategoryIds", () => {
    expect(validateCategoryIds([ID, ID])).toEqual({ ok: true, value: [ID] });
    expect(validateCategoryIds(["x"])).toMatchObject({ ok: false });
    expect(validateCategoryIds("x")).toMatchObject({ ok: false });
  });
});

describe("Kunden", () => {
  it("validateCustomer", () => {
    expect(validateCustomer({ name: "Eva", email: "eva@example.de", phone: " ", workDescription: "Hecke" })).toMatchObject({
      ok: true,
      value: { phone: null, workDescription: "Hecke" },
    });
    expect(validateCustomer({ name: "Eva", email: "kaputt" })).toMatchObject({ ok: false });
    expect(validateCustomer({ name: "", email: "a@b.de" })).toMatchObject({ ok: false });
    expect(validateCustomer({ name: "A", email: "a@b.de", workDescription: "x".repeat(5001) })).toMatchObject({ ok: false });
  });
  it("validateCustomerMessage", () => {
    expect(validateCustomerMessage({ customerId: ID, subject: "Hallo", body: "Text" })).toMatchObject({ ok: true });
    expect(validateCustomerMessage({ customerId: ID, subject: "", body: "Text" })).toMatchObject({ ok: false });
    expect(validateCustomerMessage({ customerId: "x", subject: "a", body: "b" })).toMatchObject({ ok: false });
    expect(validateCustomerMessage({ customerId: ID, subject: "a", body: "x".repeat(10001) })).toMatchObject({ ok: false });
  });
});

describe("Einstellungen", () => {
  it("validateWorkspaceSettings", () => {
    expect(validateWorkspaceSettings({ messagingEnabled: true, avgOrderHours: "6,5", capacityBufferPct: "15" })).toEqual({
      ok: true,
      value: { messagingEnabled: true, avgOrderHours: 6.5, capacityBufferPct: 15 },
    });
    expect(validateWorkspaceSettings({ avgOrderHours: 0, capacityBufferPct: 10 })).toMatchObject({ ok: false });
    expect(validateWorkspaceSettings({ avgOrderHours: 8, capacityBufferPct: 51 })).toMatchObject({ ok: false });
    expect(validateWorkspaceSettings({ avgOrderHours: 8, capacityBufferPct: 1.5 })).toMatchObject({ ok: false });
    expect(validateWorkspaceSettings({ avgOrderHours: 8, capacityBufferPct: 10 })).toMatchObject({ value: { messagingEnabled: false } });
  });
  it("validateEstimatedHours: leer = nicht geschätzt", () => {
    expect(validateEstimatedHours("")).toEqual({ ok: true, value: null });
    expect(validateEstimatedHours("2,5")).toEqual({ ok: true, value: 2.5 });
    expect(validateEstimatedHours(0)).toMatchObject({ ok: false });
    expect(validateEstimatedHours("abc")).toMatchObject({ ok: false });
  });
});
