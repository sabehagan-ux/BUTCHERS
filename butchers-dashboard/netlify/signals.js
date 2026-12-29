import { getStore } from "@netlify/blobs";

export default async () => {
  try {
    const store = getStore("signals");
    const latest = (await store.get("latest", { type: "json" })) || null;
    const history = (await store.get("history", { type: "json" })) || [];

    return new Response(JSON.stringify({ latest, history }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return new Response(JSON.stringify({ latest: null, history: [], error: err.message }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
};
