import type { Metadata } from "next";
import Header from "@/components/Header";
import { AuthProvider } from "@/lib/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: "SALMS – Smart Academic Library",
  description: "Smart Academic Library Management System",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">
        <AuthProvider>
          <Header />
          <main id="main" className="mx-auto max-w-7xl px-4 py-8">{children}</main>
          <footer className="no-print border-t border-slate-200 py-6 text-center text-sm text-slate-500">
            Smart Academic Library Management System
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
