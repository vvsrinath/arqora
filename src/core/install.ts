export type Platform = 'android' | 'ios' | 'desktop';
export function detectPlatform(ua: string): Platform {
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  return 'desktop';
}
export function installSteps(p: Platform): string[] {
  if (p === 'android') return [
    'Tap the Install button above (or the banner at the bottom).',
    'In Chrome: ⋮ menu → “Install app” / “Add to Home screen”.',
    'Find the ARQORA icon on your home screen — it opens full-screen like a real app.',
    'First open needs internet once; after that everything works offline.',
  ];
  if (p === 'ios') return [
    'Tap the Share button (⬆) at the bottom of Safari.',
    'Choose “Add to Home Screen”.',
    'Tap “Add” (top right). The ARQORA icon appears on your home screen.',
    'Open it from there — full-screen, works offline after first load.',
  ];
  return [
    'In Chrome/Edge, click the Install icon (⬇ / monitor+arrow) in the address bar — or use the Install button above.',
    'Confirm “Install”. ARQORA opens in its own window, like a desktop app.',
    'Pin it from your taskbar/dock. Drawings stay on this computer; export .arch for backups.',
  ];
}
export function isStandaloneNow(): boolean {
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
    if ((navigator as any).standalone === true) return true;
  } catch {}
  return false;
}
