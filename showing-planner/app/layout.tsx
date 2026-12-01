// @ts-expect-error Next.js handles global CSS imports at build time.
import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Showing Day Planner",
  description: "Find the best day and time for a showing or open house in the GTA.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>{children}</body>
    </html>
  );
}
