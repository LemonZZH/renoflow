// Local simulator: localhost. Real devices may use a LAN address only while
// debugging; release builds must use the HTTPS origin configured in deploy/.
export const API_BASE = "http://localhost:8011";
// Change both values together only after AppID, HTTPS and legal domains are ready.
export const AUTH_MODE: "mock" | "wechat" = "mock";
