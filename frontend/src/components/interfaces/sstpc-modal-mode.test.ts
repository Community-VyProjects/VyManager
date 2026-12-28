import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { sstpcService, type SstpcInterface } from "@/lib/api/sstpc";
import {
  sstpcLockedName,
  sstpcModalIsEdit,
  sstpcWriteKind,
} from "./sstpc-modal-mode";

describe("sstpcModalIsEdit", () => {
  it("is false for create (null/undefined) and true when an interface is passed", () => {
    assert.equal(sstpcModalIsEdit(null), false);
    assert.equal(sstpcModalIsEdit(undefined), false);
    assert.equal(sstpcModalIsEdit({ name: "sstpc1" }), true);
  });
});

describe("sstpcLockedName", () => {
  it("uses the draft name on create and does not lock", () => {
    assert.deepEqual(sstpcLockedName(null, "sstpc0"), {
      value: "sstpc0",
      disabled: false,
    });
  });

  it("forces the existing name and locks the field on edit", () => {
    assert.deepEqual(sstpcLockedName({ name: "sstpc3" }, "sstpc0"), {
      value: "sstpc3",
      disabled: true,
    });
  });
});

describe("sstpcWriteKind", () => {
  it("creates when there is no existing interface", () => {
    assert.deepEqual(sstpcWriteKind(null), { kind: "create" });
  });

  it("updates the existing name on edit", () => {
    assert.deepEqual(sstpcWriteKind({ name: "sstpc3" }), {
      kind: "update",
      name: "sstpc3",
    });
  });
});

describe("SSTPC password", () => {
  it("refuses a typed mask on create and on edit, through the shared checks", () => {
    const modal = readFileSync(new URL("./SstpcModal.tsx", import.meta.url), "utf8");
    assert.match(modal, /const mask = secretMaskProblem\(null, password\);\n\s*return mask && tc\(mask, \{ field: t\("auth\.password"\) \}\);\n\s*\};\n\n\s*const validateCreate/);
    assert.match(modal, /return validateShared\(\);/);
    assert.match(modal, /const validationError = validateShared\(\);/);
  });

  it("is sent as typed, and never as the mask", async () => {
    const sent: { op: string; value?: string }[][] = [];
    const service = Object.create(sstpcService) as typeof sstpcService;
    service.batchConfigure = async (_name, operations) => {
      sent.push(operations);
      return { success: true };
    };
    const current = { name: "sstpc0", authentication: { username: "u", password: "***" } } as SstpcInterface;
    await service.updateInterface("sstpc0", current, { password: " new " });
    await service.updateInterface("sstpc0", current, { password: "***" });
    await service.updateInterface("sstpc0", current, { password: "  " });
    await service.createInterface({ name: "sstpc1", password: "***" });
    assert.deepEqual(sent, [[{ op: "set_authentication_password", value: " new " }], []]);
  });
});
