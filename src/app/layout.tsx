import type { Metadata } from 'next';
import './globals.css';
import Script from 'next/script';
import PwaInstallProvider from '@/components/PwaInstallProvider';
import ProfileNameGate from '@/components/ProfileNameGate';
export const metadata: Metadata = { title: 'Roam | Cartagena together', description: 'Plan unforgettable group adventures with Roam.', manifest: '/manifest.webmanifest', appleWebApp:{capable:true,statusBarStyle:'default',title:'Roam'}, icons:{apple:'/icons/roam-180.png',icon:'/icons/roam-192.png'} };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body><Script src="/roam-install.js" strategy="beforeInteractive"/><PwaInstallProvider><ProfileNameGate>{children}</ProfileNameGate></PwaInstallProvider></body></html>; }
