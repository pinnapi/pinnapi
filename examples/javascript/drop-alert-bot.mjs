// Minimal dropping-odds alert bot.
//
// Streams real-time Pinnacle odds drops and prints every market that falls
// 5%+ against its recent history. Swap console.log for your bet logic, a
// Discord webhook, or a queue.
//
//   npm install pinnapi
//   PINNAPI_KEY=your_key node drop-alert-bot.mjs
//
// Requires a plan with SSE (Drops / Edge / Scale) — https://pinnapi.com/#pricing

import { Client } from "pinnapi";

const api = new Client(process.env.PINNAPI_KEY);

console.log("listening for drops… (Ctrl+C to stop)");
for await (const drop of api.streamDrops({ mode: "live", minDrop: 5 })) {
  console.log(
    `${drop.sport} · ${drop.home} v ${drop.away} · ${drop.sect} ${drop.outcome} ` +
    `${drop.from_price} → ${drop.to_price}  (nvp=${drop.nvp})`
  );
}
