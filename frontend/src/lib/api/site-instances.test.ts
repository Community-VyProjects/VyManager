import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { sessionService, type Instance, type Site } from "./session";
import { readSiteInstances } from "./site-instances";

const original = {
  listSites: sessionService.listSites.bind(sessionService),
  listInstances: sessionService.listInstances.bind(sessionService),
};

afterEach(() => {
  Object.assign(sessionService, original);
});

const site = (id: string) => ({ id, name: `Site ${id}` }) as Site;
const instance = (id: string, siteId: string) => ({ id, name: `Router ${id}`, site_id: siteId }) as Instance;

describe("the sites with their instances", () => {
  it("lists every site with its own instances, in the sites' order", async () => {
    sessionService.listSites = async () => [site("s2"), site("s1"), site("s3")];
    sessionService.listInstances = async (siteId: string) =>
      siteId === "s1" ? [instance("i1", "s1"), instance("i2", "s1")] : siteId === "s2" ? [instance("i3", "s2")] : [];
    const read = await readSiteInstances();
    assert.deepEqual(
      read.map(({ site: listed, instances }) => [listed.id, instances.map((row) => row.id)]),
      [
        ["s2", ["i3"]],
        ["s1", ["i1", "i2"]],
        ["s3", []],
      ],
    );
  });

  it("fails as a whole when one site cannot be read, with the failure as it was thrown", async () => {
    const refusal = { message: "Site s2 not found", status: 404 };
    sessionService.listSites = async () => [site("s1"), site("s2")];
    sessionService.listInstances = async (siteId: string) => {
      if (siteId === "s2") throw refusal;
      return [instance("i1", "s1")];
    };
    await assert.rejects(readSiteInstances(), (err) => err === refusal);
  });

  it("fails with the sites read's own failure", async () => {
    const refusal = { message: "Not authenticated", status: 401 };
    sessionService.listSites = async () => {
      throw refusal;
    };
    await assert.rejects(readSiteInstances(), (err) => err === refusal);
  });
});
