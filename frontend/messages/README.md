# UI translations

VyManager uses [next-intl](https://next-intl.dev/) without locale routing. The
locale comes from the language switcher (`NEXT_LOCALE` cookie), then the
browser's `Accept-Language`, then English. See `src/i18n/`.

## Layout

```
messages/
  en/              # source of truth
    index.ts       # registers every namespace (keep alphabetical)
    common.json    # strings shared across features (Cancel, Save, ...)
    sites.json     # one file per feature area
  zh-CN/
    common.json    # same file names; a missing file or key falls back to English
```

## Adding strings for a feature

1. Create `messages/en/<feature>.json` and register it in `messages/en/index.ts`.
   Namespace names follow `src/components/<feature>/` (camelCase for multi-word names).
2. In components:
   ```tsx
   const t = useTranslations("sites");        // client components
   const t = await getTranslations("sites");  // server components
   t("deleteTitle", { name: site.name })      // placeholders use {name}
   ```
   Use `useTranslations("common")` for every string `common.json` already has
   (Save Changes, Port, Password, `defaultPlaceholder` for a default value).
   Do not copy it into a feature file. Keep a feature key only when the screen
   reads it by a computed name (`labels.${id}`), when the word means something
   else there and another language may need a different one (the TCP state
   Close), or when it is one of a set in title case. Each of these is listed in
   `messages-parity.test.ts`.
3. Add `messages/<locale>/<feature>.json` with the same keys. `npm test`
   runs the parity test and fails if a locale is missing a key, if a
   string from `common.json` was copied into a feature file, or if a counted noun is not a
   real plural. A missing key still falls back to English at runtime, so a bad
   deploy does not blank the page, but it is not a finished translation.

Keys are type-checked against the English files, so a typo is a TypeScript error.

## Adding a language

1. Add the tag to `locales` and `localeNames` in `src/i18n/config.ts`.
2. If it shares a language with a locale that is already there, add a row to
   `localeFamilies` with its script and regions. Do not rely on the language
   tag alone. Traditional Chinese must not follow Simplified Chinese.
3. Copy `messages/en/` to `messages/<locale>/` and translate. Counted nouns use
   `{count, plural, one {# item} other {# items}}`, not `item(s)`. Chinese has
   no singular: `one` is never chosen, so that branch must say the same thing
   as `other`, or the sentence must work for one item and many.
4. `npm test` must pass. It runs the parity test; the pull request check runs it too.

## What not to translate

- VyOS configuration keywords and CLI paths (`set interfaces ethernet eth0 ...`,
  `default-action`, `masquerade`) and values that come from the router.
- Protocol names and acronyms: BGP, OSPF, NAT, VRF, QoS, PKI, VPN, DHCP, DNS,
  VLAN, API, SSH, WireGuard, OpenVPN, IPsec, ...
- Error messages returned by the backend (shown as-is for now).

## Lint rule

`npm run lint` runs `vymanager/no-untranslated-text` (`eslint-rules/no-untranslated-text.mjs`)
on `src/**/*.tsx`. It reports JSX text and `placeholder`/`title`/`alt`/`aria-label`/`label`/`description`
string props that contain natural-language words, e.g. `<p>No rules</p>` or `placeholder="Search..."`.
Acronyms, numbers, symbols, and technical values
(`example.com`, `level-1`, `rx/tx`, `ssh`) are not reported.
A lowercase word is reported when a locale already translates it, in any
case (`shortcut` matches `Shortcut`), with a trailing colon (`unknown:`), or in
parentheses (`(unknown)`). Trailing ellipsis is prose (`search...`).
An all-caps acronym is not reported unless that exact string has a translation
(`NET` stays, `UP` is reported). A string rendered from a branch is
reported too, including a template literal (`{ok ? `Up` : name}`).

For text that must stay English (protocol or product names, example values), either:

- write a bare expression, e.g. `{"Node Exporter"}` (a string inside a branch is still reported), or
- add a disable comment with the reason:

  ```tsx
  {/* eslint-disable-next-line vymanager/no-untranslated-text -- key combination, same in every locale */}
  <Label>Ctrl-Alt-Delete</Label>
  ```

Names used across the app go in the rule's `allow` list in `eslint.config.mjs`. Only add names
that are the same in every locale; if a word has a translation (e.g. Ethernet → 以太网), translate it.

When changing the rule, run its tests with `node --test eslint-rules/*.test.mjs`.

## zh-CN glossary

Use 你 (not 您). Keep acronyms in English with a space around them in Chinese
text, e.g. `添加 VLAN`.

| English | 简体中文 |
|---|---|
| Dashboard | 仪表盘 |
| Site / Site Manager | 站点 / 站点管理 |
| Instance | 实例 |
| Interface | 接口 |
| Firewall | 防火墙 |
| Rule | 规则 |
| Policy / Policies | 策略 |
| Routing / Route | 路由 |
| Service | 服务 |
| Load Balancing | 负载均衡 |
| High Availability | 高可用 |
| Monitoring | 监控 |
| Certificate | 证书 |
| Connect / Disconnect | 连接 / 断开连接 |
| Enabled / Disabled | 已启用 / 已禁用 |
| Commit / Save configuration | 提交 / 保存配置 |
| Peer | 对等体 |
| Throughput | 吞吐量 |
| Uptime | 运行时间 |
