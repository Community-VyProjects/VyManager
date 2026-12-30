import { useTranslations } from "next-intl";
import type { OspfProblem, OspfProblemKey } from "@/lib/api/ospf-save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The label of each field whose range error is the shared `common.rangeError`. */
const RANGE_FIELD = {
  referenceBandwidthRange: "overview.referenceBandwidth",
  maximumPathsRange: "overview.maximumPaths",
  defaultMetricRange: "overview.defaultMetric",
  metricRange: "fields.metric",
  spfDelayRange: "advanced.delayMs",
  spfInitialHoldtimeRange: "advanced.initialHoldtimeMs",
  spfMaxHoldtimeRange: "advanced.maxHoldtimeMs",
  distanceGlobalRange: "advanced.globalDistance",
  distanceExternalRange: "advanced.external",
  distanceInterAreaRange: "advanced.interArea",
  distanceIntraAreaRange: "advanced.intraArea",
  onShutdownRange: "advanced.onShutdown",
  onStartupRange: "advanced.onStartup",
  gracePeriodRange: "advanced.gracePeriod",
  supportedGraceTimeRange: "advanced.supportedGraceTime",
  refreshTimersRange: "advanced.refreshTimers",
  aggregationTimerRange: "advanced.aggregationTimer",
  pollIntervalRange: "advanced.pollInterval",
  summaryTagRange: "advanced.tag",
  globalBlockLowRange: "advanced.globalBlockLow",
  globalBlockHighRange: "advanced.globalBlockHigh",
  localBlockLowRange: "advanced.localBlockLow",
  localBlockHighRange: "advanced.localBlockHigh",
  labelDepthRange: "advanced.maximumLabelDepth",
  srIndexRange: "advanced.sidIndex",
  defaultCostRange: "areaModal.defaultCost",
  bandwidthRange: "interfaceModal.bandwidth",
  helloIntervalRange: "interfaceModal.helloInterval",
  deadIntervalRange: "interfaceModal.deadInterval",
  helloMultiplierRange: "interfaceModal.helloMultiplier",
  retransmitIntervalRange: "interfaceModal.retransmitInterval",
  transmitDelayRange: "interfaceModal.transmitDelay",
  costRange: "fields.cost",
  priorityRange: "fields.priority",
  ldpSyncHolddownRange: "interfaceModal.ldpSyncHolddown",
  retransmitWindowRange: "interfaceModal.retransmitWindow",
} as const satisfies Partial<Record<OspfProblemKey, string>>;

/** The card of each range field of the Advanced tab whose own label does not name it. */
const RANGE_SECTION = {
  spfDelayRange: "advanced.spfThrottleTimers",
  spfInitialHoldtimeRange: "advanced.spfThrottleTimers",
  spfMaxHoldtimeRange: "advanced.spfThrottleTimers",
  distanceExternalRange: "advanced.administrativeDistance",
  distanceInterAreaRange: "advanced.administrativeDistance",
  distanceIntraAreaRange: "advanced.administrativeDistance",
  onShutdownRange: "advanced.maxMetricRouterLsa",
  onStartupRange: "advanced.maxMetricRouterLsa",
} as const satisfies Partial<Record<OspfProblemKey, string>>;

/** Every other problem has a message of its own. */
const MESSAGE = {
  helloMultiplierDeadInterval: "interfaceModal.helloMultiplierDeadInterval",
  areaIdRequired: "areaModal.areaIdRequired",
  areaIdInvalid: "areaModal.areaIdInvalid",
  areaIdExists: "areaModal.areaIdExists",
  networkExists: "areaModal.networkExists",
  rangePrefixRequired: "areaModal.rangePrefixRequired",
  rangeDuplicate: "areaModal.rangeDuplicate",
  virtualLinkAddressRequired: "areaModal.virtualLinkAddressRequired",
  virtualLinkDuplicate: "areaModal.virtualLinkDuplicate",
  accessListRequired: "advanced.accessListRequired",
  accessListDuplicate: "advanced.accessListDuplicate",
  neighborAddressRequired: "advanced.neighborAddressRequired",
  neighborDuplicate: "advanced.neighborDuplicate",
  summaryPrefixRequired: "advanced.summaryPrefixRequired",
  summaryDuplicate: "advanced.summaryDuplicate",
  srPrefixRequired: "advanced.srPrefixRequired",
  srPrefixDuplicate: "advanced.srPrefixDuplicate",
  summaryTagNoAdvertise: "advanced.summaryTagNoAdvertise",
  srIndexRequired: "advanced.srIndexRequired",
  srBlockPair: "advanced.srBlockPair",
  srBlockOrder: "advanced.srBlockOrder",
  srLocalNeedsGlobal: "advanced.srLocalNeedsGlobal",
} as const satisfies Record<Exclude<OspfProblemKey, keyof typeof RANGE_FIELD>, string>;

/** The labels of the low and high field of a label block. */
const BLOCK_LABELS = {
  global: ["advanced.globalBlockLow", "advanced.globalBlockHigh"],
  local: ["advanced.localBlockLow", "advanced.localBlockHigh"],
} as const;

/** The text of a failed OSPF save check; a problem of a list row or card is named by it. */
export function useOspfProblemText(): (problem: OspfProblem) => string {
  const t = useTranslations("ospf");
  const tc = useTranslations("common");
  return ({ key, min, max, name, block }) => {
    const bounds = { min: String(min ?? ""), max: String(max ?? "") };
    const [low, high] = block ? BLOCK_LABELS[block].map((label) => t(label)) : ["", ""];
    const error = isFieldRange(RANGE_FIELD, key)
      ? tc("rangeError", { field: t(RANGE_FIELD[key]), ...bounds })
      : t(MESSAGE[key], { ...bounds, low, high });
    const where = name || (isFieldRange(RANGE_SECTION, key) && t(RANGE_SECTION[key]));
    return where ? tc("rowError", { name: where, error }) : error;
  };
}
