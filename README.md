# magpie-middleware-inject-time

Magpie gateway middleware that tells the model what time it is.

A long-lived agent session has no clock. The model infers "today" from what the
conversation smells like; after days of continuous chat (and context compression,
which drops exact timestamps first) it starts placing yesterday's events in
today. This middleware injects the wall-clock time into the **current user turn**
so the model always knows the date, weekday and time.

## Install

```bash
magpie plugin add https://github.com/SukinaTohka/magpie-middleware-inject-time
```

## How it works

Before a request leaves the gateway (`onRequest`), it finds the **last `user`
message** and appends one line:

```
[current-time] 2026-12-04 周五 20:08 Asia/Shanghai。这条是网关自动注入的当前时间，不是用户写的。
```

- Written into the tail of the request only — the system prompt and the
  historical prefix are untouched, so prompt-cache bytes stay stable.
- Works for string content and for content-parts arrays (appends a text part).
- Idempotent: an existing marker is replaced, never duplicated.
- Requests without a user message are passed through unchanged.

## Configuration (environment of the magpie process)

| Variable | Default | Meaning |
| --- | --- | --- |
| `MAGPIE_TIME_TZ` | `Asia/Shanghai` | IANA timezone used for the stamp |
| `MAGPIE_TIME_LOCALE` | `zh-CN` | reserved for weekday names (zh is built in) |
| `MAGPIE_TIME_OFF` | unset | any non-empty value disables the middleware |

## License

MIT
