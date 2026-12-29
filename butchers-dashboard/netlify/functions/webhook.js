import { getStore } from "@netlify/blobs";

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  try {
    const rawBody = await req.text();
    const outer = JSON.parse(rawBody);

    // 1. העברה אוטומטית גם ל-Discord הקיים (אם מוגדר משתנה סביבה DISCORD_WEBHOOK_URL)
    const discordUrl = process.env.DISCORD_WEBHOOK_URL;
    if (discordUrl) {
      await fetch(discordUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rawBody,
      }).catch((err) => console.error("Discord forward error:", err));
    }

    // 2. פענוח ה-JSON הפנימי מתוך ה-Discord Embed של Pine Script
    let signal = outer;
    if (outer?.embeds?.[0]?.description) {
      signal = JSON.parse(outer.embeds[0].description);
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
      atr5m: signal.atr5m ?? null,
      entry: snap.entry ?? null,
      sl: snap.smart_sl ?? snap.first_sl ?? null,
      tp1: snap.tp1 ?? null,
      tp2: snap.tp2 ?? null,
      tp3: snap.tp3 ?? null,
      tp1Hit: Boolean(snap.tp2_hit),
      invalidated: Boolean(snap.invalidated),
    };

    // 3. שמירה ב-Netlify Blobs (איתות אחרון + היסטוריה של 20 אחרונים)
    const store = getStore("signals");
    let history = [];
    try {
      const existing = await store.get("history", { type: "json" });
      if (Array.isArray(existing)) history = existing;
    } catch (_) {}

    history.unshift(record);
    history = history.slice(0, 20);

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
