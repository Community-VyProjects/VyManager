import { sessionService, type Instance, type Site } from "./session";

/** The instances of one site. */
export interface SiteInstances {
  site: Site;
  instances: Instance[];
}

/**
 * Every site with its instances, in the order the backend lists the sites. One unreadable site
 * fails the read: a part list would hide instances from the screens that pick or show them.
 */
export async function readSiteInstances(): Promise<SiteInstances[]> {
  const sites = await sessionService.listSites();
  const lists = await Promise.all(sites.map((site) => sessionService.listInstances(site.id)));
  return sites.map((site, index) => ({ site, instances: lists[index] }));
}
