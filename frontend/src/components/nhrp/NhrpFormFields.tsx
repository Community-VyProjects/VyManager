"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  /** Served keywords the leaf takes beside an address, offered as suggestions. */
  keywords?: string[];
  placeholder?: string;
  /** The value is the tag id, so an edit cannot change it. */
  disabled?: boolean;
  onChange: (value: string) => void;
}

/** A labelled text leaf. One that also takes served keywords offers them as the input's suggestions. */
export function NhrpTextField({ id, label, value, keywords = [], placeholder, disabled, onChange }: TextFieldProps) {
  const listId = keywords.length > 0 ? `${id}-keywords` : undefined;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        list={listId}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className="font-mono"
      />
      {listId && (
        <datalist id={listId}>
          {keywords.map((keyword) => (
            <option key={keyword} value={keyword} />
          ))}
        </datalist>
      )}
    </div>
  );
}
