import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isDateElement,
  isNumberElement,
  isArgumentElement,
  isPluralElement,
  isSelectElement,
  isTagElement,
  isTimeElement,
  parse,
} from "@formatjs/icu-messageformat-parser";

const MESSAGES = join(import.meta.dirname, "../../messages");

/** For tests that read the message catalogs: one namespace of one language. */
export function messageCatalog(locale: string, name: string) {
  return JSON.parse(readFileSync(join(MESSAGES, locale, `${name}.json`), "utf8"));
}

/** Every text of a catalog, or of a part of it, with its dotted key, in the order of the file. */
export function messageTexts(messages: object, prefix = ""): [key: string, text: string][] {
  return Object.entries(messages).flatMap(([key, child]) =>
    typeof child === "string" ? [[prefix + key, child] as [string, string]] : messageTexts(child, `${prefix}${key}.`),
  );
}

/** The dotted keys of those texts, in the same order. */
export function messageKeys(messages: object): string[] {
  return messageTexts(messages).map(([key]) => key);
}

/** The text of one dotted key, or undefined when there is none. */
export function messageText(messages: object, key: string): string | undefined {
  return new Map(messageTexts(messages)).get(key);
}

/** The names of the values a text takes, sorted, each once. A key the catalog does not have fails here. */
export function textValues(text: unknown): string[] {
  if (typeof text !== "string") throw new TypeError(`Not a message: ${String(text)}`);
  const names = new Set<string>();
  const walk = (nodes: ReturnType<typeof parse>) => {
    for (const node of nodes) {
      if (isTagElement(node)) walk(node.children);
      else if (isPluralElement(node) || isSelectElement(node)) {
        names.add(node.value);
        for (const option of Object.values(node.options)) walk(option.value);
      } else if (isArgumentElement(node) || isNumberElement(node) || isDateElement(node) || isTimeElement(node)) {
        names.add(node.value);
      }
    }
  };
  walk(parse(text));
  return [...names].sort();
}

/** The names of the values a save check's issue gives its text, sorted: its own, and the label of the field it names. */
export function issueValues(issue: { params: object; lists?: object; field?: string }): string[] {
  return [...Object.keys(issue.params), ...Object.keys(issue.lists ?? {}), ...(issue.field ? ["field"] : [])].sort();
}
