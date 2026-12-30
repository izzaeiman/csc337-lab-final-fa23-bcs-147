import type { Metadata } from "next";
import localFont from "next/font/local";
import { Footer } from "@/components/footer";
import { NavBar } from "@/components/nav-bar";
import { Providers } from "@/components/providers";
import "./globals.css";

// Made by the Braille Institute so that similar characters are easy to tell apart.
const atkinson = localFont({
  src: "./fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2",
  weight: "200 800",
  variable: "--font-atkinson",
});

export const metadata: Metadata = {
  title: { default: "Campus Clinic Booking", template: "%s | Campus Clinic Booking" },
  description: "Find a free clinic slot on campus and book an appointment.",
};

/** A Server Component. It never reads the session, because that would make every page dynamic. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={atkinson.variable}>
      <body className="flex min-h-dvh flex-col font-sans antialiased">
        <a href="#main" className="button sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10">
          Skip to content
        </a>
        <Providers>
          <NavBar />
          <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
            {children}
          </main>
        </Providers>
        <Footer />
      </body>
    </html>
  );
}
