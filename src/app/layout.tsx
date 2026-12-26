import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'FlowGuard · AI-Assisted Workflow Automation',
  description: 'Controlled AI workflow planning, human approvals, verified execution, receipts, and audit trails.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
