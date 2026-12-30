import { getStore } from "@netlify/blobs";

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  try {
    const rawBody = await req.text();
    const outer = JSON.parse(rawBody);

    // 1. העברה אוטומטית גם ל-Discord הקיים
    const discordUrl = process.env.DISCORD_WEBHOOK_URL;
    if (discordUrl) {
      await fetch(discordUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rawBody,
      }).catch((err) => console.error("Discord forward error:", err));
    }

    // 2. פענוח JSON פנימי מתוך Embed או content
    let signal = outer;
    if (outer?.embeds?.[0]?.description) {
      signal = JSON.parse(outer.embeds[0].description);
    } else if (outer?.content && outer.content.trim().startsWith("{")) {
      signal = JSON.parse(outer.content);
    }

    // סינון הודעות WAIT של דקה-בדקה
    if (signal?.side === "WAIT" && signal?.strategy === "PDRA_EXTREME") {
      return new Response(JSON.stringify({ ok: true, skipped: "WAIT" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const store = getStore("signals");

    // 3. עדכון מזג אוויר בלבד (כל 5 דקות) — לא נכנס לטבלת הטריידים
    if (signal?.event === "WEATHER_UPDATE") {
      await store.setJSON("weather", {
        weather: signal.weather || "NORMAL",
        alignCount: Number.isFinite(Number(signal.align_count)) ? Number(signal.align_count) : 2,
        atr5m: signal.atr5m ?? null,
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
      receivedAt: new Date().toISOString(),
      event: signal.event || "ENTRY",
      strategy: signal.strategy || "-",
      side: signal.side || snap.side || "-",
      symbol: signal.symbol || "-",
      timeframe: signal.timeframe || "1",
      atr5m: signal.atr5m ?? signal?.candle?.atr5m ?? null,
      entry: snap.entry ?? null,
      sl: snap.smart_sl ?? snap.first_sl ?? null,
      tp1: snap.tp1 ?? null,
      goldTp: signal.gold_tp ?? snap.gold_tp ?? null,
      tp2: snap.tp2 ?? null,
      tp3: snap.tp3 ?? null,
      tp1Hit: Boolean(snap.tp2_hit),
      tp2Reached: Boolean(signal.tp2_reached || snap.tp3_hit || signal.event === "TP2_HIT"),
      tp3Reached: Boolean(signal.tp3_reached || signal.event === "TP3_HIT"),
      invalidated: Boolean(snap.invalidated),
      weather: signal.weather || "NORMAL",
      alignCount: Number.isFinite(Number(signal.align_count)) ? Number(signal.align_count) : 2,
      atEdge: Boolean(signal.at_edge ?? true),
      tooExtended: Boolean(signal.too_extended ?? false),
      flowQuality: signal.flow_quality || "NEUTRAL",
      exitPrice: signal.exit_price ?? null,
    };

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
