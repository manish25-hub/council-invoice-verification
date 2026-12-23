import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "City Council AP — AI Invoice Verification",
  description:
    "Production-grade invoice verification workspace with SHA-256 deduplication, Gemini structured extraction, deterministic guardrails, and immutable audit logging.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
