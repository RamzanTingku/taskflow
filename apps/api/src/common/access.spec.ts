import { projectAccess } from "@taskflow/shared";
import { describe, expect, it } from "vitest";

describe("projectAccess policy", () => {
  it("admins manage every project, private or not", () => {
    expect(projectAccess("ADMIN", "PRIVATE", null)).toEqual({ canView: true, canEdit: true, canManage: true });
    expect(projectAccess("OWNER", "ORG", null).canManage).toBe(true);
  });
  it("members edit org-wide projects but cannot manage them", () => {
    expect(projectAccess("MEMBER", "ORG", null)).toEqual({ canView: true, canEdit: true, canManage: false });
  });
  it("members can't see private projects they aren't in", () => {
    expect(projectAccess("MEMBER", "PRIVATE", null).canView).toBe(false);
    expect(projectAccess("MEMBER", "PRIVATE", "EDITOR").canEdit).toBe(true);
  });
  it("a project VIEWER role caps a member to read-only", () => {
    expect(projectAccess("MEMBER", "ORG", "VIEWER")).toEqual({ canView: true, canEdit: false, canManage: false });
  });
  it("org viewers only read, even as project editors", () => {
    expect(projectAccess("VIEWER", "ORG", null).canEdit).toBe(false);
    expect(projectAccess("VIEWER", "PRIVATE", "EDITOR").canEdit).toBe(false);
  });
  it("non-members see nothing", () => {
    expect(projectAccess(null, "ORG", "EDITOR").canView).toBe(false);
  });
});
