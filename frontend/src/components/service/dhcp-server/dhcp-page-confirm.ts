import type { ReactNode } from "react";
import type { PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import type { DHCPConfigResponse, DHCPLease, DHCPServerService, DHCPSubnet } from "@/lib/api/dhcp-server";

/** The page change a confirm was opened for; kept after close so its text does not flip while it animates out. */
export type ConfirmSubject =
  | { kind: "globalToggle"; disable: boolean }
  | { kind: "networkToggle"; network: string; disable: boolean }
  | { kind: "deleteNetwork"; network: string }
  | { kind: "deleteSubnet"; network: string; subnet: string }
  | { kind: "deleteMapping"; network: string; subnet: string; mapping: string }
  | { kind: "deleteRange"; network: string; subnet: string; rangeId: string; start: string; stop: string }
  | { kind: "releaseLease"; ip: string; hostname?: string };

/** The `dhcpServer` keys a page confirm reads as plain text. */
export type ConfirmKey =
  | "toggle.disableGlobalTitle"
  | "toggle.enableGlobalTitle"
  | "toggle.disableGlobalDescription"
  | "toggle.enableGlobalDescription"
  | "toggle.disable"
  | "toggle.enable"
  | "toggle.disableNetworkTitle"
  | "toggle.enableNetworkTitle"
  | "toggle.disableNetworkDescription"
  | "toggle.enableNetworkDescription"
  | "page.errors.lastNetwork"
  | "deleteNetwork.titleNetwork"
  | "deleteNetwork.titleSubnet"
  | "deleteNetwork.failed"
  | "deleteMapping.title"
  | "deleteMapping.confirm"
  | "deleteMapping.failed"
  | "range.deleteTitle"
  | "range.deleteFailed"
  | "releaseLease.title"
  | "releaseLease.confirm"
  | "page.errors.clearLeaseFailed";

/** The `dhcpServer` keys a page confirm reads with `<mono>` tags. */
export type ConfirmRichKey =
  | "deleteNetwork.descriptionNetwork"
  | "deleteNetwork.descriptionSubnet"
  | "deleteMapping.description"
  | "range.deleteDescription"
  | "releaseLease.description"
  | "releaseLease.descriptionHost";

export type ConfirmService = Pick<
  DHCPServerService,
  | "setGlobalDisable"
  | "deleteGlobalDisable"
  | "setSharedNetworkDisable"
  | "deleteSharedNetworkDisable"
  | "deleteSharedNetwork"
  | "deleteSubnet"
  | "deleteStaticMapping"
  | "deleteRange"
  | "clearLease"
>;

export interface ConfirmDeps {
  config: DHCPConfigResponse | null;
  service: ConfirmService;
  t: (key: ConfirmKey, values?: Record<string, string>) => string;
  rich: (key: ConfirmRichKey, values: Record<string, string>) => ReactNode;
  tc: (key: "operationFailed" | "delete") => string;
  /** The shared network the page shows. */
  selectedNetwork: string | null;
  clearSelection: () => void;
  reloadConfig: () => void;
  reloadLeases: () => void;
}

function findSubnet(config: DHCPConfigResponse, network: string, subnet: string): DHCPSubnet | null {
  return config.shared_networks.find((n) => n.name === network)?.subnets.find((s) => s.subnet === subnet) ?? null;
}

/** Whether the subject of a confirm is still as it was when the confirm opened. */
export function confirmSubjectPresent(config: DHCPConfigResponse, leases: DHCPLease[], subject: ConfirmSubject): boolean {
  switch (subject.kind) {
    case "globalToggle":
      return (config.global_config.disable ?? false) !== subject.disable;
    case "networkToggle": {
      const network = config.shared_networks.find((n) => n.name === subject.network);
      return !!network && (network.disable ?? false) !== subject.disable;
    }
    case "deleteNetwork":
      return config.shared_networks.some((n) => n.name === subject.network);
    case "deleteSubnet":
      return findSubnet(config, subject.network, subject.subnet) !== null;
    case "deleteMapping":
      return (
        findSubnet(config, subject.network, subject.subnet)?.static_mappings.some((m) => m.name === subject.mapping) ??
        false
      );
    case "deleteRange":
      return (
        findSubnet(config, subject.network, subject.subnet)?.ranges.some((r) => r.range_id === subject.rangeId) ?? false
      );
    case "releaseLease":
      return leases.some((l) => l.ip_address === subject.ip);
  }
}

/** The confirm for a page change; a refused commit or a refusal keeps it open with its message. */
export function pageConfirmAction(subject: ConfirmSubject, deps: ConfirmDeps): PageConfirmAction {
  const { service, t, rich, tc } = deps;
  const reloadAll = () => {
    deps.reloadConfig();
    deps.reloadLeases();
  };
  switch (subject.kind) {
    case "globalToggle":
      return {
        title: subject.disable ? t("toggle.disableGlobalTitle") : t("toggle.enableGlobalTitle"),
        description: subject.disable ? t("toggle.disableGlobalDescription") : t("toggle.enableGlobalDescription"),
        confirmLabel: subject.disable ? t("toggle.disable") : t("toggle.enable"),
        failedMessage: tc("operationFailed"),
        destructive: subject.disable,
        run: () => (subject.disable ? service.setGlobalDisable() : service.deleteGlobalDisable()),
        onSuccess: deps.reloadConfig,
      };
    case "networkToggle": {
      const name = subject.network;
      return {
        title: subject.disable ? t("toggle.disableNetworkTitle", { name }) : t("toggle.enableNetworkTitle", { name }),
        description: subject.disable
          ? t("toggle.disableNetworkDescription", { name })
          : t("toggle.enableNetworkDescription", { name }),
        confirmLabel: subject.disable ? t("toggle.disable") : t("toggle.enable"),
        failedMessage: tc("operationFailed"),
        destructive: subject.disable,
        run: async () => {
          if (!subject.disable) return service.deleteSharedNetworkDisable(name);
          // The device needs one enabled shared network: refuse without sending a commit.
          const enabled = deps.config?.shared_networks.filter((n) => !n.disable).length ?? 0;
          if (enabled <= 1) throw new Error(t("page.errors.lastNetwork"));
          return service.setSharedNetworkDisable(name);
        },
        onSuccess: deps.reloadConfig,
      };
    }
    case "deleteNetwork":
      return {
        title: t("deleteNetwork.titleNetwork"),
        description: rich("deleteNetwork.descriptionNetwork", { name: subject.network }),
        confirmLabel: tc("delete"),
        failedMessage: t("deleteNetwork.failed"),
        destructive: true,
        run: () => service.deleteSharedNetwork(subject.network),
        onSuccess: () => {
          // Only the network the page shows is gone from view; another selection stays.
          if (deps.selectedNetwork === subject.network) deps.clearSelection();
          reloadAll();
        },
      };
    case "deleteSubnet":
      return {
        title: t("deleteNetwork.titleSubnet"),
        description: rich("deleteNetwork.descriptionSubnet", { subnet: subject.subnet, network: subject.network }),
        confirmLabel: tc("delete"),
        failedMessage: t("deleteNetwork.failed"),
        destructive: true,
        run: () => service.deleteSubnet(subject.network, subject.subnet),
        onSuccess: reloadAll,
      };
    case "deleteMapping":
      return {
        title: t("deleteMapping.title"),
        description: rich("deleteMapping.description", {
          name: subject.mapping,
          subnet: subject.subnet,
          network: subject.network,
        }),
        confirmLabel: t("deleteMapping.confirm"),
        failedMessage: t("deleteMapping.failed"),
        destructive: true,
        run: () => service.deleteStaticMapping(subject.network, subject.subnet, subject.mapping),
        onSuccess: reloadAll,
      };
    case "deleteRange":
      return {
        title: t("range.deleteTitle"),
        description: rich("range.deleteDescription", {
          id: subject.rangeId,
          start: subject.start,
          stop: subject.stop,
          subnet: subject.subnet,
        }),
        confirmLabel: tc("delete"),
        failedMessage: t("range.deleteFailed"),
        destructive: true,
        run: () => service.deleteRange(subject.network, subject.subnet, subject.rangeId),
        onSuccess: deps.reloadConfig,
      };
    case "releaseLease":
      return {
        title: t("releaseLease.title"),
        description: subject.hostname
          ? rich("releaseLease.descriptionHost", { ip: subject.ip, hostname: subject.hostname })
          : rich("releaseLease.description", { ip: subject.ip }),
        confirmLabel: t("releaseLease.confirm"),
        failedMessage: t("page.errors.clearLeaseFailed"),
        destructive: true,
        run: () => service.clearLease(subject.ip),
        onSuccess: deps.reloadLeases,
      };
  }
}
