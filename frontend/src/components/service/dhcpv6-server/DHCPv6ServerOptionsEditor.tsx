"use client";

import { useTranslations } from "next-intl";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import type { DHCPv6OptionScope, DHCPv6ServerCapabilities } from "@/lib/api/dhcpv6-server";
import {
  OPTION_LEAVES,
  isMultiOption,
  scopeOptionLeaves,
  type OptionsDraft,
  valueKey,
} from "@/lib/api/dhcpv6-server-save-ops";
import { NumberField } from "@/components/ui/number-field";
import { TextField } from "./DHCPv6ServerFields";

interface Props {
  scope: DHCPv6OptionScope;
  capabilities: DHCPv6ServerCapabilities;
  value: OptionsDraft;
  onChange: (value: OptionsDraft) => void;
  /** Prefix of the control ids, unique in the modal. */
  idPrefix: string;
  disabled?: boolean;
}

/**
 * The options of one scope (shared network, subnet, range, static mapping):
 * one control per option leaf the device has below that scope, a chip list
 * for each `multi:` leaf. Renders nothing for a scope without options.
 */
export function DHCPv6ServerOptionsEditor({ scope, capabilities, value, onChange, idPrefix, disabled = false }: Props) {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const leaves = scopeOptionLeaves(capabilities, scope);
  if (leaves.length === 0) return null;

  const setValue = (name: string, next: string) => onChange({ ...value, values: { ...value.values, [name]: next } });
  const setList = (name: string, next: string[]) => onChange({ ...value, lists: { ...value.lists, [name]: next } });
  const setPending = (name: string, next: string) =>
    onChange({ ...value, pending: { ...value.pending, [name]: next } });

  return (
    <div className="grid grid-cols-2 gap-4">
      {leaves.map((name) => {
        const { field, label: labelKey, op } = OPTION_LEAVES[name];
        const id = `${idPrefix}-${op}`;
        const label = t(`labels.${labelKey}`);
        if (isMultiOption(capabilities, name)) {
          return (
            <div key={name} className="col-span-2">
              <MultiValueInput
                id={id}
                label={label}
                values={value.lists[name] ?? []}
                onChange={(next) => setList(name, next)}
                draft={value.pending[name] ?? ""}
                onDraftChange={(next) => setPending(name, next)}
                compareKey={valueKey}
                addLabel={tc("addValue", { label })}
                removeLabel={(v) => tc("removeValue", { value: v })}
                disabled={disabled}
              />
            </div>
          );
        }
        if (field === "info_refresh_time") {
          return (
            <NumberField
              mono
              key={name}
              id={id}
              label={label}
              value={value.values[name] ?? ""}
              onChange={(next) => setValue(name, next)}
              range={capabilities.ranges.info_refresh_time}
              disabled={disabled}
            />
          );
        }
        return (
          <TextField
            key={name}
            id={id}
            label={label}
            value={value.values[name] ?? ""}
            onChange={(next) => setValue(name, next)}
            disabled={disabled}
          />
        );
      })}
    </div>
  );
}
