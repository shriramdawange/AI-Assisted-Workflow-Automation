import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'TechPulse Daily · Tech, Innovation, AI & Agentic AI News',
  description: 'A daily tech news scraper and dashboard covering Tech, Innovation, AI, Agentic AI, startups, gadgets and web development — scraped every day from 17 sources. Plus the FlowGuard controlled AI workflow automation workspace.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
