import { getStore } from "@netlify/blobs";

const ALLOWED_SOURCES = new Set(["BLUEFIN_TUNA", "HUNTERS_1M", "HUNTERS_5M"]);

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  try {
    const rawBody = await req.text();
    const outer = JSON.parse(rawBody);

    const discordUrl = process.env.DISCORD_WEBHOOK_URL;
    if (discordUrl) {
      await fetch(discordUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rawBody,
      }).catch((err) => console.error("Discord forward error:", err));
    }

    let signal = outer;
    if (outer?.embeds?.[0]?.description) {
      signal = JSON.parse(outer.embeds[0].description);
    } else if (outer?.content && outer.content.trim().startsWith("{")) {
      signal = JSON.parse(outer.content);
    }

    // חסימת התראות ישנות (כגון BUTCHERS_CLASSIC_1M)
    if (signal?.source && !ALLOWED_SOURCES.has(signal.source)) {
      return new Response(JSON.stringify({ ok: true, ignored_source: signal.source }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (signal?.side === "WAIT" && signal?.strategy === "PDRA_EXTREME") {
      return new Response(JSON.stringify({ ok: true, skipped: "WAIT" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const store = getStore("signals");

    if (signal?.event === "WEATHER_UPDATE") {
      await store.setJSON("weather", {
        weather: signal.weather || "NORMAL",
        alignCount: Number.isFinite(Number(signal.align_count)) ? Number(signal.align_count) : 2,
        atr5m: signal.atr5m ?? null,
        gauges: signal.gauges || null,
        updatedAt: new Date().toISOString(),
      });
      return new Response(JSON.stringify({ ok: true, weather: signal.weather }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const snap = signal?.arrow_snapshots?.PRIMARY || {};
    const record = {
      id: signal.alert_id || String(Date.now()),
      source: signal.source || "BLUEFIN_TUNA",
      receivedAt: new Date().toISOString(),
      event: signal.event || "ENTRY",
      strategy: signal.strategy || "-",
      lockType: signal.lock_type || signal?.strong_lock?.type || "NONE",
      side: signal.side || snap.side || "-",
      symbol: signal.symbol || "-",
      timeframe: signal.timeframe || "1",
      atr5m: signal.atr5m ?? null,
      entry: snap.entry ?? null,
      sl: snap.smart_sl ?? snap.first_sl ?? null,
      tp1: snap.tp1 ?? null,
      goldTp: signal.gold_tp ?? snap.gold_tp ?? null,
      tp2: snap.tp2 ?? null,
      tp3: snap.tp3 ?? null,
      tp1Hit: Boolean(snap.tp2_hit),
      tp2Reached: Boolean(signal.tp2_reached || snap.tp3_hit || signal.event === "TP2_HIT"),
      tp3Reached: Boolean(signal.tp3_reached || signal.event === "TP3_HIT"),
      weather: signal.weather || "NORMAL",
      alignCount: Number.isFinite(Number(signal.align_count)) ? Number(signal.align_count) : 2,
      tooExtended: Boolean(signal.too_extended ?? false),
      gauges: signal.gauges || null,
      exitPrice: signal.exit_price ?? null,
    };

    // שמירה נפרדת של איתות HUNTER האחרון (ללא קשר לטריידים אחרים)
    if (record.event === "HUNTER_SIGNAL" || record.strategy === "HUNTER") {
      await store.setJSON("hunterLatest", record);
    }

    let history = [];
    try {
      const existing = await store.get("history", { type: "json" });
      if (Array.isArray(existing)) history = existing;
    } catch (_) {}

    history.unshift(record);
    history = history.slice(0, 120);

    await store.setJSON("latest", record);
    await store.setJSON("history", history);

    return new Response(JSON.stringify({ ok: true, saved: record.id }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: err.message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
};
