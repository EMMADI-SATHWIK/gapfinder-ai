import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'GapFinder AI — RAG-Powered Exam Knowledge Gap Diagnostics',
  description:
    'Find what you do not actually understand in your study notes using Hybrid RAG, active-recall probing, confidence calibration, and Socratic remediation.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 font-sans text-slate-900">
        {children}
      </body>
    </html>
  );
}
