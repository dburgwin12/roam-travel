import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'Roam | Cartagena together', description: 'Plan unforgettable group adventures in Cartagena with Roam.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
