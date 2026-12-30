"use client";

import { Footer } from "@/components/footer";
import { MessagePage } from "@/components/message-page";
import "./globals.css";

/** Replaces the root layout when that layout fails, so it needs its own footer. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col font-sans">
        <title>Something went wrong | Campus Clinic Booking</title>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
          <MessagePage title="Something went wrong">
            <button type="button" className="button" onClick={() => retry()}>
              Try again
            </button>
          </MessagePage>
        </main>
        <Footer />
      </body>
    </html>
  );
}
