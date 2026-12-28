import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { SSTPC_RANGES, sstpcNumbers, sstpcRangeProblem, sstpcService, type SstpcInterface } from "@/lib/api/sstpc";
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
    assert.match(modal, /const mask = secretMaskProblem\(null, password\);\n\s*return mask && tc\(mask, \{ field: tc\("password"\) \}\);\n\s*\};\n\n\s*const validateCreate/);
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

describe("SSTPC numbers", () => {
  const typed = (over: Partial<Parameters<typeof sstpcNumbers>[0]>) => ({ port: "", default_route_distance: "", mtu: "", ...over });

  it("keeps the lab bounds", () => {
    assert.deepEqual(SSTPC_RANGES, {
      port: { min: 1, max: 65535 },
      default_route_distance: { min: 1, max: 255 },
      mtu: { min: 68, max: 1500 },
    });
  });

  it("refuses text that is not a whole number in range", () => {
    for (const field of ["port", "default_route_distance", "mtu"] as const) {
      const range = SSTPC_RANGES[field];
      for (const bad of ["64e", "1e3", "2.5", "-1", "0x50", `${range.min - 1}`, `${range.max + 1}`]) {
        assert.deepEqual(sstpcRangeProblem(typed({ [field]: bad })), { problem: "rangeError", params: range, field }, `${field} ${bad}`);
      }
      for (const ok of ["", " ", `${range.min}`, ` 0${range.max} `]) assert.equal(sstpcRangeProblem(typed({ [field]: ok })), null, ok);
    }
  });

  it("sends the text the check read, and nothing for a number equal to the stored one", async () => {
    const sent: { op: string; value?: string }[][] = [];
    const service = Object.create(sstpcService) as typeof sstpcService;
    service.batchConfigure = async (_name, operations) => {
      sent.push(operations);
      return { success: true };
    };
    const current = { name: "sstpc0", port: "0443", default_route_distance: "210", mtu: "1452" } as SstpcInterface;
    await service.updateInterface("sstpc0", current, sstpcNumbers({ port: "443", default_route_distance: "0210", mtu: "1452" }));
    assert.deepEqual(sent, []);
    await service.updateInterface("sstpc0", current, sstpcNumbers({ port: " 0444 ", default_route_distance: "", mtu: "1400" }));
    assert.deepEqual(sent, [[
      { op: "set_port", value: "444" },
      { op: "delete_default_route_distance" },
      { op: "set_mtu", value: "1400" },
    ]]);
    const modal = readFileSync(new URL("./SstpcModal.tsx", import.meta.url), "utf8");
    assert.match(modal, /const numbers = sstpcNumbers\(typedNumbers\);/);
    assert.match(modal, /const outside = sstpcRangeProblem\(typedNumbers\);/);
    assert.doesNotMatch(modal, /type="number"|Number\(/);
  });
});
