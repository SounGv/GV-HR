"use client";

import { useEffect } from "react";
import localFont from "next/font/local";
import { reportBrowserError } from "@/lib/system-alert/report-browser-error";

const roboto = localFont({
  src: [
    { path: "./fonts/roboto-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/roboto-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
});

/**
 * Root error boundary — catches errors thrown in the root/app layout that the
 * segment boundary can't. Tells staff in plain Thai what to do; the real error
 * text stays folded under the admin details so production failures are still
 * diagnosable without dev tools. Must render its own <html>/<body>.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => reportBrowserError(error), [error]);
  return (
    <html lang="th">
      <body
        style={{
          fontFamily: `${roboto.style.fontFamily}, "Leelawadee UI", Tahoma, Thonburi, "Noto Sans Thai", system-ui, sans-serif`,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          padding: 24,
          textAlign: "center",
        }}
      >
        <div>
          <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>เปิดหน้านี้ไม่ได้</h1>
          <p style={{ fontSize: 14, color: "#555", marginTop: 4 }}>
            กด ลองใหม่ ถ้ายังไม่ได้ ถ่ายรูปหน้าจอนี้ (กดเปิดรายละเอียดด้านล่างก่อน) ส่งให้ HR
          </p>
        </div>

        {/* Kept for debugging crashes that only happen on the live site; folded away for staff. */}
        <details style={{ maxWidth: "100%", textAlign: "left" }}>
          <summary style={{ cursor: "pointer", fontSize: 14, color: "#555" }}>รายละเอียดสำหรับผู้ดูแลระบบ</summary>
          <pre
            style={{
              maxWidth: "100%",
              overflowX: "auto",
              background: "#fee",
              color: "#b00",
              border: "1px solid #f3caca",
              borderRadius: 8,
              padding: 12,
              fontSize: 12,
              textAlign: "left",
            }}
          >
            {(error?.name ? `${error.name}: ` : "") + (error?.message || "Unknown error")}
            {error?.digest ? `\n\ndigest: ${error.digest}` : ""}
          </pre>
          {error?.stack && (
            <pre
              style={{
                maxWidth: "100%",
                maxHeight: 240,
                overflow: "auto",
                background: "#f6f6f6",
                border: "1px solid #ddd",
                borderRadius: 8,
                padding: 12,
                fontSize: 11,
                textAlign: "left",
                color: "#444",
              }}
            >
              {error.stack}
            </pre>
          )}
        </details>

        <button
          onClick={reset}
          style={{
            background: "#1565c0",
            color: "#ffffff",
            border: 0,
            borderRadius: 8,
            padding: "8px 16px",
            minHeight: 44,
            fontSize: 14,
            cursor: "pointer",
          }}
        >
          ลองใหม่
        </button>
      </body>
    </html>
  );
}
