// Magpie middleware: tell the model what time it is.
//
// Why: a long-lived agent session has no clock. The model infers "today" from
// whatever the conversation smells like, and after a few days of continuous chat
// (plus context compression, which drops exact timestamps first) it starts
// placing yesterday's events in today. Injecting the wall-clock into the
// CURRENT turn fixes that without touching the cached prefix.
//
// Where it writes: the LAST user message of the request (string or content
// parts), never the system prompt — so the prompt-cache prefix stays
// byte-stable across turns; only the tail changes, same place Hermes puts its
// own per-turn context.
//
// Config (env of the magpie process):
//   MAGPIE_TIME_TZ        IANA timezone, default "Asia/Shanghai"
//   MAGPIE_TIME_LOCALE    BCP-47 locale for the weekday/month names, default "zh-CN"
//   MAGPIE_TIME_OFF       any non-empty value disables the middleware
//
// Re-runs on the same body are idempotent: an existing marker is replaced.

var MARKER_START = "[current-time]";

function tz() {
  return (typeof process !== "undefined" && process.env && process.env.MAGPIE_TIME_TZ) || "Asia/Shanghai";
}

function locale() {
  return (typeof process !== "undefined" && process.env && process.env.MAGPIE_TIME_LOCALE) || "zh-CN";
}

function disabled() {
  return typeof process !== "undefined" && process.env && !!process.env.MAGPIE_TIME_OFF;
}

function weekdayZh(d) {
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getUTCDay()];
}

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

function formatNow(now) {
  // Fixed offset computed via Intl, so no DST or locale surprises in the numbers.
  var dtf;
  try {
    dtf = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz(), hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short",
    });
  } catch (e) {
    dtf = new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC", hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short",
    });
  }
  var parts = {};
  dtf.formatToParts(now).forEach(function (p) { parts[p.type] = p.value; });
  var wd = parts.weekday || "";
  var wdZh = { Sun: "周日", Mon: "周一", Tue: "周二", Wed: "周三", Thu: "周四", Fri: "周五", Sat: "周六" }[wd] || wd;
  var y = (parts.year || "").replace(/[^0-9]/g, "");
  return y + "-" + parts.month + "-" + parts.day + " " + wdZh + " " +
    parts.hour + ":" + parts.minute + " " + tz();
}

function marker(now) {
  return MARKER_START + " " + formatNow(now);
}

function strip(text) {
  // Only strip line-initial markers (our injection point). A "[current-time]"
  // typed mid-line by the user must survive untouched — greedy [^\n]* would
  // eat real user text after it.
  return typeof text === "string" ? text.replace(/(^|\n)\[current-time\][^\n]*/g, "$1") : text;
}

function injectInto(msg, now) {
  var line = marker(now);
  var c = msg.content;
  if (typeof c === "string") {
    msg.content = strip(c).replace(/\n+$/, "") + "\n\n" + line;
    return true;
  }
  if (Array.isArray(c)) {
    // Remove a previous marker part, then append a fresh text part.
    msg.content = c.filter(function (p) {
      return !(p && p.type === "text" && typeof p.text === "string" && p.text.indexOf(MARKER_START) !== -1);
    });
    msg.content.push({ type: "text", text: line });
    return true;
  }
  return false;
}

function lastUserIndex(messages) {
  for (var i = messages.length - 1; i >= 0; i--) {
    var m = messages[i];
    if (m && m.role === "user") {
      return i;
    }
  }
  return -1;
}

export function onRequest(body, ctx) {
  if (disabled() || !body || typeof body !== "object" || !Array.isArray(body.messages)) {
    return;
  }
  var idx = lastUserIndex(body.messages);
  if (idx < 0) {
    return;
  }
  var msg = body.messages[idx];
  var now = new Date();
  if (injectInto(msg, now)) {
    return body;
  }
}
