// BaSorg TV - eigener Proxy (Cloudflare Worker, kostenlos)
// ----------------------------------------------------------
// Zweck: Playlist-/EPG-/API-Abrufe laufen ueber DEINEN eigenen
// Proxy, wenn der Anbieter Browser-Zugriffe blockiert (CORS).
// Auf Wunsch (Schalter "Streams ueber eigenen Proxy" in der App,
// Standard aus) laufen auch die Streams selbst ueber den Proxy:
// HLS-Playlists werden umgeschrieben (Segmente + Schluessel durch
// den Proxy), VOD wird mit Range-Header durchgereicht (Spulen).
// Achtung: Dann laeuft das komplette Stream-Datenvolumen ueber
// deinen Worker und zaehlt gegen dessen Limits.
//
// Einrichtung: siehe PROXY-ANLEITUNG.txt im GitHub-Paket.
// Danach in BaSorg TV unter Einstellungen eintragen:
//   https://DEIN-WORKER.workers.dev/?url=
//
// Optional eigenes Passwort setzen (empfohlen), damit Fremde
// deinen Proxy nicht benutzen. Dann in der App eintragen:
//   https://DEIN-WORKER.workers.dev/?key=DEINPASSWORT
// (die App haengt die Ziel-Adresse automatisch an)
const SECRET = ""; // z. B. "mein-geheimes-passwort"

addEventListener("fetch", function (event) {
  event.respondWith(handle(event.request));
});

function proxiedUrl(requestUrl, target) {
  var u = new URL(requestUrl);
  u.search = "";
  u.searchParams.set("url", target);
  if (SECRET) u.searchParams.set("key", SECRET);
  return u.toString();
}

function rewriteHls(text, baseUrl, requestUrl) {
  return String(text).split(/\r?\n/).map(function (line) {
    var trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.charAt(0) === "#") {
      return line
        .replace(/URI="([^"]+)"/g, function (m, uri) {
          return 'URI="' + proxiedUrl(requestUrl,
            new URL(uri, baseUrl).toString()) + '"';
        })
        .replace(/URI=([^",\s]+)/g, function (m, uri) {
          return "URI=" + proxiedUrl(requestUrl,
            new URL(uri, baseUrl).toString());
        });
    }
    return proxiedUrl(requestUrl, new URL(trimmed, baseUrl).toString());
  }).join("\n");
}

async function handle(request) {
  var cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Expose-Headers":
      "Content-Range, Accept-Ranges, Content-Length, Content-Type"
  };
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response("Nur GET/HEAD erlaubt", { status: 405, headers: cors });
  var url = new URL(request.url);
  if (SECRET && url.searchParams.get("key") !== SECRET)
    return new Response("Forbidden", { status: 403, headers: cors });
  var target = url.searchParams.get("url");
  if (!target)
    return new Response("BaSorg TV Proxy laeuft. Ziel-Adresse als ?url=... angeben.",
      { status: 400, headers: cors });
  var t;
  try { t = new URL(target); }
  catch (e) { return new Response("Ungueltige Ziel-Adresse", { status: 400, headers: cors }); }
  if (t.protocol !== "http:" && t.protocol !== "https:")
    return new Response("Nur http/https erlaubt", { status: 400, headers: cors });
  var fwd = { "User-Agent": request.headers.get("User-Agent") || "BaSorgTV" };
  ["Range", "If-Range", "Accept"].forEach(function (h) {
    var v = request.headers.get(h);
    if (v) fwd[h] = v;
  });
  var resp = await fetch(t.toString(), {
    method: request.method,
    headers: fwd,
    redirect: "follow"
  });
  var headers = new Headers(resp.headers);
  Object.keys(cors).forEach(function (k) { headers.set(k, cors[k]); });
  headers.set("Cache-Control", "no-store");
  var ctype = (resp.headers.get("Content-Type") || "").toLowerCase();
  var isHls = /\.m3u8($|\?)/i.test(t.pathname + t.search) ||
    ctype.indexOf("mpegurl") >= 0;
  if (isHls && resp.ok && request.method === "GET") {
    var text = await resp.text();
    if (text.indexOf("#EXTM3U") >= 0) {
      var rewritten = rewriteHls(text, resp.url || t.toString(), request.url);
      headers.set("Content-Type", "application/vnd.apple.mpegurl");
      headers.delete("content-encoding");
      headers.delete("content-length");
      return new Response(rewritten, { status: resp.status, headers: headers });
    }
    return new Response(text, { status: resp.status, headers: headers });
  }
  if (headers.has("content-encoding")) {
    headers.delete("content-encoding");
    headers.delete("content-length");
  }
  return new Response(resp.body, { status: resp.status, headers: headers });
}
