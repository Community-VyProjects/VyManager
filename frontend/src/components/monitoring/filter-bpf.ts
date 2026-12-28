import { inRange, wholeText } from "@/lib/validators/number-range";
import { PORT_RANGE } from "@/lib/validators/port-multi";

export type AttributeKey =
  | "protocol"
  | "src_host"
  | "dst_host"
  | "host"
  | "src_port"
  | "dst_port"
  | "port";

export type Connector = "AND" | "OR";

export interface Condition {
  id: number;
  connector: Connector;
  attribute: AttributeKey;
  operator: string;
  value: string;
}

interface AttributeDef {
  type: "select" | "ip" | "port";
  operators: string[];
  placeholder?: string;
  /** For IP attributes: [host example, network example], shown as "<host> or <network>". */
  examples?: [string, string];
}

export const ATTRIBUTES: Record<AttributeKey, AttributeDef> = {
  protocol: {
    type: "select",
    operators: ["is", "is not"],
  },
  src_host: {
    type: "ip",
    operators: ["is", "is not", "in network"],
    examples: ["10.0.0.1", "10.0.0.0/24"],
  },
  dst_host: {
    type: "ip",
    operators: ["is", "is not", "in network"],
    examples: ["8.8.8.8", "0.0.0.0/0"],
  },
  host: {
    type: "ip",
    operators: ["is", "is not", "in network"],
    examples: ["10.0.0.1", "10.0.0.0/24"],
  },
  src_port: {
    type: "port",
    operators: ["equals", "does not equal"],
    placeholder: "443",
  },
  dst_port: {
    type: "port",
    operators: ["equals", "does not equal"],
    placeholder: "80",
  },
  port: {
    type: "port",
    operators: ["equals", "does not equal"],
    placeholder: "53",
  },
};

export function buildBPF(conditions: Condition[]): string {
  const valid = conditions.filter((c) => c.value.trim() !== "");
  if (valid.length === 0) return "";

  return valid
    .map((cond, i) => {
      const v = ATTRIBUTES[cond.attribute].type === "port" ? wholeText(cond.value) : cond.value.trim();
      let expr = "";

      switch (cond.attribute) {
        case "protocol":
          expr = cond.operator === "is not" ? `not ${v}` : v;
          break;
        case "src_host":
          if (cond.operator === "in network") expr = `src net ${v}`;
          else if (cond.operator === "is not") expr = `not src host ${v}`;
          else expr = `src host ${v}`;
          break;
        case "dst_host":
          if (cond.operator === "in network") expr = `dst net ${v}`;
          else if (cond.operator === "is not") expr = `not dst host ${v}`;
          else expr = `dst host ${v}`;
          break;
        case "host":
          if (cond.operator === "in network") expr = `net ${v}`;
          else if (cond.operator === "is not") expr = `not host ${v}`;
          else expr = `host ${v}`;
          break;
        case "src_port":
          expr =
            cond.operator === "does not equal"
              ? `not src port ${v}`
              : `src port ${v}`;
          break;
        case "dst_port":
          expr =
            cond.operator === "does not equal"
              ? `not dst port ${v}`
              : `dst port ${v}`;
          break;
        case "port":
          expr =
            cond.operator === "does not equal"
              ? `not port ${v}`
              : `port ${v}`;
          break;
      }

      return i === 0 ? expr : `${cond.connector.toLowerCase()} ${expr}`;
    })
    .join(" ");
}

/** The first condition whose port is no port, by its position (from 1) in the list. A blank one is not in the filter. */
export function filterPortProblem(conditions: Condition[]): { position: number; attribute: AttributeKey } | null {
  const index = conditions.findIndex((c) => ATTRIBUTES[c.attribute].type === "port" && !inRange(wholeText(c.value), PORT_RANGE));
  return index < 0 ? null : { position: index + 1, attribute: conditions[index].attribute };
}
