import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zeus",
  description: "Zeus: chat and image generation on Amazon Bedrock",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
